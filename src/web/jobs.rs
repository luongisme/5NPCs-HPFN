use super::{
    Error, Result, id,
    store::{self, Metadata, Phase, Settings, Snapshot},
};
use hpfn_planner::{
    Limits, Line, Marker, Mode, NestRequest, Nester, Order, Plan, Search, SearchOptions, Update,
    Warm, check_marker, export::check_layout, metrics, mixes, options as choices,
};
use std::{
    collections::{HashMap, VecDeque},
    io,
    panic::{AssertUnwindSafe, catch_unwind},
    path::PathBuf,
    sync::{
        Arc, Condvar, Mutex, MutexGuard,
        atomic::{AtomicBool, Ordering},
    },
    thread,
    time::Instant,
};

#[derive(Clone)]
pub(super) struct Input {
    pub raw: Arc<str>,
    pub order_key: String,
    pub order: Arc<Order>,
}
#[derive(Clone)]
pub(super) struct View {
    pub order: Arc<Order>,
    pub snap: Arc<Snapshot>,
    pub elapsed: f64,
    pub place: usize,
    pub meta: Metadata,
    pub meta_failed: bool,
    pub order_key: String,
    pub scores: Arc<[Score]>,
    pub best: Option<Score>,
}
#[derive(Clone)]
pub(super) struct Score {
    pub key: String,
    pub total_m: f64,
    pub efficiency: f64,
    pub markers: usize,
    pub spreads: usize,
}
fn scores(o: &Order, s: &Snapshot) -> Arc<[Score]> {
    s.options
        .iter()
        .map(|c| {
            let m = metrics(o, &c.plan, 0.);
            Score {
                key: c.key.clone(),
                total_m: m.fabric_m,
                efficiency: m.overall_efficiency_pct,
                markers: m.marker_count as usize,
                spreads: m.spread_count as usize,
            }
        })
        .collect()
}

pub(super) struct Row {
    pub plan_id: String,
    pub order_key: String,
    pub meta: Metadata,
    pub mode: Mode,
    pub limits: Limits,
    pub proposed: Limits,
    pub max_minutes: u32,
    pub state: Phase,
    pub elapsed_s: f64,
    pub best: Option<Score>,
    pub rank: Option<usize>,
}

impl Row {
    fn fabric(&self) -> f64 {
        self.best.as_ref().map_or(f64::INFINITY, |s| s.total_m)
    }

    fn fabric_um(&self) -> u64 {
        (self.fabric() * 1_000_000.).round() as u64
    }
}

fn rank(mut groups: Vec<Vec<Row>>, newest: bool) -> Vec<Row> {
    let mut rows = vec![];
    for group in &mut groups {
        group.sort_by(|a, b| a.fabric().total_cmp(&b.fabric()));
        let mut start = 0;
        while start < group.len() && group[start].best.is_some() {
            // Anchor each band to its shortest member before reordering by time.
            let anchor = group[start].fabric_um();
            let end = start
                + group[start..]
                    .partition_point(|r| r.best.is_some() && r.fabric_um() - anchor <= 10_000);
            group[start..end].sort_by(|a, b| {
                a.elapsed_s
                    .total_cmp(&b.elapsed_s)
                    .then_with(|| a.fabric().total_cmp(&b.fabric()))
                    .then(a.plan_id.cmp(&b.plan_id))
            });
            for (i, row) in group[start..end].iter_mut().enumerate() {
                row.rank = Some(start + i + 1);
            }
            start = end;
        }
        if !newest {
            group.sort_by(|a, b| {
                b.meta
                    .pinned
                    .cmp(&a.meta.pinned)
                    .then(
                        a.rank
                            .unwrap_or(usize::MAX)
                            .cmp(&b.rank.unwrap_or(usize::MAX)),
                    )
                    .then(a.plan_id.cmp(&b.plan_id))
            });
        }
    }
    if !newest {
        groups.sort_by_cached_key(|g| {
            (
                std::cmp::Reverse(g.iter().map(|r| &r.meta.created).max().unwrap().clone()),
                g[0].order_key.clone(),
            )
        });
    }
    rows.extend(groups.into_iter().flatten());
    if newest {
        rows.sort_by(|a, b| {
            b.meta
                .created
                .cmp(&a.meta.created)
                .then(a.plan_id.cmp(&b.plan_id))
        });
    }
    rows
}

