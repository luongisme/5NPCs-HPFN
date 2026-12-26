use crate::{
    Limits, Line, Marker, Mode, Order, Plan, check_export, check_marker, export, geom,
    master::{self, Column, SolverOptions, Sparse},
    mixes::{default_cap, tru_lui},
    spreads,
};
use std::{collections::HashMap, time::Instant};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OptionId {
    A,
    B,
    C,
}

#[derive(Debug, Clone)]
pub struct PlanOption {
    pub plan: Plan,
    /// Total fabric in millimetres.
    pub fabric: f64,
    pub same_as: Option<OptionId>,
    /// True only for option C when it presents the trừ lùi chain.
    pub reference: bool,
}

#[derive(Debug, Clone)]
pub struct PlanOptions {
    pub a: PlanOption,
    pub b: Option<PlanOption>,
    pub c: Option<PlanOption>,
    pub proposed: Limits,
}

impl PlanOptions {
    // Saved scores and flags are derived data. Rebuild them before selection,
    // promoting a surviving alternative if the old A fails the export gate.
    pub(crate) fn checked(
        self,
        order: &Order,
        mode: Mode,
        limits: &Limits,
        mut log: impl FnMut(String),
    ) -> Option<Self> {
        let mut valid = [("A", Some(self.a)), ("B", self.b), ("C", self.c)]
            .into_iter()
            .filter_map(|(id, option)| {
                let mut plan = option?.plan;
                if let Err(errors) = check_export(order, mode, limits, &export(order, &plan)) {
                    log(format!("Bỏ phương án {id} đã lưu: {}", errors[0]));
                    return None;
                }
                if plan.lines.iter().any(|l| {
                    l.marker.mode != mode || check_marker(order, &l.marker, limits).is_err()
                }) {
                    log(format!("Bỏ phương án {id} đã lưu: sơ đồ không hợp lệ."));
                    return None;
                }
                for line in &mut plan.lines {
                    measure_length(order, &mut line.marker);
                }
                Some(PlanOption::new(plan))
            });
        Some(Self {
            a: valid.next()?,
            b: valid.next(),
            c: valid.next(),
            proposed: self.proposed,
        })
    }
}

impl PlanOption {
    pub fn new(plan: Plan) -> Self {
        let fabric = plan
            .lines
            .iter()
            .map(|l| l.marker.length * l.spreads.iter().copied().map(f64::from).sum::<f64>())
            .sum();
        Self {
            plan,
            fabric,
            same_as: None,
            reference: false,
        }
    }
    fn same(&self, other: &Self) -> bool {
        totals(line_plies(&self.plan)) == totals(line_plies(&other.plan))
    }
    fn better(&self, other: &Self) -> bool {
        self.fabric < other.fabric
            || (self.fabric == other.fabric && self.plan.lines.len() < other.plan.lines.len())
    }
    fn counts(&self, lib: &[Marker]) -> Vec<u32> {
        lib.iter()
            .map(|m| {
                let lines = self.plan.lines.iter();
                lines.filter(|l| l.marker.ratio == m.ratio).map(plies).sum()
            })
            .collect()
    }
}

fn plies(l: &Line) -> u32 {
    l.spreads.iter().sum()
}

/// Fill automatic limits from option A while preserving entered limits.
pub fn proposals(plan: &Plan, limits: &Limits) -> Limits {
    let lines = &plan.lines;
    let longest = lines.iter().map(|l| l.marker.length).fold(0., f64::max);
    Limits {
        max_plies: limits
            .max_plies
            .or_else(|| lines.iter().flat_map(|l| l.spreads.iter().copied()).max()),
        max_sets: limits
            .max_sets
            .or_else(|| lines.iter().map(|l| l.marker.ratio.iter().sum()).max()),
        table_len: limits.table_len.or(Some((longest / 10.).ceil() * 10.)),
    }
}

// Option C reports plies per mix. The export has one marker per layout,
// so keep first-use order and append later steps' spreads to that marker.
fn chain(order: &Order, limits: &Limits, lib: &[Marker]) -> Option<Plan> {
    let mut lines: Vec<Line> = vec![];
    for (mix, plies) in tru_lui(order, limits) {
        let batches = spreads(plies, limits.max_plies);
        if let Some(line) = lines.iter_mut().find(|l| l.marker.ratio == mix) {
            line.spreads.extend(batches);
        } else {
            let marker = lib.iter().find(|m| m.ratio == mix)?.clone();
            lines.push(Line {
                marker,
                spreads: batches,
            });
        }
    }
    Some(Plan { lines })
}

