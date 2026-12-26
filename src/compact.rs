//! Local translation LP for a finished nest. The linearized constraints
//! propose moves. Only the exact geometry and export gates certify them.
use crate::{
    geom::{Bounds, Point, dot, edges, signed_area, sub},
    nest::{round, vertices},
};
use good_lp::{SolverModel, variable, variables};
use hpfn_planner::{Limits, Marker, Order, check_marker, export::check_layout, measure_length};
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

const GAP: f64 = 0.002;

/// Standalone jobs share one clock across all attempts and the final LP.
#[derive(Clone, Copy)]
pub struct NestBudget {
    pub nest_seconds: f64,
    reserve: f64,
    end: Instant,
}

impl NestBudget {
    pub fn new(start: Instant, seconds: f64) -> Option<Self> {
        let reserve = seconds * 0.1;
        Some(Self {
            nest_seconds: seconds - reserve,
            reserve,
            end: start.checked_add(Duration::try_from_secs_f64(seconds).ok()?)?,
        })
    }

    pub fn deadline(self) -> Instant {
        self.end.min(
            Instant::now()
                .checked_add(Duration::from_secs_f64(self.reserve))
                .unwrap_or(self.end),
        )
    }
}

struct Outline {
    points: Vec<Point>,
    bounds: Bounds,
    winding: f64,
}

impl Outline {
    fn new(mut points: Vec<Point>) -> Self {
        points.dedup();
        if points.first() == points.last() {
            points.pop();
        }
        Self {
            bounds: Bounds::of(points.iter().copied()),
            winding: signed_area(&points).signum(),
            points,
        }
    }

    // Project each nearby vertex onto this ring. A corner belongs to its
    // incoming edge only when the outgoing edge projects to its start.
    fn contacts(
        &self,
        other: &Self,
        reach: f64,
        budget: &Budget,
        mut row: impl FnMut(Point, f64),
    ) -> Option<()> {
        for (i, (a, b)) in edges(&self.points).enumerate() {
            budget.remaining()?;
            let e = sub(b, a);
            let len2 = dot(e, e);
            let next = sub(self.points[(i + 2) % self.points.len()], b);
            let lo = [a[0].min(b[0]) - reach, a[1].min(b[1]) - reach];
            let hi = [a[0].max(b[0]) + reach, a[1].max(b[1]) + reach];
            for &v in &other.points {
                if v[0] < lo[0] || v[0] > hi[0] || v[1] < lo[1] || v[1] > hi[1] {
                    continue;
                }
                let proj = dot(sub(v, a), e);
                if proj <= 0. {
                    continue;
                }
                let delta = if proj >= len2 {
                    if dot(sub(v, b), next) > 0. {
                        continue;
                    }
                    sub(v, b)
                } else {
                    sub(sub(v, a), e.map(|x| x * (proj / len2)))
                };
                let d = dot(delta, delta).sqrt();
                if d < reach {
                    let n = if d < 1e-4 {
                        [e[1], -e[0]].map(|x| x * self.winding / len2.sqrt())
                    } else {
                        delta.map(|x| x / d)
                    };
                    row(n, (GAP - d).min(0.));
                }
            }
        }
        Some(())
    }
}

struct Budget<'a> {
    deadline: Instant,
    stop: &'a AtomicBool,
}

impl Budget<'_> {
    fn remaining(&self) -> Option<Duration> {
        if self.stop.load(Ordering::Acquire) {
            return None;
        }
        self.deadline.checked_duration_since(Instant::now())
    }
}

