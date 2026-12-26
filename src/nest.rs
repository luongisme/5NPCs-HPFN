//! One mixed marker. Physical keys stay outside Sparrow, whose placement
//! handles change on every move. The planner validates exact starts and rounded moves
//! before they can become a result or a bisection bound.
use crate::geom::{Bounds, area};
use hpfn_planner::{
    BORDER_EPS as EPS, Key, Limits, Marker, Mode, NestError, NestRequest, Nester, Order, Placed,
    Problem, Rot, check_marker, export::check_layout,
};
use jagua_rs::Instant;
use jagua_rs::geometry::shape_modification::ShapeModifyConfig;
use jagua_rs::io::{ext_repr::*, import::Importer};
use jagua_rs::probs::spp::{
    entities::{SPInstance, SPPlacement, SPProblem, SPSolution, Strip},
    io::{self as spp, ext_repr::ExtSPSolution},
};
use rand::{SeedableRng, rngs::Xoshiro256PlusPlus};
use sparrow::{
    config::{DEFAULT_SPARROW_CONFIG, SparrowConfig},
    optimizer::{
        optimize,
        separator::{Separator, image},
    },
    util::{
        listener::{DummySolListener, ReportType, SolutionListener},
        terminator::Terminator,
    },
};
use std::{
    collections::HashMap,
    sync::atomic::{AtomicBool, Ordering},
    time::Duration,
};

const EXPLORE: f64 = 0.7;

pub struct SparrowNester {
    pub gap: f64,
    pub check: fn(&Order, &Marker, &Limits) -> Result<(), String>,
}

impl Default for SparrowNester {
    fn default() -> Self {
        Self {
            gap: 0.005,
            check: |o, m, l| check_marker(o, m, l).map_err(|errors| errors[0].to_string()),
        }
    }
}

fn internal(e: impl std::fmt::Display) -> NestError {
    NestError::Internal(e.to_string())
}

pub(crate) struct Stop<'a> {
    pub(crate) flag: &'a AtomicBool,
    pub(crate) deadline: Option<Instant>,
    pub(crate) on_poll: &'a (dyn Fn() + Sync),
}
impl Stop<'_> {
    fn check(&self) -> Result<(), NestError> {
        if self.flag.load(Ordering::Acquire) {
            Err(NestError::Cancelled)
        } else {
            Ok(())
        }
    }
}
impl Terminator for Stop<'_> {
    fn cancelled(&self) -> bool {
        (self.on_poll)();
        self.flag.load(Ordering::Acquire)
    }
    fn kill(&self) -> bool {
        self.cancelled() || self.deadline.is_some_and(|d| Instant::now() >= d)
    }
    fn new_timeout(&mut self, d: Duration) {
        self.deadline = Some(Instant::now() + d)
    }
    fn timeout_at(&self) -> Option<Instant> {
        self.deadline
    }
}

pub(crate) fn vertices(o: &Order, p: Placed) -> impl Iterator<Item = [f64; 2]> + '_ {
    let s = if p.rot == Rot::R0 { 1. } else { -1. };
    o.pieces[p.key.piece]
        .vertices
        .iter()
        .map(move |[x, y]| [p.tx + s * x, p.ty + s * y])
}

fn in_bounds(b: Bounds, width: f64) -> bool {
    b.lo[0] >= -EPS && b.lo[1] >= -EPS && b.hi[1] <= width + EPS && b.hi[0].is_finite()
}

pub(crate) struct Group {
    pub(crate) keys: Vec<Key>,
    pub(crate) rotation: Option<Rot>,
    pub(crate) start: Option<Placed>,
}
impl Group {
    fn pinned(&self) -> bool {
        self.start.is_some_and(|p| p.locked)
    }
}

