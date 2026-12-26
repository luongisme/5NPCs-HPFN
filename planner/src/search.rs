use crate::{
    Limits, Marker, Mode, NestError, NestRequest, Nester, Order, PlanOptions, check_marker,
    fallback, geom,
    master::{self, Column, SolverOptions},
    mixes,
    options::{self, Selection},
};
use std::{
    collections::{BTreeMap, BTreeSet, HashMap},
    fmt,
    panic::{AssertUnwindSafe, catch_unwind},
    sync::{
        OnceLock,
        atomic::{AtomicBool, Ordering},
        mpsc,
    },
    thread,
    time::{Duration, Instant},
};

/// Accept worker results sent within this many seconds of cancellation.
pub const COLLECT_SECONDS: f64 = 0.5;
/// Independent budget for one selection after collection, before joining workers.
pub const FINAL_SECONDS: f64 = 1.0;
/// Minimum fabric saving in mm since the last published plan.
const PUBLISH_MM: f64 = 0.001;

#[derive(Clone, Copy, Debug)]
pub struct SearchOptions {
    pub threads: usize,
    pub max_seconds: f64,
    pub idle_seconds: f64,
    /// Close a mix when its marker reaches the length floor.
    pub close_at_floor: bool,
    pub round_seconds: f64,
    pub seconds_per_set: f64,
    pub min_job_seconds: f64,
    pub max_job_seconds: f64,
    /// Optimistic efficiency increment as a fraction of one.
    pub bonus: f64,
    pub cold_share: f64,
    pub symmetric_share: f64,
    /// Number of paired continuations after a symmetric cold start.
    pub symmetric_runs: usize,
    /// Cap for incremental solves and pricing so Stop stays responsive.
    pub stop_solver_seconds: f64,
    pub poll_seconds: f64,
    pub solver: SolverOptions,
    pub seed: u64,
}
impl Default for SearchOptions {
    fn default() -> Self {
        Self {
            threads: thread::available_parallelism().map_or(1, usize::from),
            max_seconds: 900.,
            // Fabric ranks before time, so a quiet spell is no reason to stop.
            idle_seconds: 900.,
            close_at_floor: true,
            round_seconds: 20.,
            seconds_per_set: 15.,
            min_job_seconds: 30.,
            max_job_seconds: 120.,
            bonus: 0.015,
            cold_share: 0.34,
            symmetric_share: 0.5,
            symmetric_runs: 1,
            stop_solver_seconds: 0.5,
            poll_seconds: 0.005,
            solver: SolverOptions::default(),
            seed: 1,
        }
    }
}

#[derive(Debug)]
pub enum Update<'a> {
    Plan(&'a PlanOptions),
    Log(String),
}

#[derive(Debug)]
pub enum SearchError {
    Impossible {
        piece: usize,
        message: String,
    },
    NotFound {
        shortest: Vec<Option<f64>>,
        message: String,
    },
}
impl fmt::Display for SearchError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Impossible { message, .. } | Self::NotFound { message, .. } => {
                f.write_str(message)
            }
        }
    }
}
impl std::error::Error for SearchError {}

fn impossible(order: &Order, piece: usize) -> SearchError {
    let p = &order.pieces[piece];
    SearchError::Impossible {
        piece,
        message: format!(
            "Chi tiết {}/{} vượt khổ vải hoặc chiều dài bàn",
            order.sizes[p.size], p.id
        ),
    }
}

fn sets(mix: &[u32]) -> u32 {
    mix.iter().sum()
}

fn summary(
    attempts: &HashMap<Vec<u32>, usize>,
    warm: usize,
    sym: usize,
    compact: usize,
    reason: &str,
) -> Update<'static> {
    let mut counts = BTreeMap::<u32, usize>::new();
    let mut jobs = 0;
    let mut mixes = 0;
    for (mix, &n) in attempts {
        if n > 0 {
            *counts.entry(sets(mix)).or_default() += n;
            jobs += n;
            mixes += 1;
        }
    }
    let cold = jobs - warm;
    Update::Log(format!(
        "jobs={jobs} mixes={mixes} sets={counts:?} cold={cold} warm={warm} sym={sym} compact={compact} reason={reason}"
    ))
}

fn dot(mix: &[u32], prices: &[f64]) -> f64 {
    mix.iter().zip(prices).map(|(&n, p)| f64::from(n) * p).sum()
}
fn record(shortest: &mut [Option<f64>], mix: &[u32], length: f64) {
    for (best, &n) in shortest.iter_mut().zip(mix) {
        if n > 0 && length.is_finite() && length > 0. && best.is_none_or(|x| length < x) {
            *best = Some(length);
        }
    }
}

fn missing_sizes(order: &Order, lib: &[Marker]) -> Vec<usize> {
    (0..order.demand.len())
        .filter(|&i| order.demand[i] > 0 && !lib.iter().any(|m| m.ratio[i] > 0))
        .collect()
}

fn optimistic(tries: usize, best: Option<f64>, estimate: f64, bonus: f64) -> f64 {
    let (base, count) = match (tries, best) {
        (0, _) => (estimate, 1),
        (_, Some(e)) => (e, tries),
        (_, None) => (estimate, tries + 1),
    };
    (base + bonus / (count as f64).sqrt()).min(0.995)
}

// Only the coordinator owns slots. A running slot keeps its index and
// checked layout until its worker returns, including on error or panic.
struct Lineage {
    marker: Marker,
    began_symmetric: bool,
    runs: usize,
    running: bool,
}

#[derive(Default)]
struct History {
    cold: usize,
    lines: Vec<Lineage>,
}

impl History {
    fn accept(&mut self, slot: Option<usize>, marker: Marker, symmetric: bool) {
        if let Some(i) = slot {
            if marker.length < self.lines[i].marker.length {
                self.lines[i].marker = marker;
            }
            return;
        }
        let fresh = Lineage {
            marker,
            began_symmetric: symmetric,
            runs: 1,
            running: false,
        };
        if self.lines.len() < 4 {
            self.lines.push(fresh);
        } else if let Some(worst) = self
            .lines
            .iter_mut()
            .filter(|l| !l.running)
            .max_by(|a, b| a.marker.length.total_cmp(&b.marker.length))
            && fresh.marker.length < worst.marker.length
        {
            *worst = fresh;
        }
    }