/// Total plies of each mix. Plans with equal totals are the same choice.
fn totals(steps: impl IntoIterator<Item = (Vec<u32>, u32)>) -> HashMap<Vec<u32>, u64> {
    let mut sums = HashMap::new();
    for (mix, n) in steps {
        *sums.entry(mix).or_default() += u64::from(n);
    }
    sums
}

fn line_plies(plan: &Plan) -> impl Iterator<Item = (Vec<u32>, u32)> + '_ {
    plan.lines
        .iter()
        .map(|l| (l.marker.ratio.clone(), plies(l)))
}

/// Whether a plan cuts exactly the plies of the chain, whatever its layouts.
pub fn is_chain(order: &Order, limits: &Limits, plan: &Plan) -> bool {
    totals(tru_lui(order, limits)) == totals(line_plies(plan))
}

/// Recompute the marker end from all placed vertices, including spikes.
/// Each placement must refer to a piece in the order.
pub fn measure_length(order: &Order, marker: &mut Marker) {
    // check_marker permits EPS of reporting error. Compare the actual ends,
    // including spikes on the original outlines, before displacing a layout.
    marker.length = marker
        .placed
        .iter()
        .flat_map(|p| geom::world(&order.pieces[p.key.piece], p))
        .map(|v| v[0])
        .fold(0., f64::max);
}

/// The search keeps a single checked marker for each mix.
pub(crate) fn insert(
    order: &Order,
    limits: &Limits,
    lib: &mut Vec<Marker>,
    mut marker: Marker,
) -> Result<bool, crate::Problem> {
    measure_length(order, &mut marker);
    let slot = lib.iter_mut().find(|m| m.ratio == marker.ratio);
    if slot.as_ref().is_some_and(|old| old.length <= marker.length) {
        return Ok(false);
    }
    crate::export::check_layout(order, &marker, limits)?;
    match slot {
        Some(old) => *old = marker,
        None => lib.push(marker),
    }
    Ok(true)
}

pub fn choose(
    order: &Order,
    mode: Mode,
    limits: &Limits,
    library: &[Marker],
) -> Option<PlanOptions> {
    let mut lib = vec![];
    for m in library {
        if m.mode == mode && check_marker(order, m, limits).is_ok() {
            let _ = insert(order, limits, &mut lib, m.clone());
        }
    }
    let context = Selection {
        order,
        mode,
        limits,
        solver: SolverOptions::default(),
    };
    context.select(&lib, None, &|| false, |_| {})
}

pub(crate) struct Selection<'a> {
    pub order: &'a Order,
    pub mode: Mode,
    pub limits: &'a Limits,
    pub solver: SolverOptions,
}