struct Job {
    meta: Metadata,
    writing_meta: bool,
    meta_failed: bool,
    order_key: String,
    scores: Arc<[Score]>,
    order: Arc<Order>,
    snap: Arc<Snapshot>,
    stop: Arc<AtomicBool>,
    since: Instant,
    prior_s: f64,
    library: Option<Arc<Vec<Marker>>>,
    busy: bool,
}
impl Job {
    fn elapsed(&self, now: Instant) -> f64 {
        if self.snap.state.active() {
            self.prior_s + now.duration_since(self.since).as_secs_f64()
        } else {
            self.snap.elapsed_s
        }
    }
    fn restart(&mut self, minutes: u32, now: Instant) {
        self.since = now;
        self.prior_s = self.snap.elapsed_s;
        self.stop = Arc::default();
        self.busy = true;
        let s = Arc::make_mut(&mut self.snap);
        s.state = Phase::Queued;
        s.settings.max_minutes = minutes;
        s.error = None;
    }

    fn best(&self) -> Option<Score> {
        self.scores
            .iter()
            .zip(&self.snap.options)
            .filter(|(_, c)| c.valid)
            .map(|(score, _)| score)
            .min_by(|a, b| a.total_m.total_cmp(&b.total_m))
            .cloned()
    }
    fn new(
        order: Order,
        snap: Snapshot,
        since: Instant,
        order_key: String,
        meta: Metadata,
    ) -> Self {
        Self {
            meta,
            writing_meta: false,
            meta_failed: false,
            order_key,
            scores: scores(&order, &snap),
            order: Arc::new(order),
            prior_s: snap.elapsed_s,
            library: None,
            snap: Arc::new(snap),
            stop: Arc::default(),
            since,
            busy: false,
        }
    }
}
#[derive(Clone)]
pub(super) struct NestView {
    pub state: Phase,
    pub elapsed: f64,
    pub result: Option<Arc<Marker>>,
    pub order: Arc<Order>,
    pub error: Option<String>,
}
#[derive(Default)]
struct Registry {
    orders: HashMap<String, Input>,
    plans: HashMap<String, Job>,
    waiting: VecDeque<String>,
    running: bool,
    nests: HashMap<String, (Instant, NestView)>,
    active_nests: usize,
}

impl Registry {
    fn reserve(&mut self, key: &str) -> Result<()> {
        if self.waiting.len() + usize::from(self.running) >= 21 {
            return Err(Error::busy("Đã có 20 kế hoạch chờ. Hãy thử lại sau."));
        }
        self.waiting.push_back(key.into());
        Ok(())
    }
}

pub(super) struct App {
    dir: PathBuf,
    options: SearchOptions,
    nester: Arc<dyn Nester + Send>,
    jobs: Mutex<Registry>,
    finished: Condvar,
}
type Outcome = std::result::Result<(Snapshot, Vec<Marker>), String>;

