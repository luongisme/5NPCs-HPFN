use crate::{Limits, Line, Marker, Plan, geom::EPS, spreads};
use good_lp::{
    Expression, Solution, SolverModel, Variable, WithTimeLimit, microlp,
    solvers::{DualValues, SolutionStatus, SolutionWithDual},
    variable, variables,
};
use std::time::Instant;

#[derive(Clone, Debug)]
pub struct Column {
    pub mix: Vec<u32>,
    pub length: f64,
}
impl From<&Marker> for Column {
    fn from(m: &Marker) -> Self {
        Self {
            mix: m.ratio.clone(),
            length: m.length,
        }
    }
}

#[derive(Clone, Copy, Debug)]
pub struct SolverOptions {
    pub seconds: f64,
    pub node_limit: usize,
}
impl Default for SolverOptions {
    fn default() -> Self {
        Self {
            seconds: 2.,
            node_limit: 20_000,
        }
    }
}

#[derive(Debug, PartialEq)]
pub struct NoCover;

#[derive(Debug)]
pub struct Relaxation {
    pub value: f64,
    pub duals: Vec<f64>,
    pub plies: Vec<f64>,
}

#[derive(Debug)]
pub struct Cover {
    pub plies: Vec<u32>,
    pub fabric: f64,
    pub used_fallback: bool,
}
impl Cover {
    pub fn plan(&self, library: &[Marker], limits: &Limits) -> Plan {
        assert_eq!(self.plies.len(), library.len());
        Plan {
            lines: self
                .plies
                .iter()
                .zip(library)
                .filter(|&(&n, _)| n > 0)
                .map(|(&n, m)| Line {
                    marker: m.clone(),
                    spreads: spreads(n, limits.max_plies),
                })
                .collect(),
        }
    }
    fn count(&self) -> usize {
        self.plies.iter().filter(|&&n| n > 0).count()
    }
    fn beats(&self, other: &Self) -> bool {
        better(self.fabric, self.count(), other.fabric, other.count())
    }
}

// Internal solver ties allow EPS. Published choices rank fabric strictly.
// Compare against the endpoint directly to include exactly old + EPS.
pub(crate) fn better(fabric: f64, count: usize, old: f64, old_count: usize) -> bool {
    match count.cmp(&old_count) {
        std::cmp::Ordering::Less => fabric <= old + EPS,
        std::cmp::Ordering::Equal => fabric < old,
        std::cmp::Ordering::Greater => fabric < old - EPS,
    }
}

fn valid(d: &[u32], cols: &[Column]) -> bool {
    cols.iter().all(|c| {
        c.length.is_finite()
            && c.length > 0.
            && c.mix.len() == d.len()
            && c.mix.iter().any(|&x| x > 0)
    })
}
fn dot(y: &[Variable], cols: &[Column], f: impl Fn(&Column) -> f64) -> Expression {
    y.iter().zip(cols).map(|(&x, c)| x * f(c)).sum()
}
pub fn solve_lp(d: &[u32], cols: &[Column]) -> Result<Relaxation, NoCover> {
    relaxation(d, cols, SolverOptions::default().seconds)
}
pub(crate) fn relaxation(d: &[u32], cols: &[Column], seconds: f64) -> Result<Relaxation, NoCover> {
    if !valid(d, cols) {
        return Err(NoCover);
    }
    let mut vars = variables!();
    let y = vars.add_vector(variable().min(0), cols.len());
    let cost = dot(&y, cols, |c| c.length);
    let mut model = vars
        .minimise(cost.clone())
        .using(microlp)
        .with_time_limit(seconds);
    let rows: Vec<_> = d
        .iter()
        .enumerate()
        .map(|(i, &n)| model.add_constraint(dot(&y, cols, |c| f64::from(c.mix[i])).eq(n)))
        .collect();
    let mut sol = model.solve().map_err(|_| NoCover)?;
    if !matches!(sol.status(), SolutionStatus::Optimal) {
        return Err(NoCover);
    }
    let dual = sol.compute_dual();
    let duals: Vec<_> = rows.into_iter().map(|row| dual.dual(row)).collect();
    if !duals.iter().all(|v| v.is_finite()) {
        return Err(NoCover);
    }
    Ok(Relaxation {
        value: sol.eval(&cost),
        duals,
        plies: y.iter().map(|&x| sol.value(x)).collect(),
    })
}