    fn reserve(
        &mut self,
        tries: usize,
        area_over_width: f64,
        options: &SearchOptions,
        req: &mut NestRequest,
        order: &Order,
    ) -> Option<usize> {
        let score = |l: &Lineage| {
            area_over_width / l.marker.length + options.bonus / (l.runs as f64).sqrt()
        };
        let cold_due = self.cold <= (options.cold_share * tries as f64).floor() as usize;
        if !cold_due
            && let Some((i, line)) = self
                .lines
                .iter_mut()
                .enumerate()
                .filter(|(_, l)| !l.running)
                .max_by(|(_, a), (_, b)| score(a).total_cmp(&score(b)))
        {
            line.running = true;
            // Before incrementing, runs is the ordinal of this continuation.
            req.symmetric = line.began_symmetric && line.runs <= options.symmetric_runs;
            line.runs += 1;
            let mut poses = line.marker.placed.clone();
            for p in &mut poses {
                p.locked = false;
            }
            req.start = Some(poses);
            req.symmetric = req.use_symmetry(order);
            req.seconds = (2. * req.seconds).min(options.max_job_seconds);
            return Some(i);
        }
        // Differences of cumulative ceilings give a deterministic share,
        // beginning with a symmetric job for any positive share.
        let quota = |n: usize| (options.symmetric_share * n as f64).ceil();
        req.symmetric = quota(self.cold + 1) > quota(self.cold);
        req.symmetric = req.use_symmetry(order);
        self.cold += 1;
        None
    }
}

struct Picker {
    bonus: f64,
    attempts: HashMap<Vec<u32>, usize>,
    areas: Vec<f64>,
    extents: Vec<f64>,
    closed: std::collections::HashSet<Vec<u32>>,
    duals: Vec<f64>,
    candidates: Vec<Vec<u32>>,
    unseen: Vec<Vec<u32>>,
}

impl Picker {
    fn new(order: &Order, bonus: f64) -> Self {
        let mut areas = vec![0.; order.demand.len()];
        let mut extents = vec![0f64; areas.len()];
        for p in &order.pieces {
            let (lo, hi) = geom::bounds(&p.vertices);
            extents[p.size] = extents[p.size].max(hi[0] - lo[0]);
            areas[p.size] += geom::area(&p.vertices) * f64::from(p.quantity);
        }
        Self {
            bonus,
            attempts: HashMap::new(),
            duals: vec![0.; areas.len()],
            areas,
            extents,
            closed: Default::default(),
            candidates: vec![],
            unseen: vec![],
        }
    }

    /// No marker of this mix can be shorter.
    fn floor(&self, mix: &[u32], width: f64) -> f64 {
        self.extents
            .iter()
            .zip(mix)
            .filter(|&(_, n)| *n > 0)
            .map(|(&x, _)| x)
            .fold(dot(mix, &self.areas) / width, f64::max)
    }

    /// Single sets always stay: their failures tell which size does not fit.
    fn may_fit(&self, mix: &[u32], width: f64, limits: &Limits) -> bool {
        sets(mix) == 1 || limits.fits_length(self.floor(mix, width))
    }

    fn check_floor(&mut self, mix: &[u32], length: f64, width: f64) {
        let floor = self.floor(mix, width);
        if length <= floor + 0.002 && self.closed.insert(mix.to_vec()) {
            self.candidates.retain(|m| m != mix);
            self.unseen.retain(|m| m != mix);
        }
    }

    fn price(&mut self, order: &Order, lib: &[Marker], seconds: f64) {
        let cols: Vec<_> = lib.iter().map(Column::from).collect();
        if let Ok(lp) = master::relaxation(&order.demand, &cols, seconds) {
            self.duals = lp.duals;
        }
    }

    // Nearest-rank 75th percentile. Equidistant set counts share the sample.
    fn efficiency(&self, n: u32, lib: &[Marker], width: f64) -> f64 {
        let distance = |m: &Marker| sets(&m.ratio).abs_diff(n);
        let Some(near) = lib.iter().map(distance).min() else {
            return 1.;
        };
        let mut sample: Vec<_> = lib
            .iter()
            .filter(|m| distance(m) == near)
            .map(|m| dot(&m.ratio, &self.areas) / (m.length * width))
            .collect();
        sample.sort_by(f64::total_cmp);
        sample[(3 * sample.len()).div_ceil(4) - 1]
    }

    fn explore(&mut self, lib: &[Marker], width: f64, missing: &[usize]) -> Option<Vec<u32>> {
        let mut efficiencies = HashMap::new();
        let mut best = f64::INFINITY;
        let mut index = None;
        for (i, mix) in self.unseen.iter().enumerate() {
            if !missing.is_empty() && !missing.iter().any(|&size| mix[size] > 0) {
                continue;
            }
            let e = efficiencies
                .entry(sets(mix))
                .or_insert_with(|| self.efficiency(sets(mix), lib, width));
            let reduced = dot(mix, &self.areas) / (*e * width) - dot(mix, &self.duals);
            if reduced < best {
                index = Some(i);
                best = reduced;
            }
        }
        Some(self.unseen.swap_remove(index?))
    }

    // Price the whole candidate list, including running jobs. Only the
    // coordinator reserves attempts, before handing a request to a worker.
    fn pick(&self, lib: &[Marker], width: f64) -> Option<Vec<u32>> {
        let lengths: HashMap<_, _> = lib.iter().map(|m| (m.ratio.as_slice(), m.length)).collect();
        let mut estimates = HashMap::new();
        self.candidates
            .iter()
            .map(|mix| {
                let n = sets(mix);
                let tries = self.attempts.get(mix).copied().unwrap_or_default();
                let area = dot(mix, &self.areas);
                let best = lengths
                    .get(mix.as_slice())
                    .map(|length| area / (width * length));
                let estimate = estimates
                    .entry(n)
                    .or_insert_with(|| self.efficiency(n, lib, width));
                let e = optimistic(tries, best, *estimate, self.bonus);
                let length = area / (width * e);
                let score = (length - dot(mix, &self.duals)) * width / area;
                (score, (tries, n, mix))
            })
            .min_by(|a, b| a.0.total_cmp(&b.0).then_with(|| a.1.cmp(&b.1)))
            .map(|(_, (_, _, mix))| mix.clone())
    }

    fn next(&mut self, order: &Order, lib: &[Marker], has_plan: bool) -> Option<Vec<u32>> {
        if !has_plan {
            // Balance retries across the missing sizes, including failed singletons.
            let missing = missing_sizes(order, lib);
            let retry = self
                .attempts
                .keys()
                .filter(|mix| !lib.iter().any(|m| m.ratio == **mix))
                .filter(|mix| missing.is_empty() || missing.iter().any(|&i| mix[i] > 0))
                .min_by_key(|mix| (self.attempts[*mix], sets(mix), *mix))
                .cloned();
            if retry
                .as_ref()
                .is_some_and(|mix| self.attempts[mix] < 2 || self.unseen.is_empty())
            {
                return retry;
            }
            if let Some(mix) = self.explore(lib, order.width, &missing).or(retry) {
                return Some(mix);
            }
        }
        self.pick(lib, order.width)
    }
}