impl App {
    pub fn new(
        dir: PathBuf,
        threads: usize,
        nester: Arc<dyn Nester + Send>,
    ) -> io::Result<Arc<Self>> {
        let options = SearchOptions {
            threads: threads.max(1),
            ..Default::default()
        };
        Self::with_options(dir, options, nester)
    }
    pub fn with_options(
        dir: PathBuf,
        options: SearchOptions,
        nester: Arc<dyn Nester + Send>,
    ) -> io::Result<Arc<Self>> {
        let mut r = Registry::default();
        store::load(&dir, |key, s, base, o| {
            let order_key = store::order_key(&base);
            let meta = Metadata::load(&dir, &key);
            r.orders.insert(
                s.settings.order_id.clone(),
                Input {
                    raw: s.raw.clone(),
                    order_key: order_key.clone(),
                    order: Arc::new(base),
                },
            );
            r.plans
                .insert(key, Job::new(o, s, Instant::now(), order_key, meta));
        })?;
        Ok(Arc::new(Self {
            dir,
            options,
            nester,
            jobs: Mutex::new(r),
            finished: Condvar::new(),
        }))
    }
    fn lock(&self) -> MutexGuard<'_, Registry> {
        self.jobs.lock().unwrap_or_else(|e| e.into_inner())
    }
    pub fn insert(&self, raw: Arc<str>, order: Arc<Order>) -> String {
        let key = id();
        let order_key = store::order_key(&order);
        self.lock().orders.insert(
            key.clone(),
            Input {
                raw,
                order,
                order_key,
            },
        );
        key
    }
    pub fn input(&self, key: &str) -> Result<Input> {
        self.lock()
            .orders
            .get(key)
            .cloned()
            .ok_or_else(|| Error::missing("Không tìm thấy đơn hàng."))
    }
    pub fn view(&self, key: &str) -> Result<View> {
        let r = self.lock();
        let j = r.plans.get(key).ok_or_else(no_plan)?;
        let place = r.waiting.iter().position(|x| x == key).map_or(0, |i| i + 1);
        let elapsed = j.elapsed(Instant::now());
        Ok(View {
            meta: j.meta.clone(),
            meta_failed: j.meta_failed,
            order_key: j.order_key.clone(),
            scores: j.scores.clone(),
            best: j.best(),
            order: j.order.clone(),
            snap: j.snap.clone(),
            elapsed,
            place,
        })
    }

    pub fn list(&self, filter: Option<&str>, newest: bool) -> Vec<Row> {
        let mut groups: HashMap<String, Vec<Row>> = HashMap::new();
        {
            let r = self.lock();
            let now = Instant::now();
            for (id, j) in &r.plans {
                if filter.is_some_and(|k| k != j.order_key) {
                    continue;
                }
                let s = &j.snap;
                groups.entry(j.order_key.clone()).or_default().push(Row {
                    plan_id: id.clone(),
                    order_key: j.order_key.clone(),
                    meta: j.meta.clone(),
                    mode: s.settings.mode,
                    limits: s.settings.limits,
                    proposed: s.proposed(),
                    max_minutes: s.settings.max_minutes,
                    state: s.state,
                    elapsed_s: j.elapsed(now),
                    best: j.best(),
                    rank: None,
                });
            }
        }
        rank(groups.into_values().collect(), newest)
    }

    // Reserve just the metadata writer. Publications, edits and reads continue
    // with the last committed metadata while the replacement is on disk.
    pub fn patch(
        &self,
        key: &str,
        name: Option<Option<String>>,
        pinned: Option<bool>,
    ) -> Result<(String, bool)> {
        let mut r = self.lock();
        let mut next = loop {
            let j = r.plans.get_mut(key).ok_or_else(no_plan)?;
            if !j.writing_meta {
                j.writing_meta = true;
                break j.meta.clone();
            }
            r = self.finished.wait(r).unwrap_or_else(|e| e.into_inner());
        };
        drop(r);
        if let Some(n) = name {
            next.name = n;
        }
        if let Some(pin) = pinned {
            next.pinned = pin;
        }
        let result = next.save(&self.dir, key);
        let mut r = self.lock();
        let j = r.plans.get_mut(key).unwrap();
        j.writing_meta = false;
        self.finished.notify_all();
        result?;
        j.meta = next;
        j.meta_failed = false;
        let s = &j.snap.settings;
        Ok((j.meta.display(s.mode, s.limits), j.meta.pinned))
    }

    fn seeds(
        &self,
        key: &str,
        parent: &Arc<Snapshot>,
        order: &Order,
        child: &mut Snapshot,
    ) -> Result<Vec<Marker>> {
        let cached = {
            let r = self.lock();
            let j = r.plans.get(key).ok_or_else(no_plan)?;
            if j.busy || j.snap.state.active() || !Arc::ptr_eq(parent, &j.snap) {
                return Err(Error::conflict("Kế hoạch đang thay đổi. Hãy tải lại."));
            }
            j.library.clone()
        };
        let mut library =
            cached.map_or_else(|| store::load_library(&self.dir, key), |lib| (*lib).clone());
        let settings = &child.settings;
        for m in &mut library {
            m.mode = settings.mode;
        }
        let mut options = vec![];
        for mut c in parent.options.iter().cloned() {
            for l in &mut c.plan.lines {
                l.marker.mode = settings.mode;
                library.push(l.marker.clone());
            }
            let fits = |l: &Line| check_marker(order, &l.marker, &settings.limits).is_ok();
            if c.plan.lines.iter().all(fits) && c.checked_export(order, settings).is_ok() {
                options.push(hpfn_planner::PlanOption::new(c.plan));
            }
        }
        // Persist eligible options in warm.best order. Edits belong to the
        // parent only. The child's search can replace every slot.
        options.sort_by(|a, b| a.fabric.total_cmp(&b.fabric));
        child.options = ["A", "B", "C"]
            .into_iter()
            .zip(options)
            .map(|(key, option)| store::Choice {
                key: key.into(),
                edited: false,
                valid: true,
                reference: key == "C" && choices::is_chain(order, &settings.limits, &option.plan),
                plan: option.plan,
                same_as: None,
            })
            .collect();
        child.refresh_duplicates();
        Ok(library)
    }

    // Reserve FIFO position before disk I/O. Only the ready head can start.
    // The registry owns the live result even when checkpoint writes fail.
    pub fn enqueue(
        self: &Arc<Self>,
        settings: Settings,
        since: Instant,
        meta: Metadata,
        parent: Option<Arc<Snapshot>>,
    ) -> Result<String> {
        let input = self.input(&settings.order_id)?;
        let o = settings.apply(&input.order)?;
        let key = id();
        let mut snap = Snapshot {
            raw: input.raw,
            settings,
            state: Phase::Queued,
            elapsed_s: 0.,
            error: None,
            warning: None,
            options: vec![],
        };
        let source = meta.parent_id.as_deref().zip(parent.as_ref());
        let library = match source {
            Some((id, s)) => self.seeds(id, s, &o, &mut snap)?,
            _ => vec![],
        };
        let library = Arc::new(library);
        let mut job = Job::new(o, snap, since, input.order_key, meta.clone());
        job.busy = true;
        job.writing_meta = true;
        job.library = Some(library.clone());
        {
            let mut r = self.lock();
            if let Some((id, s)) = source {
                let j = &r.plans[id];
                if j.busy || !Arc::ptr_eq(s, &j.snap) {
                    return Err(Error::conflict("Kế hoạch đang thay đổi. Hãy tải lại."));
                }
            }
            r.reserve(&key)?;
            r.plans.insert(key.clone(), job);
        }
        // Creation retains the existing in-memory fallback on I/O failure.
        let meta_failed = meta.save(&self.dir, &key).is_err();
        {
            let mut r = self.lock();
            let j = r.plans.get_mut(&key).unwrap();
            // Plain new plans can also recover through the legacy defaults.
            j.meta_failed = meta_failed && (meta.order_name.is_some() || meta.parent_id.is_some());
            j.writing_meta = false;
            self.finished.notify_all();
        }
        self.save_queued(&key, source.map(|_| library.as_slice()));
        Ok(key)
    }
    pub fn resume(self: &Arc<Self>, key: &str, minutes: u32) -> Result<()> {
        {
            let mut r = self.lock();
            let j = r.plans.get(key).ok_or_else(no_plan)?;
            if j.busy || j.snap.state.active() {
                return Err(Error::conflict("Kế hoạch đang chạy hoặc đang chờ."));
            }
            if j.snap.state == Phase::Failed && j.snap.options.is_empty() {
                return Err(Error::conflict(
                    "Kế hoạch thất bại chưa có phương án để chạy tiếp.",
                ));
            }
            r.reserve(key)?;
            r.plans
                .get_mut(key)
                .unwrap()
                .restart(minutes, Instant::now());
        }
        self.save_queued(key, None);
        Ok(())
    }
    fn save_queued(self: &Arc<Self>, key: &str, library: Option<&[Marker]>) {
        let mut snap = self.lock().plans[key].snap.clone();
        Arc::make_mut(&mut snap).save(&self.dir, key, library);

        let mut r = self.lock();
        let j = r.plans.get_mut(key).unwrap();
        j.snap = snap;
        j.busy = false;
        self.finished.notify_all();
        drop(r);
        self.kick();
    }
    fn kick(self: &Arc<Self>) {
        let mut r = self.lock();
        if r.running || r.waiting.front().is_none_or(|k| r.plans[k].busy) {
            return;
        }
        let key = r.waiting.pop_front().unwrap();
        r.running = true;
        let j = r.plans.get_mut(&key).unwrap();
        Arc::make_mut(&mut j.snap).state = Phase::Running;
        let app = self.clone();
        drop(r);
        let name = key.clone();
        if thread::Builder::new()
            .spawn(move || app.coordinate(&key, || app.search(&key)))
            .is_err()
        {
            self.finish(
                &name,
                Err("Không khởi động được luồng lập kế hoạch.".into()),
            );
        }
    }
    fn coordinate(self: &Arc<Self>, key: &str, run: impl FnOnce() -> Outcome) {
        let outcome = catch_unwind(AssertUnwindSafe(run))
            .unwrap_or_else(|_| Err("Gặp lỗi nội bộ khi lập kế hoạch.".into()));
        self.finish(key, outcome);
    }
    fn search(&self, key: &str) -> Outcome {
        let (order, stop, snap, library) = {
            let mut r = self.lock();
            let j = r.plans.get_mut(key).unwrap();
            (
                j.order.clone(),
                j.stop.clone(),
                j.snap.clone(),
                j.library.take(),
            )
        };
        let opts = SearchOptions {
            max_seconds: f64::from(snap.settings.max_minutes) * 60.,
            ..self.options
        };
        let warm = Warm {
            library: library
                .map(Arc::unwrap_or_clone)
                .unwrap_or_else(|| store::load_library(&self.dir, key)),
            best: snap.best(),
        };
        // Accumulate publications in this run's snapshot. A late error or
        // stop must finish from the last publication, even on a full disk.
        let mut next = (*snap).clone();
        let (result, library) = Search::resume(
            &order,
            snap.settings.mode,
            &snap.settings.limits,
            opts,
            self.nester.as_ref(),
            &stop,
            warm,
            |update, lib| match update {
                Update::Plan(p) => {
                    next.publish(p);
                    next.elapsed_s = self.lock().plans[key].elapsed(Instant::now());
                    next.save(&self.dir, key, Some(lib));
                    let published = Arc::new(next.clone());
                    let cache = scores(&order, &published);
                    let mut r = self.lock();
                    let j = r.plans.get_mut(key).unwrap();
                    j.scores = cache;
                    j.snap = published;
                }
                Update::Log(s) if s.starts_with("Bỏ ") => eprintln!("Kế hoạch {key}: {s}"),
                Update::Log(_) => {}
            },
        );
        match result {
            Ok(p) => next.publish(&p),
            Err(e) => next.error = Some(e.to_string()),
        }
        Ok((next, library))
    }
    fn finish(self: &Arc<Self>, key: &str, outcome: Outcome) {
        let (last, elapsed, stopped) = {
            let mut r = self.lock();
            let j = r.plans.get_mut(key).unwrap();
            j.busy = true;
            (
                j.snap.clone(),
                j.elapsed(Instant::now()),
                j.stop.load(Ordering::Acquire),
            )
        };
        let (mut next, library) = match outcome {
            Ok((snap, lib)) => (snap, Some(lib)),
            Err(error) => {
                let mut saved = (*last).clone();
                saved.error = Some(error);
                (saved, None)
            }
        };
        next.elapsed_s = elapsed;
        next.state = if stopped {
            next.error = None;
            Phase::Stopped
        } else if next.error.is_some() {
            Phase::Failed
        } else {
            Phase::Done
        };
        next.save(&self.dir, key, library.as_deref());
        let order = self.lock().plans[key].order.clone();
        let cache = scores(&order, &next);
        let mut r = self.lock();
        let j = r.plans.get_mut(key).unwrap();
        j.snap = Arc::new(next);
        j.scores = cache;
        j.library = library.map(Arc::new);
        j.busy = false;
        r.running = false;
        self.finished.notify_all();
        drop(r);
        self.kick();
    }
    pub fn stop(self: &Arc<Self>, key: &str) -> Result<Phase> {
        let mut r = self.lock();
        let token = r.plans.get(key).ok_or_else(no_plan)?.stop.clone();
        loop {
            let j = r.plans.get_mut(key).unwrap();
            if !Arc::ptr_eq(&token, &j.stop) {
                return Ok(Phase::Stopped);
            }
            if !j.snap.state.active() {
                return Ok(j.snap.state);
            }
            if j.snap.state == Phase::Queued && !j.busy {
                j.busy = true;
                let mut next = (*j.snap).clone();
                next.state = Phase::Stopped;
                next.elapsed_s = j.elapsed(Instant::now());
                r.waiting.retain(|x| x != key);
                drop(r);
                next.save(&self.dir, key, None);
                let mut r = self.lock();
                let j = r.plans.get_mut(key).unwrap();
                j.busy = false;
                j.snap = Arc::new(next);
                self.finished.notify_all();
                drop(r);
                self.kick();
                return Ok(Phase::Stopped);
            }
            token.store(true, Ordering::Release);
            r = self.finished.wait(r).unwrap_or_else(|e| e.into_inner());
        }
    }
    pub fn edit(
        &self,
        key: &str,
        old: &View,
        mut new: Snapshot,
        index: usize,
    ) -> Result<Arc<Snapshot>> {
        // Rounding can invalidate a checked marker. Validate the entire option
        // before reserving the write, then reject a stale view under the lock.
        let choice = &mut new.options[index];
        choice
            .checked_export(&old.order, &new.settings)
            .map_err(Error::bad)?;
        choice.valid = true;
        choice.edited = true;
        new.refresh_duplicates();
        {
            let mut r = self.lock();
            let j = r.plans.get_mut(key).ok_or_else(no_plan)?;
            if j.busy || j.snap.state.active() || !Arc::ptr_eq(&old.snap, &j.snap) {
                return Err(Error::conflict("Kế hoạch đang thay đổi. Hãy tải lại."));
            }
            j.busy = true;
        }
        new.save(&self.dir, key, None);
        let cache = scores(&old.order, &new);
        let mut r = self.lock();
        let j = r.plans.get_mut(key).unwrap();
        j.busy = false;
        j.scores = cache;
        j.snap = Arc::new(new);
        Ok(j.snap.clone())
    }
    pub fn nest(
        self: &Arc<Self>,
        order: Arc<Order>,
        limits: Limits,
        req: NestRequest,
    ) -> Result<String> {
        let key = id();
        let since = Instant::now();
        {
            let mut r = self.lock();
            if r.active_nests >= 2 {
                return Err(Error::busy(
                    "Đã có hai lượt giác đang chạy. Hãy thử lại sau.",
                ));
            }
            r.active_nests += 1;
            r.nests.insert(
                key.clone(),
                (
                    since,
                    NestView {
                        order: order.clone(),
                        state: Phase::Running,
                        elapsed: 0.,
                        result: None,
                        error: None,
                    },
                ),
            );
        }
        let app = self.clone();
        let k = key.clone();
        let worker = thread::Builder::new().spawn(move || {
            let result = catch_unwind(AssertUnwindSafe(|| {
                best_marker(app.nester.as_ref(), &order, limits, req, since)
            }));
            let mut r = app.lock();
            r.active_nests -= 1;
            let (_, v) = r.nests.get_mut(&k).unwrap();
            v.elapsed = since.elapsed().as_secs_f64();
            match result {
                Ok(Some(m)) => {
                    v.result = Some(Arc::new(m));
                    v.state = Phase::Done;
                }
                other => {
                    v.state = Phase::Failed;
                    let why = if other.is_err() {
                        "Gặp lỗi nội bộ khi giác sơ đồ."
                    } else {
                        "Không tìm thấy sơ đồ hợp lệ. Hãy kiểm tra giới hạn và chi tiết đã khóa."
                    };
                    v.error = Some(why.into());
                }
            }
        });
        if worker.is_err() {
            let mut r = self.lock();
            r.active_nests -= 1;
            r.nests.remove(&key);
            return Err(Error::internal("Không khởi động được luồng giác sơ đồ."));
        }
        Ok(key)
    }
    pub fn nest_view(&self, key: &str) -> Result<NestView> {
        let r = self.lock();
        let (start, v) = r
            .nests
            .get(key)
            .ok_or_else(|| Error::missing("Không tìm thấy lượt giác sơ đồ."))?;
        let mut v = v.clone();
        if v.state == Phase::Running {
            v.elapsed = start.elapsed().as_secs_f64()
        }
        Ok(v)
    }
}
fn no_plan() -> Error {
    Error::missing("Không tìm thấy kế hoạch.")
}