pub(crate) fn groups(
    o: &Order,
    r: &NestRequest,
    stop: &Stop,
) -> Result<(Vec<Group>, bool), NestError> {
    if r.ratio.len() != o.sizes.len() || !o.width.is_finite() || o.width <= 0. {
        return Err(internal("invalid ratio or width"));
    }
    let limits = Limits {
        table_len: r.max_len,
        ..Default::default()
    };
    let mut starts = HashMap::new();
    let mut fixed = HashMap::new();
    let mut locks = vec![];
    for &p in r.start.iter().flatten() {
        stop.check()?;
        if !p.locked && (!p.tx.is_finite() || !p.ty.is_finite()) {
            return Err(internal("nonfinite start"));
        }
        if starts.insert(p.key, p).is_some() {
            return Err(NestError::Locked("repeated start key".into()));
        }
        if p.locked {
            if r.mode == Mode::Set
                && fixed
                    .insert(p.key.set, p.rot)
                    .is_some_and(|other| p.rot != other)
            {
                return Err(NestError::Locked("conflicting set directions".into()));
            }
            locks.push(p);
        }
    }
    // Locked pieces decide first. Every other set keeps the direction of the
    // start, so the start stays usable when another set is locked.
    if r.mode == Mode::Set {
        for p in r.start.iter().flatten() {
            fixed.entry(p.key.set).or_insert(p.rot);
        }
    }
    let symmetric = r.use_symmetry(o);
    let mut take_start = |key| {
        starts
            .remove(&key)
            .ok_or_else(|| NestError::Locked(format!("missing start key {key:?}")))
    };
    let mut result = vec![];
    let mut next = 1u32;
    let mut flip = r.seed % 2 == 1;
    for (size, &n) in r.ratio.iter().enumerate() {
        if n == 0 {
            continue;
        }
        let end = next
            .checked_add(n)
            .ok_or_else(|| internal("too many sets"))?;
        let mut sets = [vec![], vec![]];
        for set in next..end {
            stop.check()?;
            let rot = if r.mode == Mode::Set {
                fixed.get(&set).copied().unwrap_or_else(|| {
                    let rotation = if flip { Rot::R180 } else { Rot::R0 };
                    flip = !flip;
                    rotation
                })
            } else {
                Rot::R0
            };
            sets[usize::from(rot == Rot::R180)].push(set);
        }
        next = end;
        let before = result.len();
        for (piece, item) in o.pieces.iter().enumerate().filter(|(_, p)| p.size == size) {
            if item.vertices.len() < 3
                || !item.vertices.iter().flatten().all(|v| v.is_finite())
                || area(&item.vertices) <= 0.
            {
                return Err(internal("invalid polygon"));
            }
            // A half-turn leaves both extents unchanged.
            let [l, w] = Bounds::of(item.vertices.iter().copied()).size();
            if !o.fits_height(w) || !limits.fits_length(l) {
                return Err(NestError::PieceTooBig { piece });
            }
            if symmetric {
                // One Sparrow item per orbit. Its two copies can exchange
                // places, but can only have each other as partners.
                for set in (end - n..end).step_by(2) {
                    for copy in 0..item.quantity {
                        stop.check()?;
                        let odd = Key { piece, set, copy };
                        let even = Key {
                            set: set + 1,
                            ..odd
                        };
                        // Matching already checked the even slots as a multiset.
                        // Only the odd pose is needed to reconstruct the orbit.
                        let start = if r.start.is_some() {
                            take_start(even)?;
                            Some(take_start(odd)?)
                        } else {
                            None
                        };
                        result.push(Group {
                            keys: vec![odd, even],
                            rotation: None,
                            start,
                        });
                    }
                }
                continue;
            }
            // Match nest0's size, file, then orientation order for cold searches.
            for (ids, dir) in sets.iter().zip([Rot::R0, Rot::R180]) {
                let rotation = if r.mode == Mode::Free {
                    item.angle
                } else {
                    Some(dir)
                };
                let mut keys = vec![];
                for &set in ids {
                    for copy in 0..item.quantity {
                        stop.check()?;
                        let key = Key { piece, set, copy };
                        if r.start.is_some() {
                            let p = take_start(key)?;
                            if p.locked && rotation.is_some_and(|rot| p.rot != rot) {
                                return Err(NestError::Locked(format!(
                                    "forbidden rotation {key:?}"
                                )));
                            }
                            result.push(Group {
                                keys: vec![key],
                                rotation,
                                start: Some(p),
                            });
                        } else {
                            keys.push(key)
                        }
                    }
                }
                if !keys.is_empty() {
                    result.push(Group {
                        keys,
                        rotation,
                        start: None,
                    });
                }
            }
        }
        if result.len() == before {
            return Err(internal("size without pieces"));
        }
    }
    if !starts.is_empty() {
        return Err(NestError::Locked("unexpected start key".into()));
    }
    if result.is_empty() {
        return Err(internal("empty marker"));
    }
    stop.check()?;
    if !locks.is_empty() {
        // All start keys were accounted for above. Only the movable pieces
        // are absent from this geometry check, and may still overlap.
        let marker = Marker {
            ratio: r.ratio.clone(),
            mode: r.mode,
            length: Bounds::of(locks.iter().flat_map(|&p| vertices(o, p))).hi[0],
            placed: locks,
        };
        if let Err(errors) = check_marker(o, &marker, &Limits::default())
            && let Some(problem) = errors
                .iter()
                .find(|e| !matches!(e, Problem::Missing { .. }))
        {
            return Err(NestError::Locked(problem.to_string()));
        }
    }
    stop.check()?;
    result.sort_by_key(Group::pinned);
    Ok((result, symmetric))
}