#[derive(Clone, Debug, Default)]
pub struct Warm {
    pub library: Vec<Marker>,
    pub best: Option<PlanOptions>,
}

/// Treat the optional postprocessor as untrusted, including implementations
/// supplied by standalone jobs. Its failure must leave the nest available.
pub fn checked_compaction(
    nester: &dyn Nester,
    order: &Order,
    original: &Marker,
    limits: &Limits,
    deadline: Instant,
    stop: &AtomicBool,
) -> Option<Marker> {
    if stop.load(Ordering::Acquire) || Instant::now() >= deadline {
        return None;
    }
    let mut m = catch_unwind(AssertUnwindSafe(|| {
        nester.compact(order, original, limits, deadline, stop)
    }))
    .ok()??;
    if stop.load(Ordering::Acquire)
        || m.mode != original.mode
        || m.ratio != original.ratio
        || m.placed.len() != original.placed.len()
    {
        return None;
    }
    let poses: HashMap<_, _> = original.placed.iter().map(|p| (p.key, p)).collect();
    for p in &m.placed {
        let old = poses.get(&p.key)?;
        if p.rot != old.rot
            || p.locked != old.locked
            || p.locked
                && (p.tx.to_bits() != old.tx.to_bits() || p.ty.to_bits() != old.ty.to_bits())
        {
            return None;
        }
    }
    check_marker(order, &m, limits).ok()?;
    crate::measure_length(order, &mut m);
    if m.length >= original.length || stop.load(Ordering::Acquire) {
        return None;
    }
    crate::export::check_layout(order, &m, limits).ok()?;
    (!stop.load(Ordering::Acquire)).then_some(m)
}