pub(super) fn efficiency(o: &Order, m: &Marker) -> f64 {
    metrics(
        o,
        &Plan {
            lines: vec![Line {
                marker: m.clone(),
                spreads: vec![1],
            }],
        },
        0.,
    )
    .overall_efficiency_pct
}

fn best_marker(
    nester: &dyn Nester,
    o: &Order,
    limits: Limits,
    req: NestRequest,
    since: Instant,
) -> Option<Marker> {
    let budget = crate::compact::NestBudget::new(since, req.seconds)?;
    let auto = req.ratio.is_empty();
    let mixes = if auto {
        mixes::start_mixes(o, &limits)
    } else {
        vec![req.ratio.clone()]
    };
    if mixes.is_empty() {
        return None;
    }
    let attempts = mixes.len().max(4);
    let cancel = AtomicBool::new(false);
    let marker = thread::scope(|scope| {
        let mut workers = vec![];
        for lane in 0..4 {
            let mixes = &mixes;
            let cancel = &cancel;
            let req = &req;
            workers.push(scope.spawn(move || {
                let mut best = None;
                let mut tasks = (lane..attempts).step_by(4);
                while let Some(i) = tasks.next() {
                    let left = budget.nest_seconds - since.elapsed().as_secs_f64();
                    if left <= 0. {
                        break;
                    }
                    let r = NestRequest {
                        ratio: mixes[i % mixes.len()].clone(),
                        seconds: left / (tasks.len() + 1) as f64,
                        seed: req.seed.wrapping_add(i as u64),
                        // Half of the tries stay free of the half-turn pairing.
                        symmetric: req.symmetric && i % 2 == 0,
                        ..req.clone()
                    };
                    let Ok(m) = nester.nest(o, &r, cancel) else {
                        continue;
                    };
                    if m.mode != r.mode
                        || m.ratio != r.ratio
                        || check_marker(o, &m, &limits).is_err()
                        || check_layout(o, &m, &limits).is_err()
                    {
                        continue;
                    }
                    if r.start
                        .iter()
                        .flatten()
                        .filter(|p| p.locked)
                        .any(|p| !m.placed.contains(p))
                    {
                        continue;
                    }
                    let score = if auto { efficiency(o, &m) } else { -m.length };
                    if best.as_ref().is_none_or(|(s, _)| score > *s) {
                        best = Some((score, m))
                    }
                }
                best
            }));
        }
        workers
            .into_iter()
            .filter_map(|w| w.join().expect("Lỗi luồng giác"))
            .max_by(|a, b| a.0.total_cmp(&b.0))
            .map(|(_, m)| m)
    })?;
    let short = hpfn_planner::search::checked_compaction(
        nester,
        o,
        &marker,
        &limits,
        budget.deadline(),
        &cancel,
    );
    Some(short.unwrap_or(marker))
}