fn capacity(d: &[u32], c: &Column) -> u32 {
    d.iter()
        .zip(&c.mix)
        .filter_map(|(&n, &k)| n.checked_div(k))
        .min()
        .unwrap_or(0)
}

fn residual(d: &[u32], cols: &[Column], plies: &[u32]) -> Option<Vec<u32>> {
    let mut left = d.to_vec();
    for (c, &n) in cols.iter().zip(plies) {
        for (r, &k) in left.iter_mut().zip(&c.mix) {
            *r = r.checked_sub(k.checked_mul(n)?)?;
        }
    }
    Some(left)
}

fn exact(d: &[u32], cols: &[Column], plies: Vec<u32>) -> Option<Cover> {
    if residual(d, cols, &plies)?.iter().any(|&n| n != 0) {
        return None;
    }
    let fabric = cols
        .iter()
        .zip(&plies)
        .map(|(c, &n)| c.length * f64::from(n))
        .sum();
    Some(Cover {
        fabric,
        plies,
        used_fallback: false,
    })
}

/// Secondary model: minimise marker count within a fabric cap, then spreads.
pub(crate) struct Sparse {
    pub budget: f64,
    pub max_markers: usize,
    pub max_plies: Option<u32>,
}

fn integer(
    d: &[u32],
    cols: &[Column],
    sparse: Option<&Sparse>,
    omit: Option<usize>,
    exclude: &[Vec<u32>],
    seconds: f64,
) -> Option<(Cover, bool)> {
    let mut vars = variables!();
    let y: Vec<_> = cols
        .iter()
        .map(|c| vars.add(variable().integer().min(0).max(capacity(d, c))))
        .collect();
    let cost = dot(&y, cols, |c| c.length);
    let mut constraints = vec![];
    if let Some(i) = omit {
        constraints.push(Expression::from(y[i]).eq(0));
    }
    // With exact demand and nonempty mixes, a different cover must reduce
    // at least one positive ply count in each excluded cover. A binary
    // witness activates that bound, using the column's actual capacity.
    for old in exclude {
        let mut reduced = Expression::default();
        for (i, &n) in old.iter().enumerate().filter(|&(_, &n)| n > 0) {
            let max = capacity(d, &cols[i]);
            let witness = vars.add(variable().binary());
            constraints.push((y[i] + witness * f64::from(max - (n - 1))).leq(max));
            reduced += witness;
        }
        constraints.push(reduced.geq(1));
    }
    let objective = if let Some(s) = sparse {
        let used = vars.add_vector(variable().binary(), cols.len());
        let count: Expression = used.iter().copied().sum();
        constraints.push(count.clone().leq(s.max_markers as f64));
        constraints.push(cost.clone().leq(s.budget));
        let mut spread_count = Expression::default();
        for ((&x, &b), c) in y.iter().zip(&used).zip(cols) {
            constraints.push((x - b * f64::from(capacity(d, c))).leq(0));
            if let Some(limit) = s.max_plies {
                let z = vars.add(variable().integer().min(0));
                constraints.push((x - z * f64::from(limit)).leq(0));
                spread_count += z;
            }
        }
        let weight = if s.max_plies.is_some() {
            1. + d.iter().copied().map(f64::from).sum::<f64>()
        } else {
            1.
        };
        count * weight + spread_count
    } else {
        cost
    };
    let mut model = vars
        .minimise(objective)
        .using(microlp)
        .with_time_limit(seconds);
    for constraint in constraints {
        model.add_constraint(constraint);
    }
    for (i, &n) in d.iter().enumerate() {
        model.add_constraint(dot(&y, cols, |c| f64::from(c.mix[i])).eq(n));
    }
    let sol = model.solve().ok()?;
    let plies = y.iter().map(|&x| sol.value(x).round() as u32).collect();
    let cover = exact(d, cols, plies)?;
    if omit.is_some_and(|i| cover.plies[i] != 0) || exclude.contains(&cover.plies) {
        return None;
    }
    if sparse.is_some_and(|s| cover.fabric > s.budget || cover.count() > s.max_markers) {
        return None;
    }
    Some((cover, matches!(sol.status(), SolutionStatus::Optimal)))
}

pub(crate) fn fewer(d: &[u32], cols: &[Column], s: Sparse, seconds: f64) -> Option<Cover> {
    integer(d, cols, Some(&s), None, &[], seconds).map(|x| x.0)
}