pub struct Search;
impl Search {
    /// Only the coordinator changes the library or calls the callback. Workers
    /// receive immutable requests and cannot publish stale solutions.
    pub fn run(
        order: &Order,
        mode: Mode,
        limits: &Limits,
        options: SearchOptions,
        nester: &dyn Nester,
        stop: &AtomicBool,
        mut on_update: impl FnMut(Update<'_>),
    ) -> Result<PlanOptions, SearchError> {
        Self::resume(
            order,
            mode,
            limits,
            options,
            nester,
            stop,
            Warm::default(),
            |u, _| on_update(u),
        )
        .0
    }

    /// Recheck saved layouts before the first selection. The coordinator owns
    /// the library and lends it to the callback for the duration of each update.
    #[allow(clippy::too_many_arguments)]
    pub fn resume(
        order: &Order,
        mode: Mode,
        limits: &Limits,
        options: SearchOptions,
        nester: &dyn Nester,
        stop: &AtomicBool,
        warm: Warm,
        mut on_update: impl FnMut(Update<'_>, &[Marker]),
    ) -> (Result<PlanOptions, SearchError>, Vec<Marker>) {
        let mut lib = vec![];
        let mut histories = HashMap::<Vec<u32>, History>::new();
        let start = Instant::now();
        // Even an impossible piece must leave the checked library available to resume.
        for marker in warm.library {
            if marker.mode != mode {
                on_update(
                    Update::Log("Bỏ sơ đồ đã lưu: sai chiều hướng giác".into()),
                    &lib,
                );
                continue;
            }
            if let Err(errors) = check_marker(order, &marker, limits) {
                on_update(Update::Log(format!("Bỏ sơ đồ đã lưu: {}", errors[0])), &lib);
                continue;
            }
            // insert checks exportability only when the library improves.
            // A second saved layout for the same mix can still seed a lineage.
            let mut marker = marker;
            crate::measure_length(order, &mut marker);
            let checked = match options::insert(order, limits, &mut lib, marker.clone()) {
                Ok(false) => crate::export::check_layout(order, &marker, limits),
                Ok(true) => Ok(()),
                Err(e) => Err(e),
            };
            if let Err(e) = checked {
                on_update(Update::Log(format!("Bỏ sơ đồ đã lưu: {e}")), &lib);
                continue;
            }
            if !fallback::is_shelf(order, &marker, limits.table_len) {
                histories
                    .entry(marker.ratio.clone())
                    .or_default()
                    .accept(None, marker, false);
            }
        }
        for (i, p) in order.pieces.iter().enumerate() {
            let (lo, hi) = geom::bounds(&geom::clean(&p.vertices));
            // Neither allowed rotation swaps dimensions.
            if !order.fits_height(hi[1] - lo[1]) || !limits.fits_length(hi[0] - lo[0]) {
                on_update(summary(&HashMap::new(), 0, 0, 0, "nothing left"), &lib);
                return (Err(impossible(order, i)), lib);
            }
            if limits.table_len.is_some() {
                let (min, max) = geom::bounds(&p.vertices);
                if !limits.fits_length(max[0] - min[0]) {
                    on_update(summary(&HashMap::new(), 0, 0, 0, "nothing left"), &lib);
                    return (
                        Err(SearchError::Impossible {
                            piece: i,
                            message: format!(
                                "Chi tiết {}/{} có gai vượt chiều dài bàn",
                                order.sizes[p.size], p.id
                            ),
                        }),
                        lib,
                    );
                }
            }
        }
        let mut shortest = vec![None; order.demand.len()];
        let previous = warm
            .best
            .and_then(|p| p.checked(order, mode, limits, |s| on_update(Update::Log(s), &lib)));
        if let Some(p) = &previous {
            for option in [Some(&p.a), p.b.as_ref(), p.c.as_ref()]
                .into_iter()
                .flatten()
            {
                for l in &option.plan.lines {
                    if let Err(e) = options::insert(order, limits, &mut lib, l.marker.clone()) {
                        on_update(Update::Log(e.to_string()), &lib);
                    }
                }
            }
        }
        for m in &lib {
            // Shelves from an early plan stay usable, but their mixes are
            // still open: they count as no attempt and seed no lineage.
            if fallback::is_shelf(order, m, limits.table_len) {
                record(&mut shortest, &m.ratio, m.length);
                continue;
            }
            let h = histories.entry(m.ratio.clone()).or_default();
            if h.lines.iter().all(|l| l.marker.length > m.length) {
                h.accept(None, m.clone(), false);
            }
            h.cold = h.lines.len();
            record(&mut shortest, &m.ratio, m.length);
        }
        for (_, m) in fallback::singles(order, mode, limits.table_len) {
            if check_marker(
                order,
                &m,
                &Limits {
                    table_len: None,
                    ..*limits
                },
            )
            .is_ok()
            {
                record(&mut shortest, &m.ratio, m.length);
                if limits
                    .table_len
                    .is_none_or(|len| m.length <= len + geom::EPS)
                    && let Err(e) = options::insert(order, limits, &mut lib, m)
                {
                    on_update(Update::Log(e.to_string()), &lib);
                }
            }
        }
        // Shelve the mixes of the chain that have no nest yet. Even an
        // immediate Stop then has a third option, and shorter nests replace
        // these layouts one by one. They enter after the histories: a shelf
        // is no attempt and seeds no lineage.
        for (mix, _) in mixes::tru_lui(order, limits) {
            if lib.iter().any(|m| m.ratio == mix) {
                continue;
            }
            let m = fallback::shelves_with_table(order, mode, &mix, limits.table_len);
            if check_marker(order, &m, limits).is_ok()
                && let Err(e) = options::insert(order, limits, &mut lib, m)
            {
                on_update(Update::Log(e.to_string()), &lib);
            }
        }
        let mut picker = Picker::new(order, options.bonus);
        let area = dot(&order.demand, &picker.areas);
        let efficiency = |p: &Option<PlanOptions>| {
            p.as_ref()
                .map_or(0., |p| 100. * area / (order.width * p.a.fabric))
        };
        let mut selection = Selection {
            order,
            mode,
            limits,
            solver: options.solver,
        };
        // Even an immediate Stop must solve the checked warm library before
        // publishing. No worker has started, so there is nothing to collect.
        selection.solver.seconds = options.solver.seconds.min(FINAL_SECONDS);
        let mut best = selection.select(&lib, previous.as_ref(), &|| false, |s| {
            on_update(Update::Log(s), &lib)
        });
        let mut published = best.as_ref().map_or(f64::INFINITY, |p| p.a.fabric);
        if let Some(p) = &best {
            on_update(Update::Plan(p), &lib);
        }
        let cancelled = AtomicBool::new(false);
        let mut idle_since = None::<Instant>;
        let mut baseline = 0.;
        let budget = |idle: Option<Instant>| {
            let wall = options.max_seconds - start.elapsed().as_secs_f64();
            if let Some(t) = idle {
                let left = options.idle_seconds - t.elapsed().as_secs_f64();
                if left < wall {
                    return (left, "idle");
                }
            }
            (wall, "time")
        };
        let remaining = |idle| budget(idle).0;
        let stopped = |idle| stop.load(Ordering::Acquire) || remaining(idle) <= 0.;
        let end_reason = |idle| {
            if stop.load(Ordering::Acquire) {
                Some("stop")
            } else {
                let (seconds, reason) = budget(idle);
                (seconds <= 0.).then_some(reason)
            }
        };
        let mut initial = mixes::starts(order, limits, &|| stopped(None));
        let has_starts = !initial.is_empty();
        let priors: Vec<_> = histories
            .iter()
            .map(|(mix, h)| (mix.clone(), h.cold))
            .collect();
        picker.attempts.extend(priors.iter().cloned());
        if options.close_at_floor {
            for m in &lib {
                picker.check_floor(&m.ratio, m.length, order.width);
            }
        }
        initial.retain(|mix| {
            !picker.attempts.contains_key(mix)
                && !picker.closed.contains(mix)
                && picker.may_fit(mix, order.width, limits)
        });
        let (mut warm_jobs, mut symmetric_jobs, mut compact_jobs) = (0, 0, 0);
        let poll = options.poll_seconds.clamp(0., 0.05);
        let solve_seconds = options.stop_solver_seconds.min(FINAL_SECONDS);
        let stop_time = OnceLock::new();
        let cancel = || {
            stop_time.get_or_init(Instant::now);
            cancelled.store(true, Ordering::Release);
        };
        let mut reason = end_reason(None);
        let (skipped, unstarted) = mpsc::channel();
        let outcome = if has_starts && reason.is_none() && limits.max_plies != Some(0) {
            thread::scope(|scope| {
                let (results, rx) = mpsc::channel();
                let mut workers = vec![];
                let mut free = vec![];
                for id in 0..options.threads.max(1) {
                    let (tx, jobs) = mpsc::channel::<NestRequest>();
                    workers.push(tx);
                    free.push(id);
                    let results = results.clone();
                    let skipped = skipped.clone();
                    let flag = &cancelled;
                    scope.spawn(move || {
                        while let Ok(req) = jobs.recv() {
                            if flag.load(Ordering::Acquire) || stop.load(Ordering::Acquire) {
                                let _ = skipped.send(req);
                                break;
                            }
                            let result =
                                catch_unwind(AssertUnwindSafe(|| nester.nest(order, &req, flag)))
                                    .unwrap_or_else(|_| {
                                        Err(NestError::Internal("Lỗi khi giác sơ đồ".into()))
                                    });
                            // Keep the raw nest for paired continuations. Only the
                            // checked translation competes for the library slot.
                            let short = result.as_ref().ok().and_then(|m| {
                                let now = Instant::now();
                                let left =
                                    options.max_seconds - now.duration_since(start).as_secs_f64();
                                if left <= 0. || stop.load(Ordering::Acquire) {
                                    return None;
                                }
                                let deadline = now + Duration::from_secs_f64(left.min(8.));
                                checked_compaction(nester, order, m, limits, deadline, flag)
                            });
                            if results
                                .send((Instant::now(), id, req.ratio, req.symmetric, result, short))
                                .is_err()
                            {
                                break;
                            }
                        }
                    });
                }
                drop(results);
                // Forward external cancellation even when the coordinator is
                // inside a solve or serialising the current best plan.
                let (_done, finished) = mpsc::channel::<()>();
                let flag = &cancelled;
                scope.spawn(move || {
                    while !stopped(None) && !flag.load(Ordering::Acquire) {
                        let wait = Duration::from_secs_f64(poll.min(remaining(None)).max(0.));
                        if !matches!(
                            finished.recv_timeout(wait),
                            Err(mpsc::RecvTimeoutError::Timeout)
                        ) {
                            break;
                        }
                    }
                    cancel();
                });
                let mut slots = vec![None; workers.len()];
                let mut seed = options.seed;
                let mut reprice = true;
                let mut draining = false;
                let mut dirty = false;
                loop {
                    if !draining
                        && idle_since.is_none()
                        && initial.is_empty()
                        && free.len() == workers.len()
                        && !stopped(None)
                    {
                        idle_since = Some(Instant::now());
                        baseline = efficiency(&best);
                        // Even with zero idle time we need to distinguish an open
                        // mix from a fully closed list. Stop and wall time still apply.
                        let mut all = mixes::all(order, limits, &|| stopped(None));
                        all.retain(|mix| picker.may_fit(mix, order.width, limits));
                        picker.candidates = all;
                        // Priors already passed the marker limits. Demand is a
                        // separate constraint, and enumeration may stop at MAX_MIXES.
                        let mut saved: BTreeSet<_> = priors
                            .iter()
                            .map(|(mix, _)| mix)
                            .filter(|mix| {
                                !picker.closed.contains(*mix)
                                    && mix.iter().zip(&order.demand).all(|(n, d)| n <= d)
                            })
                            .collect();
                        picker.candidates.retain(|m| {
                            saved.remove(m);
                            !picker.closed.contains(m)
                        });
                        picker.candidates.extend(saved.into_iter().cloned());
                        if best.is_none() {
                            picker.unseen = picker
                                .candidates
                                .iter()
                                .filter(|m| !picker.attempts.contains_key(*m))
                                .cloned()
                                .collect();
                        }
                    }
                    if !draining
                        && idle_since.is_some()
                        && free.len() == workers.len()
                        && picker.candidates.is_empty()
                        && !picker.closed.is_empty()
                    {
                        reason = end_reason(None).or(Some("floor"));
                        break;
                    }
                    if !draining && let Some(end) = end_reason(idle_since) {
                        reason = Some(end);
                        // Close job queues, keeping the result channel open
                        // through collection or until all senders finish.
                        draining = true;
                        cancel();
                        workers.clear();
                        free.clear();
                    }
                    if reprice && !lib.is_empty() && !stopped(idle_since) {
                        picker.price(
                            order,
                            &lib,
                            solve_seconds.min(remaining(idle_since)).max(0.),
                        );
                        reprice = false;
                    }
                    while !free.is_empty() && !stopped(idle_since) {
                        let (ratio, seconds) = if !initial.is_empty() {
                            let missing = missing_sizes(order, &lib);
                            let i = initial
                                .iter()
                                .position(|mix| missing.iter().any(|&i| mix[i] > 0))
                                .unwrap_or(0);
                            (initial.remove(i), options.round_seconds)
                        } else if idle_since.is_some() {
                            let Some(mix) = picker.next(order, &lib, best.is_some()) else {
                                break;
                            };
                            let seconds = (f64::from(sets(&mix)) * options.seconds_per_set)
                                .clamp(options.min_job_seconds, options.max_job_seconds);
                            (mix, seconds)
                        } else {
                            break;
                        };
                        if stopped(idle_since) {
                            break;
                        }
                        let tries = picker.attempts.entry(ratio.clone()).or_default();
                        let history = histories.entry(ratio.clone()).or_default();
                        let area_over_width = dot(&ratio, &picker.areas) / order.width;
                        let mut req = NestRequest {
                            symmetric: false,
                            ratio,
                            mode,
                            seconds,
                            seed,
                            max_len: limits.table_len,
                            start: None,
                        };
                        seed = seed.wrapping_add(1);
                        let id = free.pop().unwrap();
                        slots[id] =
                            history.reserve(*tries, area_over_width, &options, &mut req, order);
                        *tries += 1;
                        warm_jobs += usize::from(req.start.is_some());
                        symmetric_jobs += usize::from(req.symmetric);
                        if let Err(e) = workers[id].send(req) {
                            let _ = skipped.send(e.0);
                            break;
                        }
                    }
                    if !draining && free.len() == workers.len() {
                        reason = end_reason(idle_since);
                        break;
                    }
                    let wait = if draining {
                        // A zero timeout still drains already queued arrivals.
                        (COLLECT_SECONDS - stop_time.get().unwrap().elapsed().as_secs_f64()).max(0.)
                    } else {
                        poll.min(remaining(idle_since)).max(0.)
                    };
                    let (sent, id, mix, symmetric, result, short) =
                        match rx.recv_timeout(Duration::from_secs_f64(wait)) {
                            Ok(v) => v,
                            Err(mpsc::RecvTimeoutError::Timeout) if !draining => continue,
                            Err(_) => {
                                reason = reason.or_else(|| end_reason(idle_since));
                                break;
                            }
                        };
                    if stop_time.get().is_some_and(|&since| {
                        sent.saturating_duration_since(since).as_secs_f64() > COLLECT_SECONDS
                    }) {
                        continue;
                    }
                    if !draining {
                        free.push(id);
                    }
                    let history = histories.get_mut(&mix).unwrap();
                    let slot = slots[id].take();
                    if let Some(i) = slot {
                        history.lines[i].running = false;
                    }
                    let mut marker = match result {
                        Ok(m) if m.mode == mode && m.ratio == mix => m,
                        Ok(_) => {
                            on_update(Update::Log("Sai tỷ lệ hoặc chiều hướng giác".into()), &lib);
                            continue;
                        }
                        Err(NestError::TooLong { best: Some(length) }) => {
                            record(&mut shortest, &mix, length);
                            continue;
                        }
                        Err(NestError::PieceTooBig { piece }) if piece < order.pieces.len() => {
                            cancelled.store(true, Ordering::Release);
                            return Err(impossible(order, piece));
                        }
                        Err(e) => {
                            on_update(Update::Log(format!("Không giác được {mix:?}: {e:?}")), &lib);
                            continue;
                        }
                    };
                    // Use the same vertex measurement for diagnostics and the
                    // table limit, even if the reported length is within EPS.
                    let mut errors = vec![];
                    let length =
                        crate::check::check_world(order, &marker, limits, 1, None, &mut errors);
                    if let [crate::Problem::TooLong { .. }] = errors.as_slice() {
                        record(&mut shortest, &mix, length);
                        continue;
                    }
                    if let Some(e) = errors.first() {
                        on_update(Update::Log(e.to_string()), &lib);
                        continue;
                    }
                    marker.length = length;
                    let candidate = if let Some(short) = short.filter(|m| m.length < length) {
                        compact_jobs += 1;
                        short
                    } else {
                        marker.clone()
                    };
                    let length = candidate.length;
                    record(&mut shortest, &mix, length);
                    let improved = match options::insert(order, limits, &mut lib, candidate) {
                        Ok(improved) => improved,
                        Err(e) => {
                            on_update(Update::Log(e.to_string()), &lib);
                            continue;
                        }
                    };
                    history.accept(slot, marker, symmetric);
                    if !improved {
                        continue;
                    }
                    dirty = true;
                    if options.close_at_floor {
                        picker.check_floor(&mix, length, order.width);
                    }
                    if draining || stopped(idle_since) {
                        continue;
                    }
                    reprice = true;
                    selection.solver.seconds = options
                        .solver
                        .seconds
                        .min(solve_seconds)
                        .min(remaining(idle_since))
                        .max(0.);
                    // Keep dirty until a selection actually runs to completion,
                    // even if all workers have finished before cancellation.
                    if selection.solver.seconds == 0. {
                        continue;
                    }
                    let plan =
                        selection.select(&lib, best.as_ref(), &|| stopped(idle_since), |s| {
                            on_update(Update::Log(s), &lib)
                        });
                    dirty = stopped(idle_since);
                    let Some(p) = plan else {
                        continue;
                    };
                    if published - p.a.fabric >= PUBLISH_MM {
                        published = p.a.fabric;
                        on_update(Update::Plan(&p), &lib);
                    }
                    best = Some(p);
                    let now = efficiency(&best);
                    if !dirty && idle_since.is_some() && now >= baseline + 0.02 {
                        idle_since = Some(Instant::now());
                        baseline = now;
                    }
                }
                cancel();
                if dirty {
                    let final_start = Instant::now();
                    selection.solver.seconds = options.solver.seconds.min(FINAL_SECONDS);
                    if let Some(p) = selection.select(
                        &lib,
                        best.as_ref(),
                        &|| final_start.elapsed().as_secs_f64() >= FINAL_SECONDS,
                        |s| on_update(Update::Log(s), &lib),
                    ) {
                        if published - p.a.fabric >= PUBLISH_MM {
                            on_update(Update::Plan(&p), &lib);
                        }
                        best = Some(p);
                    }
                }
                Ok(())
            })
        } else {
            Ok(())
        };
        // Each saved lineage contributes a prior try for pricing. Neither those
        // nor reservations cancelled before nest() count as jobs this run.
        for (mix, n) in priors {
            *picker.attempts.get_mut(&mix).unwrap() -= n;
        }
        for req in unstarted.try_iter() {
            *picker.attempts.get_mut(&req.ratio).unwrap() -= 1;
            warm_jobs -= usize::from(req.start.is_some());
            symmetric_jobs -= usize::from(req.symmetric);
        }
        on_update(
            summary(
                &picker.attempts,
                warm_jobs,
                symmetric_jobs,
                compact_jobs,
                reason.unwrap_or("nothing left"),
            ),
            &lib,
        );
        if let Err(e) = outcome {
            return (Err(e), lib);
        }
        let result = best.ok_or_else(|| SearchError::NotFound {
            shortest,
            message: "Không tìm thấy sơ đồ trong giới hạn chiều dài bàn".into(),
        });
        (result, lib)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn order_with_sizes(n: usize) -> Order {
        Order {
            width: 20.,
            table_len: None,
            sizes: (0..n).map(|i| format!("S{i}")).collect(),
            demand: vec![8; n],
            pieces: (0..n)
                .map(|size| crate::Piece {
                    id: "A".into(),
                    size,
                    quantity: 2,
                    vertices: vec![[0., 0.], [10., 0.], [10., 10.], [0., 10.]],
                    angle: None,
                })
                .collect(),
        }
    }

    #[test]
    fn lineage_cap_skips_busy_slots_and_score_rewards_fewer_runs() {
        let o = order_with_sizes(1);
        let mut h = History::default();
        let layout = |length| Marker {
            length,
            ..fallback::shelves(&o, Mode::Set, &[2])
        };
        for length in [25., 25.2, 30., 40.] {
            h.accept(None, layout(length), false);
        }
        h.lines[3].running = true;
        h.accept(None, layout(35.), false);
        h.accept(None, layout(29.), false);
        assert_eq!(
            h.lines.iter().map(|l| l.marker.length).collect::<Vec<_>>(),
            [25., 25.2, 29., 40.]
        );
        h.lines[0].runs = 4;
        h.cold = 6;
        let mut r = NestRequest {
            mode: Mode::Set,
            ratio: vec![2],
            seconds: 90.,
            seed: 10,
            start: None,
            symmetric: false,
            max_len: None,
        };
        // 20/25 + .015/2 = .8075, 20/25.2 + .015 = .80865.
        assert_eq!(
            h.reserve(9, 20., &SearchOptions::default(), &mut r, &o),
            Some(1)
        );
        assert_eq!(r.seconds, 120.);
        assert!(r.start.is_some() && !r.symmetric);
        h.accept(Some(1), layout(26.), false);
        assert_eq!(h.lines[1].marker.length, 25.2);
        h.accept(Some(1), layout(24.), false);
        assert_eq!(h.lines[1].marker.length, 24.);
    }

    #[test]
    fn deterministic_symmetric_quota_is_per_cold_start() {
        let o = order_with_sizes(1);
        for (share, expected) in [
            (0., [false; 4]),
            (0.5, [true, false, true, false]),
            (1., [true; 4]),
        ] {
            let opts = SearchOptions {
                cold_share: 1.,
                symmetric_share: share,
                ..Default::default()
            };
            let mut h = History::default();
            for (tries, sym) in expected.into_iter().enumerate() {
                let mut r = NestRequest {
                    mode: Mode::Set,
                    ratio: vec![2],
                    seconds: 30.,
                    seed: 42,
                    start: None,
                    symmetric: false,
                    max_len: None,
                };
                assert_eq!(h.reserve(tries, 20., &opts, &mut r, &o), None);
                assert_eq!(r.symmetric, sym);
                h.accept(None, fallback::shelves(&o, Mode::Set, &[2]), r.symmetric);
            }
        }
    }

    #[test]
    fn fractional_cover_prices_the_first_marker_without_an_integer_plan() {
        let mut o = order_with_sizes(1);
        o.demand = vec![5];
        let mut picker = Picker::new(&o, 0.);
        let mut m = fallback::shelves(&o, Mode::Set, &[2]);
        m.length = 23.;
        picker.price(&o, &[m], 1.);
        assert_eq!(picker.duals, [11.5]);
    }

    #[test]
    fn optimistic_uses_best_or_estimate_and_counts_pending_tries() {
        for (tries, best, expected) in [
            (0, None, 0.83),
            (0, Some(0.5), 0.83),
            (3, None, 0.815),
            (4, Some(0.9), 0.915),
            (1, Some(0.99), 0.995),
        ] {
            assert!((optimistic(tries, best, 0.8, 0.03) - expected).abs() < 1e-12);
        }
    }

    #[test]
    fn pricing_normalizes_by_area_and_reconsiders_running_mixes() {
        let o = order_with_sizes(2);
        let mut p = Picker::new(&o, 0.02);
        p.candidates = vec![vec![0, 2], vec![1, 0]];
        let lib = [Marker {
            ratio: vec![1, 0],
            length: 12.5,
            mode: Mode::Set,
            placed: vec![],
        }];
        p.attempts.insert(vec![1, 0], 1);
        // L per set is 10/0.82. Raw costs -0.20 and -0.15 favor the
        // double. Per-area scores -0.010 and -0.015 favor the singleton.
        p.duals = vec![10. / 0.82 + 0.15, 10. / 0.82 + 0.10];
        let first = p.pick(&lib, o.width).unwrap();
        assert_eq!(first, [1, 0]);
        *p.attempts.get_mut(&first).unwrap() += 1;
        assert_eq!(p.pick(&lib, o.width).unwrap(), [0, 2]);
    }

    #[test]
    fn ties_use_tries_then_sets_then_mix() {
        let o = order_with_sizes(2);
        let mut p = Picker::new(&o, 0.);
        p.candidates = vec![vec![0, 2], vec![1, 0], vec![0, 1]];
        for expected in [[0, 1], [1, 0], [0, 2]] {
            let next = p.pick(&[], o.width).unwrap();
            assert_eq!(next, expected);
            p.attempts.insert(next, 1);
        }
    }

    #[test]
    fn failed_lp_keeps_zero_then_last_successful_duals() {
        let o = order_with_sizes(2);
        let mut p = Picker::new(&o, 0.);
        let mut lib = [
            fallback::shelves(&o, Mode::Set, &[1, 0]),
            fallback::shelves(&o, Mode::Set, &[0, 1]),
        ];
        lib[0].length = 15.;
        lib[1].length = 12.;
        p.candidates = vec![vec![1, 0], vec![0, 1]];
        p.attempts.insert(vec![1, 0], 1);
        p.attempts.insert(vec![0, 1], 1);
        p.price(&o, &lib[..1], 1.);
        assert_eq!(p.duals, [0., 0.]);
        assert_eq!(p.pick(&lib, o.width).unwrap(), [0, 1]);
        p.price(&o, &lib, 1.);
        assert_eq!(p.duals, [15., 12.]);
        p.price(&o, &lib[..1], 1.);
        assert_eq!(p.duals, [15., 12.]);
        lib[0].length = 11.;
        p.price(&o, &lib, 1.);
        assert_eq!(p.duals, [11., 12.]);
    }

    #[test]
    fn pick_among_twenty_thousand() {
        let o = order_with_sizes(12);
        let mut p = Picker::new(&o, SearchOptions::default().bonus);
        p.candidates = mixes::all(&o, &Limits::default(), &|| false);
        assert_eq!(p.candidates.len(), 20_000);
        let lib: Vec<_> = p
            .candidates
            .iter()
            .take(300)
            .map(|m| {
                p.attempts.insert(m.clone(), 1);
                fallback::shelves(&o, Mode::Set, m)
            })
            .collect();
        p.price(&o, &lib, 1.);
        let start = Instant::now();
        for _ in 0..20 {
            let mix = p.pick(&lib, o.width).unwrap();
            *p.attempts.entry(mix).or_default() += 1;
        }
        let elapsed = start.elapsed() / 20;
        println!("20,000 mixes, mean per pick {elapsed:?}");
        if !cfg!(debug_assertions) {
            assert!(elapsed < Duration::from_millis(5));
        }
    }
    // SplitMix64 maps successive job seeds to independent uniform draws in (0, 1].
    fn uniform(seed: u64) -> f64 {
        let mut x = seed.wrapping_add(0x9e3779b97f4a7c15);
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        (((x ^ (x >> 31)) >> 11) + 1) as f64 / (1u64 << 53) as f64
    }

    const JOBS: usize = 300;

    struct Simulated<'a> {
        ceilings: &'a HashMap<Vec<u32>, f64>,
        jobs: std::sync::atomic::AtomicUsize,
        stop: AtomicBool,
    }

    impl Simulated<'_> {
        fn layout(o: &Order, mix: &[u32], efficiency: f64) -> Marker {
            let mut m = fallback::shelves(o, Mode::Set, mix);
            // Stack each pair across the width, with set 1 ending at the target length.
            let side = o.width / 2.;
            m.length = side * f64::from(sets(mix)) / efficiency;
            for p in &mut m.placed {
                p.tx = m.length - side * f64::from(p.key.set);
                p.ty = side * f64::from(p.key.copy);
            }
            m
        }
    }

    impl Nester for Simulated<'_> {
        fn nest(&self, o: &Order, r: &NestRequest, _: &AtomicBool) -> Result<Marker, NestError> {
            if self.jobs.fetch_add(1, Ordering::Relaxed) + 1 == JOBS {
                self.stop.store(true, Ordering::Release);
            }
            let loss = -0.006 * uniform(r.seed).ln();
            let mut m = Self::layout(o, &r.ratio, self.ceilings[&r.ratio] - loss);
            if let Some(start) = &r.start {
                let old = start[0].tx + o.width / 2.;
                if old < m.length {
                    m.length = old;
                    m.placed.clone_from(start);
                }
            }
            Ok(m)
        }
    }