#[cfg(test)]
mod tests {
    use super::*;
    use hpfn_planner::NestError;

    #[test]
    fn rank_includes_exactly_ten_mm_after_conversion_to_metres() {
        let row = |id: &str, total_m, elapsed_s| Row {
            plan_id: id.into(),
            order_key: String::new(),
            meta: Metadata::new(None),
            mode: Mode::One,
            limits: Limits::default(),
            proposed: Limits::default(),
            max_minutes: 1,
            state: Phase::Done,
            elapsed_s,
            best: Some(Score {
                key: "A".into(),
                total_m,
                efficiency: 0.,
                markers: 1,
                spreads: 1,
            }),
            rank: None,
        };
        let check = |short, long, first| {
            let rows = rank(
                vec![vec![row("slow", short, 60.), row("fast", long, 10.)]],
                false,
            );
            assert_eq!(rows[0].plan_id, first, "{short} m vs {long} m");
            assert_eq!((rows[0].rank, rows[1].rank), (Some(1), Some(2)));
        };
        check(2.001, 2.011, "fast");
        check(2.001, 2.01101, "slow");
        // Round each endpoint, not the difference.
        check(2.0010004, 2.0110006, "slow");
        check(2.0010006, 2.0110014, "fast");
        for mm in 1..=10_000 {
            check(f64::from(mm) / 1000., f64::from(mm + 10) / 1000., "fast");
        }
    }