// Same strip initialization as jagua's spp::import_instance, with a
// cancellation point between imports instead of one uninterruptible batch.
fn import(
    o: &Order,
    groups: &[Group],
    gap: f64,
    cfg: &SparrowConfig,
    stop: &Stop,
) -> Result<SPInstance, NestError> {
    let height = (o.width + gap) as f32;
    let gap = gap as f32;
    let importer = Importer::new(
        cfg.cde_config,
        cfg.poly_simpl_tolerance,
        cfg.narrow_concavity_cutoff_ratio,
    )
    .with_min_item_separation(gap)
    .map_err(internal)?;
    let mut items = Vec::with_capacity(groups.len());
    let mut total = 0f32;
    for (i, g) in groups.iter().enumerate() {
        stop.check()?;
        let angles = match g.rotation {
            None => vec![0., 180.],
            Some(Rot::R0) => vec![0.],
            Some(Rot::R180) => vec![180.],
        };
        let v = &o.pieces[g.keys[0].piece].vertices;
        let ext = ExtItem {
            id: i as u64,
            orientation: ExtOrientation {
                rotation: ExtRotation::Discrete { angles },
                reflection_axes: vec![],
            },
            shape: ExtShape::SimplePolygon(ExtSPolygon(
                v.iter().map(|[x, y]| (*x as f32, *y as f32)).collect(),
            )),
            min_quality: None,
        };
        let item = importer.import_item(&ext, i).map_err(internal)?;
        total += item.area() * g.keys.len() as f32;
        items.push((item, g.keys.len()));
    }
    stop.check()?;
    let strip = Strip::new(
        height,
        cfg.cde_config,
        ShapeModifyConfig {
            offset: importer.shape_modify_config.offset,
            simplify_tolerance: None,
            narrow_concavity_cutoff: None,
        },
        gap + total / (height - gap),
    )
    .map_err(internal)?;
    Ok(SPInstance::new(items, strip))
}

fn config(seconds: f64) -> Result<SparrowConfig, NestError> {
    let total = Duration::try_from_secs_f64(seconds).map_err(internal)?;
    if Instant::now().checked_add(total).is_none() {
        return Err(internal("invalid time budget"));
    }
    let mut cfg = DEFAULT_SPARROW_CONFIG;
    cfg.expl_cfg.time_limit = Duration::from_secs_f64(seconds * EXPLORE);
    cfg.cmpr_cfg.time_limit = Duration::from_secs_f64(seconds * (1. - EXPLORE));
    cfg.expl_cfg.separator_config.n_workers = 1;
    cfg.cmpr_cfg.separator_config.n_workers = 1;
    Ok(cfg)
}