    #[test]
    fn simulated_continuations_at_equal_time() {
        // Each initial draw belongs to one cold layout. Its first pose
        // identifies that curve on subsequent calls, even under fresh seeds.
        #[derive(Default)]
        struct Curves {
            elapsed: f64,
            cold: u64,
            by_pose: HashMap<u64, (f64, f64, f64)>,
        }
        struct Timed {
            seed: u64,
            state: std::sync::Mutex<Curves>,
            stop: AtomicBool,
        }
        const BUDGET: f64 = 900.;
        impl Nester for Timed {
            fn nest(
                &self,
                o: &Order,
                r: &NestRequest,
                _: &AtomicBool,
            ) -> Result<Marker, NestError> {
                let mut s = self.state.lock().unwrap();
                let (a, tau, t) = if let Some(start) = &r.start {
                    s.by_pose[&start[0].tx.to_bits()]
                } else {
                    let draw = self.seed * 1000 + 2 * s.cold;
                    s.cold += 1;
                    (
                        0.03 + 0.12 * uniform(draw),
                        30. + 150. * uniform(draw + 1),
                        0.,
                    )
                };
                let dt = r.seconds.min(BUDGET - s.elapsed);
                s.elapsed += dt;
                if s.elapsed >= BUDGET {
                    self.stop.store(true, Ordering::Release);
                }
                let efficiency = 0.90 - a * (-(t + dt) / tau).exp();
                let m = Simulated::layout(o, &r.ratio, efficiency);
                s.by_pose.insert(m.placed[0].tx.to_bits(), (a, tau, t + dt));
                Ok(m)
            }
        }
        let mut o = order_with_sizes(1);
        o.demand = vec![1];
        let limits = Limits::default();
        let mean = |cold_share| {
            (0..8)
                .map(|seed| {
                    let n = Timed {
                        seed,
                        state: Default::default(),
                        stop: AtomicBool::new(false),
                    };
                    let p = Search::run(
                        &o,
                        Mode::Set,
                        &limits,
                        SearchOptions {
                            threads: 1,
                            seed,
                            cold_share,
                            ..Default::default()
                        },
                        &n,
                        &n.stop,
                        |_| {},
                    )
                    .unwrap();
                    assert_eq!(n.state.lock().unwrap().elapsed, BUDGET);
                    crate::check_export(&o, Mode::Set, &limits, &crate::export(&o, &p.a.plan))
                        .unwrap();
                    crate::metrics(&o, &p.a.plan, 0.).overall_efficiency_pct
                })
                .sum::<f64>()
                / 8.
        };
        let default = mean(SearchOptions::default().cold_share);
        let cold = mean(1.);
        println!(
            "8 seeds at {BUDGET}s each, mean efficiency default={default:.6}% cold_share=1 {cold:.6}%"
        );
        assert!(default > cold);
    }