    struct Block;
    impl Nester for Block {
        fn nest(
            &self,
            _: &Order,
            _: &NestRequest,
            stop: &AtomicBool,
        ) -> std::result::Result<Marker, NestError> {
            while !stop.load(Ordering::Acquire) {
                thread::sleep(std::time::Duration::from_millis(1));
            }
            Err(NestError::Cancelled)
        }
    }

    #[test]
    fn elapsed_counts_waiting_and_excludes_pauses() {
        let raw:Arc<str>=r#"{"W":30,"order":{"S":1},"pieces":[{"size":"S","id":"a","quantity":1,"vertices":[[0,0],[10,0],[10,10]]}]}"#.into();
        let order = store::parse(&raw).unwrap().0;
        let settings =
            serde_json::from_value(serde_json::json!({"order_id":id(),"mode":"one"})).unwrap();
        let t = Instant::now();
        let at = |n| t + std::time::Duration::from_secs(n);
        let mut job = Job::new(
            order,
            Snapshot {
                settings,
                raw,
                state: Phase::Running,
                elapsed_s: 0.,
                error: None,
                warning: None,
                options: vec![],
            },
            t,
            String::new(),
            Metadata::new(None),
        );
        let elapsed = job.elapsed(at(10));
        let s = Arc::make_mut(&mut job.snap);
        s.elapsed_s = elapsed;
        s.state = Phase::Stopped;
        assert_eq!(job.elapsed(at(70)), 10.);
        job.restart(15, at(70));
        assert_eq!(job.elapsed(at(72)), 12.);
        let s = Arc::make_mut(&mut job.snap);
        s.elapsed_s = 12.;
        s.state = Phase::Running;
        assert_eq!(job.elapsed(at(75)), 15.);
    }