/// Omit A's least-used fabric first. When the same markers are indispensable
/// and no known plan works, allow their counts to change instead.
pub(crate) fn different(
    d: &[u32],
    cols: &[Column],
    a: Vec<u32>,
    b: Option<Vec<u32>>,
    have_alternative: bool,
    remaining: impl Fn() -> f64,
) -> Option<Cover> {
    let mut excluded: Vec<_> = b.into_iter().collect();
    let mut indices: Vec<_> = (0..a.len()).filter(|&i| a[i] > 0).collect();
    let fabric = |i: usize| cols[i].length * f64::from(a[i]);
    indices.sort_by(|&x, &y| fabric(x).total_cmp(&fabric(y)));
    for i in indices {
        let seconds = remaining();
        if seconds <= 0. {
            break;
        }
        if let Some((cover, _)) = integer(d, cols, None, Some(i), &excluded, seconds) {
            return Some(cover);
        }
    }
    if have_alternative {
        return None;
    }
    excluded.push(a);
    let seconds = remaining();
    if seconds > 0.
        && let Some((cover, _)) = integer(d, cols, None, None, &excluded, seconds)
    {
        return Some(cover);
    }
    trivial(d, cols, &excluded)
}

// Even without solver time, try a repeated mix plus singletons for the
// remainder. The endpoints and their neighbours cover up to two exclusions.
pub(crate) fn trivial(d: &[u32], cols: &[Column], exclude: &[Vec<u32>]) -> Option<Cover> {
    let mut singles = vec![None; d.len()];
    for (i, c) in cols.iter().enumerate() {
        if c.mix.iter().sum::<u32>() == 1 {
            singles[c.mix.iter().position(|&n| n == 1)?] = Some(i);
        }
    }
    // Keep trials sparse. Materialising one dense vector per trial makes
    // the no-time fallback quadratic in the number of library entries.
    let mut best = None;
    let mut cost = f64::INFINITY;
    let mut used = Vec::with_capacity(d.len() + 1);
    let mut try_mix = |i: usize, n: u32| {
        used.clear();
        if n > 0 {
            used.push((i, n));
        }
        for (size, &demand) in d.iter().enumerate() {
            let left = if n == 0 {
                demand
            } else {
                demand - cols[i].mix[size] * n
            };
            if left > 0 {
                let Some(j) = singles[size] else { return };
                used.push((j, left));
            }
        }
        // Both sides cover the exact demand, so agreement on every used
        // mix leaves no room for an additional nonzero column.
        let fabric = used
            .iter()
            .map(|&(j, k)| cols[j].length * f64::from(k))
            .sum::<f64>();
        if fabric < cost
            && !exclude
                .iter()
                .any(|old| used.iter().all(|&(j, k)| old[j] == k))
        {
            cost = fabric;
            best = Some(used.clone());
        }
    };
    try_mix(0, 0);
    for (i, c) in cols
        .iter()
        .enumerate()
        .filter(|(_, c)| c.mix.iter().sum::<u32>() > 1)
    {
        let max = capacity(d, c);
        for n in [1, 2, max.saturating_sub(1), max] {
            if n > 0 && n <= max {
                try_mix(i, n);
            }
        }
    }
    let mut plies = vec![0; cols.len()];
    for (i, n) in best? {
        plies[i] = n;
    }
    exact(d, cols, plies)
}

// Branch on whole multiplicities, not individual plies. Depth is bounded by
// the library size even for very large orders. Each frame tries high to low.
fn dfs(
    d: &[u32],
    cols: &[Column],
    base: Vec<u32>,
    nodes: usize,
    stopped: &dyn Fn() -> bool,
) -> Option<Cover> {
    if stopped() {
        return None;
    }
    let mut left = residual(d, cols, &base)?;
    if left.iter().all(|&n| n == 0) {
        return exact(d, cols, base);
    }
    let mut rank: Vec<_> = (0..cols.len())
        .filter(|&i| capacity(&left, &cols[i]) > 0)
        .collect();
    rank.sort_by_key(|&i| {
        std::cmp::Reverse(cols[i].mix.iter().map(|&n| u64::from(n)).sum::<u64>())
    });
    let mut plies = base.clone();
    let mut stack = vec![Some(capacity(&left, &cols[*rank.first()?]))];
    let mut best = None;
    for _ in 0..nodes {
        if stopped() {
            break;
        }
        let Some(depth) = stack.len().checked_sub(1) else {
            break;
        };
        let i = rank[depth];
        let c = &cols[i];
        for (r, &k) in left.iter_mut().zip(&c.mix) {
            *r += k * (plies[i] - base[i]);
        }
        plies[i] = base[i];
        let Some(n) = stack[depth] else {
            stack.pop();
            continue;
        };
        stack[depth] = n.checked_sub(1);
        plies[i] += n;
        for (r, &k) in left.iter_mut().zip(&c.mix) {
            *r -= k * n;
        }
        if left.iter().all(|&n| n == 0) {
            let candidate = exact(d, cols, plies.clone())?;
            if best.as_ref().is_none_or(|old| candidate.beats(old)) {
                best = Some(candidate);
            }
        } else if let Some(&next) = rank.get(depth + 1) {
            stack.push(Some(capacity(&left, &cols[next])));
        }
    }
    best
}