struct Search<'a> {
    flag: &'a AtomicBool,
    nester: &'a SparrowNester,
    order: &'a Order,
    req: &'a NestRequest,
    groups: Vec<Group>,
    symmetric: bool,
    first_pin: usize,
    best: Option<Marker>,
    over: Option<f64>,
    error: Option<NestError>,
}

pub(crate) fn round(t: f64) -> f64 {
    (1000. * t).round() / 1000.
}

impl Search<'_> {
    // All paths, including an unchanged start, use the same f64 exit gate.
    fn consider(&mut self, mut placed: Vec<Placed>, exact_start: bool) -> Result<(), NestError> {
        let bounds = |ps: &[Placed]| Bounds::of(ps.iter().flat_map(|&p| vertices(self.order, p)));
        let pinned = self.first_pin < self.groups.len();
        // Rounding can lengthen a touching start or turn contact into overlap.
        // Try the supplied translations first, preserving locks on either path.
        if !exact_start {
            let b = bounds(&placed);
            let dx = if pinned { 0. } else { -b.lo[0] };
            let dy = if pinned {
                0.
            } else {
                (-b.lo[1]).max(0.).min(self.order.width - b.hi[1])
            };
            for p in &mut placed {
                if !p.locked {
                    p.tx = round(p.tx + dx);
                    p.ty = round(p.ty + dy);
                }
            }
        }
        let b = bounds(&placed);
        if !in_bounds(b, self.order.width) || (!exact_start && !pinned && b.lo[0].abs() > EPS) {
            return Err(internal("rounded layout outside fabric or off origin"));
        }
        let length = b.hi[0];
        let improves = self.best.as_ref().is_none_or(|m| length < m.length);
        if !pinned && !improves {
            return Ok(());
        }
        let marker = Marker {
            ratio: self.req.ratio.clone(),
            mode: self.req.mode,
            length,
            placed,
        };
        if self.flag.load(Ordering::Acquire) {
            return Err(NestError::Cancelled);
        }
        // Overlength repairs can guide separation, but cannot be returned.
        let over = self.req.max_len.is_some_and(|max| length > max + EPS);
        let limits = Limits {
            table_len: self.req.max_len.filter(|_| !over),
            ..Default::default()
        };
        (self.nester.check)(self.order, &marker, &limits).map_err(internal)?;
        // A six-decimal export can turn contact into overlap. A failed
        // warm candidate must not displace a usable bound, even on Stop.
        if self.req.start.is_some() {
            check_layout(self.order, &marker, &limits).map_err(internal)?;
        }
        if over {
            self.over = Some(length.min(self.over.unwrap_or(f64::INFINITY)));
        } else if improves {
            self.best = Some(marker);
        }
        Ok(())
    }

    fn candidate(&mut self, sol: &SPSolution) -> Result<(), NestError> {
        let mut used = vec![0; self.groups.len()];
        let mut placed = vec![];
        for item in spp::export(sol, sol.time_stamp).layout.placed_items {
            let i = item.item_id as usize;
            let group = &self.groups[i];
            let key = group.keys[used[i]];
            used[i] += 1;
            if let Some(pin) = group.start.filter(|p| p.locked) {
                // This is an immutable Sparrow obstacle. Retain the exact f64
                // source pose, including signed zero, across the f32 round trip.
                placed.push(pin);
                continue;
            }
            let t = item.transformation;
            let rot = if (t.rotation.rem_euclid(360.) - 180.).abs() < 1. {
                Rot::R180
            } else {
                Rot::R0
            };
            if group.rotation.is_some_and(|r| r != rot) {
                return Err(internal("forbidden Sparrow rotation"));
            }
            let (tx, ty) = t.translation;
            // Partner moves can reorder slots. Only cold pairs take their
            // direction from the seed. Warm pairs retain each set's direction.
            let key = if self.symmetric && self.req.mode == Mode::Set {
                let odd_turned = group
                    .start
                    .map_or(self.req.seed % 2 == 1, |p| p.rot == Rot::R180);
                group.keys[usize::from((rot == Rot::R180) != odd_turned)]
            } else {
                key
            };
            placed.push(Placed {
                key,
                rot,
                tx: tx.into(),
                // Sparrow turns about the padded strip centre. Translate
                // that centre to the physical fabric before rounding.
                ty: if self.symmetric {
                    f64::from(ty) - (f64::from(sol.strip().fixed_height) - self.order.width) / 2.
                } else {
                    ty.into()
                },
                locked: false,
            });
        }
        if self.groups.iter().zip(used).any(|(g, n)| g.keys.len() != n) {
            return Err(internal("incomplete solution"));
        }
        self.consider(placed, false)
    }

    fn run(&mut self, stop: &mut Stop) -> Result<(), NestError> {
        stop.check()?;
        let mut cfg = config(self.req.seconds)?;
        cfg.expl_cfg.separator_config.symmetric = self.symmetric;
        cfg.cmpr_cfg.separator_config.symmetric = self.symmetric;
        if let Some(start) = &self.req.start {
            if self
                .groups
                .iter()
                .all(|g| g.rotation.is_none_or(|r| g.start.unwrap().rot == r))
            {
                // A rejected start can still guide the search. Only fall back
                // to rounding movable poses when the exact start gives no result.
                let _ = self.consider(start.clone(), true);
                if self.best.is_none() {
                    self.error = self.consider(start.clone(), false).err();
                }
            }
            if self.first_pin == 0 {
                return Ok(());
            }
        }
        stop.check()?;
        let inst = import(self.order, &self.groups, self.nester.gap, &cfg, stop)?;
        stop.check()?;
        let rng = Xoshiro256PlusPlus::seed_from_u64(self.req.seed);
        if self.req.start.is_some() {
            self.renest(inst, rng, cfg, stop)
        } else {
            let sol = optimize(inst, rng, self, stop, &cfg.expl_cfg, &cfg.cmpr_cfg, None)
                .map_err(internal)?;
            stop.check()?;
            self.candidate(&sol)
        }
    }

    fn renest(
        &mut self,
        inst: SPInstance,
        rng: Xoshiro256PlusPlus,
        cfg: SparrowConfig,
        stop: &mut Stop,
    ) -> Result<(), NestError> {
        let budget = cfg.expl_cfg.time_limit + cfg.cmpr_cfg.time_limit;
        let end = Instant::now() + budget;
        let gap = self.nester.gap;
        let mut placed_items = vec![];
        let mut current = 0f64;
        let mut low = 0f64;
        let mut area_sum = 0.;
        let mut extra = 0.;
        let mut realigned = false;
        for (i, g) in self.groups.iter().enumerate() {
            stop.check()?;
            let mut p = g.start.unwrap();
            let b = Bounds::of(vertices(self.order, p));
            current = current.max(b.hi[0]);
            area_sum += area(&self.order.pieces[p.key.piece].vertices);
            if p.locked {
                low = low.max(b.hi[0]);
            } else {
                low = low.max(b.size()[0]);
                extra += b.size()[0] + gap;
                if g.rotation.is_some_and(|rot| rot != p.rot) {
                    // Half-turn in place around the world bounding-box centre.
                    realigned = true;
                    p.rot = g.rotation.unwrap();
                    p.tx = b.lo[0] + b.hi[0] - p.tx;
                    p.ty = b.lo[1] + b.hi[1] - p.ty;
                }
            }
            placed_items.push(ExtPlacedItem {
                item_id: i as u64,
                transformation: ExtTransformation {
                    rotation: if p.rot == Rot::R0 { 0. } else { 180. },
                    reflected: false,
                    translation: (p.tx as f32, p.ty as f32),
                },
            });
        }
        if self.symmetric {
            let start = self.req.start.as_ref().unwrap();
            current = Bounds::of(start.iter().flat_map(|&p| vertices(self.order, p))).hi[0];
            // Move the physical centre to the centre of the padded strip.
            let dx = (f64::from((current + gap) as f32) - current) / 2.;
            let dy = (f64::from(inst.base_strip.fixed_height) - self.order.width) / 2.;
            for item in &mut placed_items {
                item.transformation.translation.0 += dx as f32;
                item.transformation.translation.1 += dy as f32;
            }
        }
        let expanded = low + extra + 2. * gap;
        low = low.max(area_sum / self.order.width);
        let warm = ExtSPSolution {
            strip_width: (current + gap) as f32,
            layout: ExtLayout {
                container_id: 0,
                placed_items,
                density: 0.,
            },
            density: 0.,
            run_time_sec: 0,
        };
        stop.check()?;
        let mut seed = spp::import_solution(&inst, &warm).map_err(internal)?;
        if self.symmetric {
            // Snap after jagua centres each polygon. Imaging the internal pose
            // uses exactly the same f32 arithmetic as Sparrow's partner lookup.
            let mut prob = SPProblem::new(inst.clone()).map_err(internal)?;
            prob.restore(&seed);
            for odd in seed.layout_snapshot().placed_items().values() {
                stop.check()?;
                prob.place_item(SPPlacement {
                    item_idx: odd.item().idx(),
                    d_transf: image(odd.d_transf(), prob.strip()),
                });
            }
            seed = prob.save();
        }
        stop.check()?;
        if self.first_pin == self.groups.len() {
            let sol = optimize(
                inst,
                rng,
                self,
                stop,
                &cfg.expl_cfg,
                &cfg.cmpr_cfg,
                Some(&seed),
            )
            .map_err(internal)?;
            stop.check()?;
            return self.candidate(&sol);
        }
        // A lock can force a half-turn. Check that repair even with no search time.
        if realigned && self.req.mode == Mode::Set {
            self.error = self.candidate(&seed).err();
        }
        let mut prob = SPProblem::new(inst).map_err(internal)?;
        prob.restore(&seed);
        stop.check()?;
        let mut config = cfg.expl_cfg.separator_config;
        config.pinned_from = Some(self.first_pin);
        let mut sep = Separator::try_new(prob, rng, config).map_err(internal)?;
        let mut target = current;
        let mut high = self.best.as_ref().map(|m| m.length).or(self.over);
        // Give a failed repair a chance to grow before bisecting. A feasible
        // start may touch, so the positive search gap can reject it.
        while Instant::now() < end {
            stop.check()?;
            stop.deadline = Some(end.min(Instant::now() + budget / 4));
            let (sol, tracker) = sep.separate(stop, &mut DummySolListener);
            stop.check()?;
            let accepted = tracker.get_total_loss() == 0.
                && self
                    .candidate(&sol)
                    .inspect_err(|e| self.error = Some(e.clone()))
                    .is_ok();
            if accepted {
                seed = sol;
                high = self.best.as_ref().map(|m| m.length).or(self.over);
            } else if high.is_some_and(|upper| target < upper) {
                low = target;
            }
            target = if let Some(upper) = high {
                if upper - low < 0.001 {
                    break;
                }
                (low + upper) * 0.5
            } else {
                target.max(expanded)
            };
            stop.check()?;
            if Instant::now() >= end {
                break;
            }
            sep.prob.restore(&seed);
            stop.check()?;
            sep.change_strip_width((target + gap) as f32, None)
                .map_err(internal)?;
        }
        Ok(())
    }
}