    #[test]
    fn resume_with_only_an_equal_length_a_replaces_a_damaged_edit() {
        use hpfn_planner::{Mode, PlanOption, PlanOptions, fallback};

        let dir = std::env::temp_dir().join(format!("hpfn-resume-{}", id()));
        std::fs::create_dir(&dir).unwrap();
        let key = id();
        let raw: Arc<str> = r#"{"W":30,"order":{"S":1},"pieces":[{"size":"S","id":"a","quantity":1,"vertices":[[0,0],[10,0],[10,10]]}]}"#.into();
        let order = store::parse(&raw).unwrap().0;
        let settings: Settings =
            serde_json::from_value(serde_json::json!({"order_id":id(),"mode":"one"})).unwrap();
        let plan = fallback::plan_zero(&order, Mode::One, &settings.limits).unwrap();
        let only_a = PlanOptions {
            a: PlanOption::new(plan),
            b: None,
            c: None,
            proposed: settings.limits,
        };
        let mut saved = Snapshot {
            settings,
            raw,
            state: Phase::Stopped,
            elapsed_s: 0.,
            error: None,
            warning: None,
            options: vec![],
        };
        saved.publish(&only_a);
        saved.options[0].edited = true;
        saved.options[0].plan.lines[0].marker.placed[0].ty = -1.;
        saved.save(&dir, &key, None);
        let app = App::new(dir.clone(), 1, Arc::new(Block)).unwrap();
        // Hold dispatch so the only publication is the exact planner result above.
        app.lock().running = true;
        app.resume(&key, 1).unwrap();
        let mut next = (*app.view(&key).unwrap().snap).clone();
        assert!(!next.options[0].valid);
        next.publish(&only_a);
        assert_eq!(next.options.len(), 1);
        let a = &next.options[0];
        assert_eq!(a.key, "A");
        assert!(a.valid && !a.edited);
        a.checked_export(&order, &next.settings).unwrap();
        std::fs::remove_dir_all(dir).unwrap();
    }