pub fn solve_int(d: &[u32], cols: &[Column]) -> Result<Cover, NoCover> {
    solve_int_with(d, cols, SolverOptions::default())
}

pub fn solve_int_with(d: &[u32], cols: &[Column], opts: SolverOptions) -> Result<Cover, NoCover> {
    // A zero integer budget still exercises LP rounding in the fallback.
    let lp_seconds = if opts.seconds == 0. {
        SolverOptions::default().seconds
    } else {
        opts.seconds
    };
    solve_bounded(d, cols, opts, lp_seconds, &|| false)
}

// A search may have less time than the standalone solver. Reserve the LP
// before the integer solve so a timeout cannot start a fresh long solve.
pub(crate) fn solve_bounded(
    d: &[u32],
    cols: &[Column],
    opts: SolverOptions,
    lp_seconds: f64,
    cancelled: &dyn Fn() -> bool,
) -> Result<Cover, NoCover> {
    if !valid(d, cols) {
        return Err(NoCover);
    }
    if d.iter().all(|&n| n == 0) {
        return exact(d, cols, vec![0; cols.len()]).ok_or(NoCover);
    }
    let start = Instant::now();
    let elapsed = || start.elapsed().as_secs_f64();
    // A standalone zero integer budget retains the LP + DFS fallback.
    // Search passes its remaining budget for both, including zero.
    let stopped = || cancelled() || elapsed() >= opts.seconds.max(lp_seconds);
    if stopped() {
        return Err(NoCover);
    }
    // Leave time for exact residual repair when the integer solve times out.
    let reserve = (opts.seconds * 0.1).min(0.005);
    let lp = relaxation(d, cols, (lp_seconds - reserve).max(0.)).ok();
    let remaining = opts.seconds - elapsed() - reserve;
    let result = if remaining > 0. && !stopped() {
        integer(d, cols, None, None, &[], remaining)
    } else {
        None
    };
    let optimal = matches!(result, Some((_, true)));
    let mut best = result.map(|(c, _)| c);
    if !optimal {
        let fallback = lp
            .and_then(|lp| {
                let base = lp.plies.iter().map(|x| x.floor() as u32).collect();
                dfs(d, cols, base, opts.node_limit, &stopped)
            })
            .or_else(|| dfs(d, cols, vec![0; cols.len()], opts.node_limit, &stopped));
        if let Some(c) = fallback
            && best.as_ref().is_none_or(|old| c.beats(old))
        {
            best = Some(c)
        }
    }
    let mut best = best.ok_or(NoCover)?;
    let remaining = opts.seconds - start.elapsed().as_secs_f64();
    if best.count() > 1 && remaining > 0. && !stopped() {
        let s = Sparse {
            budget: best.fabric + EPS,
            max_markers: best.count() - 1,
            max_plies: None,
        };
        if let Some(c) = fewer(d, cols, s, remaining)
            && c.beats(&best)
        {
            best = c;
        }
    }
    best.used_fallback = !optimal;
    Ok(best)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dfs_cancellation_keeps_the_last_exact_cover() {
        let cols = [
            Column {
                mix: vec![1],
                length: 10.,
            },
            Column {
                mix: vec![1],
                length: 1.,
            },
        ];
        let polls = std::cell::Cell::new(0);
        let answer = dfs(&[5], &cols, vec![0, 0], usize::MAX, &|| {
            polls.set(polls.get() + 1);
            polls.get() > 2
        })
        .unwrap();
        assert_eq!(answer.plies, [5, 0]);
        assert_eq!(polls.get(), 3);
    }
}