impl Selection<'_> {
    pub fn select(
        &self,
        lib: &[Marker],
        previous: Option<&PlanOptions>,
        stopped: &dyn Fn() -> bool,
        mut log: impl FnMut(String),
    ) -> Option<PlanOptions> {
        let Self {
            order,
            mode,
            limits,
            solver,
        } = *self;
        if limits.max_plies == Some(0) || limits.max_sets == Some(0) {
            return None;
        }
        let start = Instant::now();
        let budget = || SolverOptions {
            seconds: (solver.seconds - start.elapsed().as_secs_f64()).max(0.),
            ..solver
        };
        let mut gate = |id: OptionId, plan: Plan| match check_export(
            order,
            mode,
            limits,
            &export(order, &plan),
        ) {
            Ok(_) => Some(PlanOption::new(plan)),
            Err(e) => {
                log(format!("Phương án {id:?}: {}", e[0]));
                None
            }
        };
        let d = &order.demand;
        let solve = |markers: &[Marker], cols: &[Column]| {
            let opts = budget();
            if markers.iter().any(|m| m.ratio.iter().sum::<u32>() > 1)
                && let Ok(cover) = master::solve_bounded(d, cols, opts, opts.seconds, stopped)
            {
                return Some(cover.plan(markers, limits));
            }
            master::trivial(d, cols, &[]).map(|c| c.plan(markers, limits))
        };
        let cols: Vec<_> = lib.iter().map(Column::from).collect();
        let candidate = solve(lib, &cols).and_then(|p| gate(OptionId::A, p));
        let reference = chain(order, limits, lib)
            .and_then(|p| gate(OptionId::C, p))
            .map(|mut p| {
                p.reference = true;
                p
            });
        let known = [
            candidate.as_ref(),
            previous.map(|p| &p.a),
            reference.as_ref(),
            previous.and_then(|p| p.b.as_ref()),
            previous.and_then(|p| p.c.as_ref()),
        ];
        let best = known
            .into_iter()
            .flatten()
            .reduce(|a, x| if x.better(a) { x } else { a })?;
        let half = (limits.max_sets.unwrap_or_else(|| default_cap(order)) / 2).max(1);
        let fits_half = |p: &PlanOption| {
            p.plan
                .lines
                .iter()
                .all(|l| l.marker.ratio.iter().sum::<u32>() <= half)
        };
        let small = if fits_half(best) {
            None
        } else {
            let markers: Vec<_> = lib
                .iter()
                .filter(|m| m.ratio.iter().sum::<u32>() <= half)
                .cloned()
                .collect();
            let small_cols: Vec<_> = markers.iter().map(Column::from).collect();
            solve(&markers, &small_cols).and_then(|p| gate(OptionId::B, p))
        };
        let mut a = small
            .as_ref()
            .filter(|x| x.better(best))
            .unwrap_or(best)
            .clone();
        let count = a.plan.lines.len();
        // Seed B with every known exact cover before spending the remaining
        // budget. Compare marker count, then spreads, then fabric.
        let rank = |p: &PlanOption| {
            (
                p.plan.lines.len(),
                p.plan.lines.iter().map(|l| l.spreads.len()).sum::<usize>(),
            )
        };
        let compare = |x: &&PlanOption, y: &&PlanOption| {
            rank(x)
                .cmp(&rank(y))
                .then_with(|| x.fabric.total_cmp(&y.fabric))
        };
        let choices = known.into_iter().flatten().chain(small.as_ref());
        // Fewer markers are worth a little fabric. Accept more only when that
        // finds nothing, so that B still offers the choice its name promises.
        let mut sparse = None;
        // Every solved cover stays available to C, also when a known one wins.
        let mut fewer = vec![];
        let close = a.fabric * 1.005 + 1e-9;
        for (cap, share) in [(close, 0.6), (a.fabric * 1.03 + 1e-9, 1.)] {
            let incumbent = choices
                .clone()
                .filter(|x| x.plan.lines.len() < count && x.fabric <= cap)
                .min_by(compare);
            let seconds = share * budget().seconds;
            let found = if count > 1
                && lib.iter().any(|m| m.ratio.iter().sum::<u32>() > 1)
                && seconds > 0.
                && !stopped()
            {
                let limit = Sparse {
                    budget: cap,
                    max_markers: incumbent.map_or(count - 1, |p| p.plan.lines.len()),
                    max_plies: limits.max_plies,
                };
                master::fewer(d, &cols, limit, seconds)
                    .and_then(|c| gate(OptionId::B, c.plan(lib, limits)))
            } else {
                None
            };
            // The wider pass can still find a cover the first one ran out of time
            // for. Little fabric always goes before fewer spreads.
            let all = || incumbent.into_iter().chain(found.as_ref());
            sparse = all()
                .filter(|x| x.fabric <= close)
                .min_by(compare)
                .or_else(|| all().min_by(compare))
                .cloned();
            fewer.extend(found);
            if sparse.is_some() {
                break;
            }
        }
        let mut b = sparse
            .as_ref()
            .or_else(|| {
                choices
                    .clone()
                    .filter(|p| fits_half(p))
                    .min_by(|x, y| x.fabric.total_cmp(&y.fabric))
            })
            .cloned();
        // Keep the best distinct checked cover from all selection stages.
        let mut replacement = |id, a: &PlanOption, b: Option<&PlanOption>| {
            let distinct = |p: &PlanOption| !p.same(a) && b.is_none_or(|x| !p.same(x));
            let other = known
                .into_iter()
                .flatten()
                .chain(small.as_ref())
                .chain(&fewer)
                .filter(|p| distinct(p))
                .reduce(|x, y| if y.better(x) { y } else { x })
                .cloned();
            if !cols.iter().any(|c| c.mix.iter().sum::<u32>() > 1) {
                return other;
            }
            master::different(
                d,
                &cols,
                a.counts(lib),
                b.map(|x| x.counts(lib)),
                other.is_some(),
                || if stopped() { 0. } else { budget().seconds },
            )
            .and_then(|c| gate(id, c.plan(lib, limits)))
            .filter(|x| distinct(x) && other.as_ref().is_none_or(|old| x.better(old)))
            .or(other)
        };
        if b.as_ref().is_none_or(|x| x.same(&a)) {
            b = replacement(OptionId::B, &a, None).or(b);
        }
        if let Some(x) = &mut b {
            if x.better(&a) {
                std::mem::swap(&mut a, x);
            }
            x.reference = false;
        }
        let mut c = reference.clone();
        if c.as_ref()
            .is_none_or(|x| x.same(&a) || b.as_ref().is_some_and(|y| x.same(y)))
            && let Some(mut x) = replacement(OptionId::C, &a, b.as_ref())
        {
            if x.better(&a) {
                std::mem::swap(&mut a, &mut x);
            }
            c = Some(x);
        }
        a.reference = false;
        a.same_as = None;
        if let Some(x) = &mut b {
            x.same_as = x.same(&a).then_some(OptionId::A);
        }
        if let Some(x) = &mut c {
            x.reference = is_chain(order, limits, &x.plan);
            x.same_as = if x.same(&a) {
                Some(OptionId::A)
            } else {
                b.as_ref().filter(|y| x.same(y)).map(|_| OptionId::B)
            };
        }
        Some(PlanOptions {
            proposed: proposals(&a.plan, limits),
            a,
            b,
            c,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn b_considers_known_c_and_earlier_b_without_solver_time() {
        let mut order = crate::parse_order(include_str!("../tests/fixtures/order1.json"))
            .unwrap()
            .0;
        order.demand = vec![1, 1];
        let limits = Limits::default();
        let selection = Selection {
            order: &order,
            mode: Mode::Set,
            limits: &limits,
            solver: SolverOptions {
                seconds: 0.,
                node_limit: 0,
            },
        };
        let layout = |ratio: [u32; 2], length: f64| {
            let mut m = crate::fallback::shelves(&order, Mode::Set, &ratio);
            for p in &mut m.placed {
                p.tx += length - m.length;
            }
            m.length = length;
            m
        };
        let lib = [
            layout([1, 0], 100.),
            layout([0, 1], 100.),
            layout([1, 1], 201.),
        ];
        let p = selection.select(&lib, None, &|| false, |_| {}).unwrap();
        assert_eq!(p.a.fabric, 200.);
        assert_eq!(p.b.as_ref().unwrap().fabric, 201.);
        assert_eq!(p.b.as_ref().unwrap().plan.lines.len(), 1);
        // An equally sparse earlier B loses to a cheaper new C.
        let mut improved = lib.clone();
        improved[2] = layout([1, 1], 200.5);
        let next = selection
            .select(&improved, Some(&p), &|| false, |_| {})
            .unwrap();
        assert_eq!(next.b.unwrap().fabric, 200.5);
        // Outside the sparse cap, the distinct known cover replaces a duplicate.
        improved[0] = layout([1, 0], 99.);
        let next = selection
            .select(&improved, Some(&p), &|| false, |_| {})
            .unwrap();
        assert_eq!(next.b.unwrap().fabric, 200.5);
        let mut old = p;
        old.c = None;
        let next = selection
            .select(&lib[..2], Some(&old), &|| false, |_| {})
            .unwrap();
        assert_eq!(next.b.unwrap().fabric, 201.);
    }

    #[test]
    fn internal_ties_prefer_fewer_markers_then_shorter_fabric() {
        use crate::geom::EPS;
        assert!(master::better(100. + EPS, 1, 100., 2));
        assert!(!master::better(100. + EPS * 1.1, 1, 100., 2));
        assert!(master::better(100. - EPS * 0.5, 2, 100., 2));
    }
}