impl SolutionListener for Search<'_> {
    fn report(&mut self, kind: ReportType, sol: &SPSolution) {
        if !self.flag.load(Ordering::Acquire)
            && matches!(kind, ReportType::ExplFeas | ReportType::CmprFeas)
            && let Err(e) = self.candidate(sol)
        {
            self.error = Some(e);
        }
    }
}

impl Nester for SparrowNester {
    fn compact(
        &self,
        order: &Order,
        marker: &Marker,
        limits: &Limits,
        deadline: std::time::Instant,
        stop: &AtomicBool,
    ) -> Option<Marker> {
        crate::compact::compact(order, marker, limits, deadline, stop)
    }

    fn nest(
        &self,
        order: &Order,
        req: &NestRequest,
        flag: &AtomicBool,
    ) -> Result<Marker, NestError> {
        self.nest_with_poll(order, req, flag, &|| {})
    }
}

impl SparrowNester {
    /// Observe cancellation polls from inside Sparrow construction or separation.
    #[doc(hidden)]
    pub fn nest_with_poll(
        &self,
        order: &Order,
        req: &NestRequest,
        flag: &AtomicBool,
        on_poll: &(dyn Fn() + Sync),
    ) -> Result<Marker, NestError> {
        if flag.load(Ordering::Acquire) {
            return Err(NestError::Cancelled);
        }
        if !self.gap.is_finite() || self.gap < 0. || req.max_len.is_some_and(|v| !v.is_finite()) {
            return Err(internal("invalid gap or length limit"));
        }
        let pool = rayon::ThreadPoolBuilder::new()
            .num_threads(1)
            .build()
            .map_err(internal)?;
        pool.install(|| {
            let mut stop = Stop {
                flag,
                deadline: None,
                on_poll,
            };
            let (groups, symmetric) = groups(order, req, &stop)?;
            let first_pin = groups.partition_point(|g| !g.pinned());
            let mut search = Search {
                flag,
                nester: self,
                order,
                req,
                groups,
                symmetric,
                first_pin,
                best: None,
                over: None,
                error: None,
            };
            let result = search.run(&mut stop);
            if let Some(best) = search.best {
                return Ok(best);
            }
            stop.check()?;
            if search.over.is_some() {
                return Err(NestError::TooLong { best: search.over });
            }
            result?;
            Err(search
                .error
                .unwrap_or_else(|| internal("no feasible layout")))
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use hpfn_planner::Piece;

    #[test]
    fn reference_config_and_item_identity() {
        let cfg = config(2.).unwrap();
        assert_eq!(cfg.expl_cfg.time_limit, Duration::from_millis(1400));
        assert_eq!(cfg.cmpr_cfg.time_limit, Duration::from_millis(600));
        assert_eq!(cfg.expl_cfg.separator_config.n_workers, 1);
        assert_eq!(cfg.cmpr_cfg.separator_config.n_workers, 1);

        let o = Order {
            width: 100.,
            table_len: None,
            sizes: vec!["M".into()],
            demand: vec![2],
            pieces: vec![Piece {
                id: "A".into(),
                size: 0,
                quantity: 2,
                angle: None,
                vertices: vec![[0., 0.], [60., 0.], [0., 80.]],
            }],
        };
        let mut r = NestRequest {
            ratio: vec![2],
            mode: Mode::Free,
            seconds: 2.,
            seed: 2,
            max_len: None,
            start: None,
            symmetric: false,
        };
        let flag = AtomicBool::new(false);
        let stop = Stop {
            flag: &flag,
            deadline: None,
            on_poll: &|| {},
        };
        let (cold, _) = groups(&o, &r, &stop).unwrap();
        assert_eq!(cold.len(), 1);
        assert_eq!(cold[0].keys.len(), 4);
        assert_eq!(cold[0].rotation, None);
        let instance = import(&o, &cold, SparrowNester::default().gap, &cfg, &stop).unwrap();
        assert_eq!(instance.base_strip.fixed_height, 100.005);
        assert_eq!(instance.base_strip.shape_modify_config.offset, Some(0.0025));
        assert_eq!(instance.item_area(), 9600.);
        r.start = Some(
            cold[0]
                .keys
                .iter()
                .map(|&key| Placed {
                    key,
                    rot: Rot::R0,
                    tx: 0.,
                    ty: 0.,
                    locked: false,
                })
                .collect(),
        );
        let (warm, _) = groups(&o, &r, &stop).unwrap();
        assert_eq!(warm.len(), 4);
        assert!(warm.iter().all(|g| g.keys.len() == 1 && !g.pinned()));
        r.start.as_mut().unwrap()[1].locked = true;
        let (pinned, _) = groups(&o, &r, &stop).unwrap();
        assert_eq!(pinned.partition_point(|g| !g.pinned()), 3);
        assert_eq!(pinned[3].keys[0], cold[0].keys[1]);
    }
}