fn step(order: &Order, marker: &Marker, r: f64, budget: &Budget) -> Option<Marker> {
    let mut vars = variables!();
    let mut shapes = Vec::with_capacity(marker.placed.len());
    let mut shifts = Vec::with_capacity(marker.placed.len());
    for &p in &marker.placed {
        budget.remaining()?;
        let shape = Outline::new(vertices(order, p).collect());
        let b = shape.bounds;
        // Preserve zero as a feasible shift even at an edge using the
        // checker's sub-micron allowance. A lock fixes both variables.
        let bound = if p.locked { 0. } else { r };
        let dx = vars.add(variable().clamp((-b.lo[0]).clamp(-bound, 0.), bound));
        let dy = vars.add(variable().clamp(
            (-b.lo[1]).clamp(-bound, 0.),
            (order.width - b.hi[1]).clamp(0., bound),
        ));
        shifts.push([dx, dy]);
        shapes.push(shape);
    }
    let length = vars.add(variable().min((marker.length - r).max(0.)));
    let mut model = vars.minimise(length).using(good_lp::microlp);
    let reach = 3. * r;
    for (i, a) in shapes.iter().enumerate() {
        let [x, y] = shifts[i];
        model.add_constraint((length - x).geq(a.bounds.hi[0]));
        for (j, b) in shapes.iter().enumerate().skip(i + 1) {
            if a.bounds.distance2(b.bounds) >= reach * reach {
                continue;
            }
            budget.remaining()?;
            let [u, v] = shifts[j];
            let mut row = |[nx, ny]: Point, rhs| {
                model.add_constraint(((x - u) * nx + (y - v) * ny).geq(rhs));
            };
            b.contacts(a, reach, budget, &mut row)?;
            a.contacts(b, reach, budget, |[nx, ny], rhs| row([-nx, -ny], rhs))?;
        }
    }

    // good_lp's solve() discards interrupted solves. Resume the same
    // microlp model in short slices so Stop needs no second thread.
    let slice = || Some(budget.remaining()?.min(Duration::from_millis(40)));
    let mut options = microlp::SolveOptions::default();
    options.time_limit = Some(slice()?);
    let mut result = model.as_inner().solve_with(options);
    let solution = loop {
        budget.remaining()?;
        let outcome = match result {
            Ok(outcome) => outcome,
            Err(error) => {
                if matches!(error, microlp::Error::Infeasible) {
                    eprintln!("compact LP at r={r}: {error}");
                }
                return None;
            }
        };
        if outcome.is_optimal() {
            break outcome.into_solution().ok()?;
        }
        let mut opts = outcome.last_resume_options();
        opts.time_limit = Some(slice()?);
        result = outcome.resume_with(opts);
    };
    let mut candidate = marker.clone();
    // Both solvers number variables in insertion order (dx, dy pairs, then L).
    let mut values = solution.iter().map(|(_, value)| value);
    for p in &mut candidate.placed {
        let (dx, dy) = (values.next()?, values.next()?);
        if !p.locked {
            p.tx += dx;
            p.ty += dy;
        }
    }
    measure_length(order, &mut candidate);
    Some(candidate)
}

/// Minimize the right edge without changing directions or lock poses.
/// Keep exact iterates separate from the rounded, exportable result.
pub fn compact(
    order: &Order,
    marker: &Marker,
    limits: &Limits,
    deadline: Instant,
    stop: &AtomicBool,
) -> Option<Marker> {
    let budget = Budget { deadline, stop };
    budget.remaining()?;
    let mut current = marker.clone();
    measure_length(order, &mut current);
    let mut best_length = current.length.min(marker.length);
    let mut best = None;
    let mut r = 2.;
    for _ in 0..60 {
        if r <= 0.02 || budget.remaining().is_none() {
            break;
        }
        let Some(next) = step(order, &current, r, &budget) else {
            r *= 0.5;
            continue;
        };
        if budget.remaining().is_none() {
            break;
        }
        // Recheck every pair that can intersect, including new contacts
        // not represented in the previous linearization.
        let gain = current.length - next.length;
        let valid = check_marker(order, &next, limits).is_ok();
        if !valid || gain < 0.001 {
            r *= 0.5;
        }
        if !valid || gain <= 0. {
            continue;
        }
        // Save a checked checkpoint before risking a timeout or a move
        // whose rounded form overlaps. Continue from the unrounded poses.
        current = next;
        if budget.remaining().is_none() {
            break;
        }
        let mut m = current.clone();
        for p in &mut m.placed {
            if !p.locked {
                p.tx = round(p.tx);
                p.ty = round(p.ty);
            }
        }
        measure_length(order, &mut m);
        if m.length < best_length
            && check_marker(order, &m, limits).is_ok()
            && budget.remaining().is_some()
            && check_layout(order, &m, limits).is_ok()
        {
            best_length = m.length;
            best = Some(m);
        }
    }
    if stop.load(Ordering::Acquire) {
        None
    } else {
        best
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn corner_count_and_outward_normal() {
        // Only the first vertex of the triangle is within reach. At a
        // diagonal it projects to both edges of the corner, but gets one row.
        let stop = AtomicBool::new(false);
        let budget = Budget {
            deadline: Instant::now() + Duration::from_secs(60),
            stop: &stop,
        };
        let mut square = vec![[0., 0.], [10., 0.], [10., 10.], [0., 10.], [0., 0.]];
        for _ in 0..2 {
            let ring = Outline::new(square.clone());
            let rows = |v| {
                let triangle = Outline::new(vec![v, [20., 16.], [20., 20.]]);
                let mut rows = vec![];
                ring.contacts(&triangle, 2., &budget, |n, rhs| rows.push((n, rhs)))
                    .unwrap();
                rows
            };
            let corner = rows([11., 11.]);
            assert_eq!(corner.len(), 1);
            assert_eq!(corner[0].0, [1. / 2_f64.sqrt(); 2]);
            assert_eq!(corner[0].1, GAP - 2_f64.sqrt());
            // On the face, the adjacent endpoint is outside its cone.
            assert_eq!(rows([10., 9.]), [([1., 0.], 0.)]);
            assert_eq!(rows([10.001, 9.]), [([1., 0.], 0.)]);
            square.reverse();
        }
    }
}