    #[test]
    fn simulated_gap_to_all_known_ceilings() {
        let mut o = order_with_sizes(4);
        o.demand = vec![340, 300, 215, 150];
        let limits = Limits::default();
        let all = mixes::all(&o, &limits, &|| false);
        let ceilings: HashMap<_, _> = all
            .iter()
            .enumerate()
            .map(|(i, m)| {
                let (low, high) = match sets(m) {
                    1 => (0.84, 0.89),
                    2 | 3 => (0.86, 0.90),
                    _ => (0.84, 0.88),
                };
                (m.clone(), low + (high - low) * uniform(54304 + i as u64))
            })
            .collect();
        let efficiency = |plan: &crate::Plan| {
            crate::check_export(&o, Mode::Set, &limits, &crate::export(&o, plan)).unwrap();
            crate::metrics(&o, plan, 0.).overall_efficiency_pct
        };
        // Only the oracle gets all mixes at their ceilings and an independent solve.
        let oracle: Vec<_> = all
            .iter()
            .map(|m| Simulated::layout(&o, m, ceilings[m]))
            .collect();
        let cols: Vec<_> = oracle.iter().map(Column::from).collect();
        let cover = master::solve_int(&o.demand, &cols).unwrap();
        assert!(!cover.used_fallback, "integer optimum not proved");
        let optimum = efficiency(&cover.plan(&oracle, &limits));

        let run = |bonus, seed| {
            let nester = Simulated {
                ceilings: &ceilings,
                jobs: Default::default(),
                stop: AtomicBool::new(false),
            };
            let options = SearchOptions {
                threads: 1,
                seed,
                bonus,
                // Bound incremental selection work while retaining the full final solve.
                stop_solver_seconds: 0.01,
                ..SearchOptions::default()
            };
            let mut logs = vec![];
            let plans = Search::run(
                &o,
                Mode::Set,
                &limits,
                options,
                &nester,
                &nester.stop,
                |u| {
                    if let Update::Log(s) = u {
                        logs.push(s);
                    }
                },
            )
            .unwrap();
            let jobs = nester.jobs.load(Ordering::Relaxed);
            assert_eq!(jobs, JOBS, "seed {seed}, bonus {bonus}");
            assert_eq!(logs.len(), 1, "{logs:?}");
            assert!(logs[0].starts_with(&format!("jobs={jobs} ")), "{logs:?}");
            assert!(logs[0].ends_with("reason=stop"), "{logs:?}");
            optimum - efficiency(&plans.a.plan)
        };
        // Parallelize independent seeds, keeping dispatch order fixed within each search.
        let mean = |bonus| {
            thread::scope(|scope| {
                let runs: Vec<_> = (0..8)
                    .map(|i| scope.spawn(move || run(bonus, 1 + (i * JOBS) as u64)))
                    .collect();
                let count = runs.len();
                runs.into_iter().map(|r| r.join().unwrap()).sum::<f64>() / count as f64
            })
        };
        let bonus = SearchOptions::default().bonus;
        let gap = mean(bonus);
        let zero = mean(0.);
        println!(
            "optimum {optimum:.6}%, mean gap in points: bonus {bonus} = {gap:.6}, zero = {zero:.6}"
        );
        assert!((0.0..0.5).contains(&gap) && gap < zero);
    }