    #[test]
    fn coordinator_panic_keeps_queue_live() {
        let dir = std::env::temp_dir().join(format!("hpfn-panic-{}", id()));
        let options = SearchOptions {
            threads: 1,
            close_at_floor: false,
            ..Default::default()
        };
        let app = App::with_options(dir.clone(), options, Arc::new(Block)).unwrap();
        let raw:Arc<str>=r#"{"W":30,"order":{"S":1},"pieces":[{"size":"S","id":"a","quantity":1,"vertices":[[0,0],[10,0],[10,10]]}]}"#.into();
        let o = store::parse(&raw).unwrap().0;
        let order_id = app.insert(raw, Arc::new(o));
        let settings: Settings =
            serde_json::from_value(serde_json::json!({"order_id":order_id,"mode":"set"})).unwrap();
        // Hold the dispatcher until the first coordinator is supplied here.
        app.lock().running = true;
        let first = app
            .enqueue(settings.clone(), Instant::now(), Metadata::new(None), None)
            .unwrap();
        let second = app
            .enqueue(settings, Instant::now(), Metadata::new(None), None)
            .unwrap();
        {
            let mut r = app.lock();
            assert_eq!(r.waiting.pop_front().unwrap(), first);
            Arc::make_mut(&mut r.plans.get_mut(&first).unwrap().snap).state = Phase::Running;
        }
        app.coordinate(&first, || panic!("coordinator failed"));
        let v = app.view(&first).unwrap();
        assert_eq!(v.snap.state, Phase::Failed);
        assert!(v.snap.error.as_ref().unwrap().contains("nội bộ"));
        assert_eq!(app.view(&second).unwrap().snap.state, Phase::Running);
        assert_eq!(app.stop(&second).unwrap(), Phase::Stopped);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