    #[test]
    fn pricing_uses_nearest_set_count_and_upper_quartile() {
        let order = crate::parse_order(include_str!("../tests/fixtures/order1.json"))
            .unwrap()
            .0;
        let mut picker = Picker::new(&order, SearchOptions::default().bonus);
        picker.areas = vec![100., 100.];
        picker.duals = vec![1.5, 1.];
        let sample = |mix: Vec<u32>, e: f64| Marker {
            length: f64::from(sets(&mix)) / e,
            mode: Mode::Set,
            ratio: mix,
            placed: vec![],
        };
        let lib = [
            sample(vec![3, 0], 0.9),
            sample(vec![1, 2], 0.6),
            sample(vec![2, 1], 0.8),
            sample(vec![0, 3], 0.7),
            sample(vec![1, 0], 0.2),
        ];
        assert!((picker.efficiency(4, &lib, 100.) - 0.8).abs() < 1e-9);
        // At 80% the four-set reduced cost is -1, versus -0.75 for three.
        picker.unseen = vec![vec![3, 0], vec![4, 0], vec![0, 4]];
        assert_eq!(picker.explore(&lib, 100., &[]).unwrap(), [4, 0]);
        assert_eq!(picker.explore(&lib, 100., &[]).unwrap(), [3, 0]);
    }

    #[test]
    fn unresolved_sizes_take_priority_over_unrelated_new_mixes() {
        let order = crate::parse_order(include_str!("../tests/fixtures/order1.json"))
            .unwrap()
            .0;
        let mut picker = Picker::new(&order, SearchOptions::default().bonus);
        let lib = [fallback::shelves(&order, Mode::Set, &[1, 0])];
        picker.attempts.insert(vec![0, 1], 2);
        picker.unseen = vec![vec![5, 0], vec![4, 1]];
        let next = picker.next(&order, &lib, false).unwrap();
        assert_eq!(next, [4, 1]);
    }
}
