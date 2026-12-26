//! Experimental open-strip search for a single marker.
use crate::{
    Instance, PieceType,
    geom::Bounds,
    nest::{Group, SparrowNester, Stop, groups, round, vertices},
    period::{self, Clock, Pose},
    types,
};
use hpfn_planner::{
    BORDER_EPS, Limits, Marker, Mode, NestError, NestRequest, Nester, Order, Placed, Rot,
    check_marker, measure_length,
};
use std::{
    f64::consts::PI,
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

pub struct PackNester {
    pub threads: usize,
    pub big_first: f64,
}

fn sign(rot: Rot) -> f64 {
    match rot {
        Rot::R0 => 1.,
        Rot::R180 => -1.,
    }
}

fn opposite(rot: Rot) -> Rot {
    match rot {
        Rot::R0 => Rot::R180,
        Rot::R180 => Rot::R0,
    }
}

/// Move a pose to the nearest grid lines that keep the piece on the sheet.
/// Plain rounding does so only when outlines and width lie on the grid.
fn snap(order: &Order, mut p: Placed) -> Placed {
    let line = |v: f64, least: f64, most: f64| {
        let v = round(v);
        if v < least - BORDER_EPS {
            ((least - BORDER_EPS) * 1000.).ceil() / 1000.
        } else if v > most + BORDER_EPS {
            ((most + BORDER_EPS) * 1000.).floor() / 1000.
        } else {
            v
        }
    };
    let b = Bounds::of(vertices(order, p));
    p.tx = line(p.tx, p.tx - b.lo[0], f64::INFINITY);
    p.ty = line(p.ty, p.ty - b.lo[1], p.ty + order.width - b.hi[1]);
    p
}

// Starting pairs can match in a different copy order and within the
// planner tolerance. Use the same image on both exit paths: exact on the grid,
// else at most one grid line off.
fn complete_pairs(order: &Order, placed: &mut Vec<Placed>, groups: &[Group], length: f64) {
    for p in placed.iter_mut() {
        *p = snap(order, *p);
    }
    let odd = Bounds::of(placed.iter().flat_map(|&p| vertices(order, p)));
    let mut length = round(length);
    // One end of the strip is an odd piece or the image of one. When the length
    // fell half way between two lines, it can have rounded away from that piece.
    if odd.lo[0] > BORDER_EPS && (length - odd.hi[0]).abs() < 0.0015 {
        length = round(odd.hi[0]);
    }
    for (i, g) in groups.iter().enumerate() {
        let odd = placed[i];
        placed.push(snap(
            order,
            Placed {
                key: g.keys[1],
                rot: opposite(odd.rot),
                tx: length - odd.tx,
                ty: round(order.width) - odd.ty,
                locked: false,
            },
        ));
    }
}

impl Nester for PackNester {
    fn compact(
        &self,
        order: &Order,
        marker: &Marker,
        limits: &Limits,
        deadline: Instant,
        stop: &AtomicBool,
    ) -> Option<Marker> {
        SparrowNester::default().compact(order, marker, limits, deadline, stop)
    }

    fn nest(
        &self,
        order: &Order,
        req: &NestRequest,
        flag: &AtomicBool,
    ) -> Result<Marker, NestError> {
        if req.start.iter().flatten().any(|p| p.locked) {
            return SparrowNester::default().nest(order, req, flag);
        }
        if flag.load(Ordering::Acquire) {
            return Err(NestError::Cancelled);
        }
        let begin = Instant::now();
        let end = Duration::try_from_secs_f64(req.seconds)
            .ok()
            .and_then(|d| begin.checked_add(d))
            .ok_or_else(|| NestError::Internal("invalid time budget".into()))?;
        if req.max_len.is_some_and(|v| !v.is_finite()) {
            return Err(NestError::Internal("invalid length limit".into()));
        }
        let stop = Stop {
            flag,
            deadline: None,
            on_poll: &|| {},
        };
        let (groups, symmetric) = groups(order, req, &stop)?;
        let marker = |placed| {
            let mut m = Marker {
                ratio: req.ratio.clone(),
                mode: req.mode,
                length: 0.,
                placed,
            };
            measure_length(order, &mut m);
            m
        };
        // The only way into `best`, for given and for found layouts: valid on the
        // exact poses returned, and still paired when pairs were asked for.
        let settle = |m: Marker| -> Result<Marker, NestError> {
            check_marker(order, &m, &Limits::default())
                .map_err(|errors| NestError::Internal(errors[0].to_string()))?;
            let again = NestRequest {
                start: Some(m.placed.clone()),
                ..req.clone()
            };
            if symmetric && !again.use_symmetry(order) {
                return Err(NestError::Internal("lost half-turn pairs".into()));
            }
            Ok(m)
        };
        // A touching start can be valid even though the search needs clearance.
        let mut best = req
            .start
            .clone()
            .and_then(|placed| settle(marker(placed)).ok());
        if let (true, Some(given)) = (symmetric, &best) {
            // The given length is an upper bound. If the nearest grid line would
            // lengthen it, take the lower one and recenter both halves.
            let mut length = round(given.length);
            if length > given.length {
                length -= 0.001;
            }
            let mut odd = groups
                .iter()
                .map(|g| {
                    let mut p = g.start.unwrap();
                    p.tx += 0.5 * (length - given.length);
                    p
                })
                .collect();
            complete_pairs(order, &mut odd, &groups, length);
            if let Ok(exact) = settle(marker(odd))
                && exact.length <= given.length
            {
                best = Some(exact);
            }
        }
        let types = groups
            .iter()
            .map(|g| {
                let item = &order.pieces[g.keys[0].piece];
                PieceType {
                    id: item.id.clone(),
                    qty: if symmetric { 1 } else { g.keys.len() as u32 },
                    verts: item.vertices.clone(),
                    radius: None,
                    rot: types::Rot::List(match g.rotation {
                        None => vec![0., 180.],
                        Some(Rot::R0) => vec![0.],
                        Some(Rot::R180) => vec![180.],
                    }),
                }
            })
            .collect();
        // The length limit applies to the result. Search can grow past it.
        let inst = Instance::new(req.max_len.unwrap_or(0.), order.width, 0.002, types);
        let clock = Clock { end, cancel: flag };
        if !clock.out() {
            // With its centroid at zero, the upright translation is -centroid.
            let offsets: Vec<_> = period::prepare(&inst)
                .iter()
                .enumerate()
                .map(|(t, shape)| {
                    let p = shape.placement(t, 1, &Pose::new(0., 0., 0.));
                    [p.tx, p.ty]
                })
                .collect();
            let start = req.start.as_ref().map(|start| {
                let center = if symmetric {
                    Bounds::of(start.iter().flat_map(|&p| vertices(order, p))).hi[0] * 0.5
                } else {
                    0.
                };
                groups
                    .iter()
                    .zip(&offsets)
                    .map(|(g, &[x, y])| {
                        let mut p = g.start.unwrap();
                        if let Some(rot) = g.rotation
                            && rot != p.rot
                        {
                            let b = Bounds::of(vertices(order, p));
                            p.tx = b.lo[0] + b.hi[0] - p.tx;
                            p.ty = b.lo[1] + b.hi[1] - p.ty;
                            p.rot = rot;
                        }
                        let s = sign(p.rot);
                        Pose::new(
                            p.tx - s * x - center,
                            p.ty - s * y,
                            if p.rot == Rot::R0 { 0. } else { PI },
                        )
                    })
                    .collect::<Vec<_>>()
            });
            let result = period::strip(
                &inst,
                start.as_deref(),
                req.seed,
                self.threads,
                self.big_first,
                symmetric,
                clock,
            );
            if let Some((_, poses)) = result {
                let keys = groups.iter().flat_map(|g| {
                    let count = if symmetric { 1 } else { g.keys.len() };
                    &g.keys[..count]
                });
                let mut placed: Vec<_> = poses
                    .into_iter()
                    .zip(keys)
                    .map(|((t, p), &key)| {
                        let rot = if p.a == 0. { Rot::R0 } else { Rot::R180 };
                        let [x, y] = offsets[t];
                        Placed {
                            key,
                            rot,
                            tx: p.x + sign(rot) * x,
                            ty: p.y + sign(rot) * y,
                            locked: false,
                        }
                    })
                    .collect();
                let bounds = Bounds::of(placed.iter().flat_map(|&p| vertices(order, p)));
                if symmetric {
                    // Tighten both edges equally. Rounding the two poses independently
                    // can move their common centre by half a thousandth of a mm.
                    let half = bounds.hi[0].max(-bounds.lo[0]);
                    for (odd, g) in placed.iter_mut().zip(&groups) {
                        let turned = g.start.map_or(req.seed % 2 == 1, |p| p.rot == Rot::R180);
                        if req.mode == Mode::Set && (odd.rot == Rot::R180) != turned {
                            odd.rot = opposite(odd.rot);
                            odd.tx = -odd.tx;
                            odd.ty = order.width - odd.ty;
                        }
                        odd.tx += half;
                    }
                    complete_pairs(order, &mut placed, &groups, 2. * half);
                } else {
                    for p in &mut placed {
                        p.tx -= bounds.lo[0];
                        *p = snap(order, *p);
                    }
                }
                let m = marker(placed);
                if best.as_ref().is_none_or(|old| m.length < old.length) {
                    match settle(m) {
                        Ok(m) => best = Some(m),
                        Err(e) if best.is_none() => return Err(e),
                        Err(_) => {}
                    }
                }
            }
        }
        // The planner stops every job when its time ends: like Sparrow, hand over
        // the best layout found by then.
        let best = best.ok_or_else(|| {
            if flag.load(Ordering::Acquire) {
                NestError::Cancelled
            } else {
                NestError::Internal("no feasible layout".into())
            }
        })?;
        if req
            .max_len
            .is_some_and(|max| best.length > max + BORDER_EPS)
        {
            return Err(NestError::TooLong {
                best: Some(best.length),
            });
        }
        Ok(best)
    }
}

/// Both searches behind one door. They fail on different orders, so every kind
/// of job is split between them by its seed.
#[derive(Clone, Copy, Debug)]
pub struct DuoNester {
    /// Share of the jobs for the pack search: half-turn pairs, other new
    /// layouts, and continued layouts.
    pub shares: [f64; 3],
}

impl Default for DuoNester {
    fn default() -> Self {
        Self {
            shares: [0.5, 1., 1.],
        }
    }
}

impl DuoNester {
    fn packs(&self, order: &Order, req: &NestRequest) -> bool {
        // Only Sparrow keeps locked pieces.
        if req.start.iter().flatten().any(|p| p.locked) {
            return false;
        }
        let kind = match (req.use_symmetry(order), &req.start) {
            (true, _) => 0,
            (false, None) => 1,
            (false, Some(_)) => 2,
        };
        // Multiples of the golden ratio, as fractions of 2^64, spread evenly for
        // any run of seeds.
        let turn = req.seed.wrapping_mul(0x9e37_79b9_7f4a_7c15);
        let share = self.shares[kind];
        share >= 1. || (turn as f64) < share * 2f64.powi(64)
    }
}

impl Nester for DuoNester {
    fn compact(
        &self,
        order: &Order,
        marker: &Marker,
        limits: &Limits,
        deadline: Instant,
        stop: &AtomicBool,
    ) -> Option<Marker> {
        SparrowNester::default().compact(order, marker, limits, deadline, stop)
    }

    fn nest(
        &self,
        order: &Order,
        req: &NestRequest,
        stop: &AtomicBool,
    ) -> Result<Marker, NestError> {
        if !self.packs(order, req) {
            return SparrowNester::default().nest(order, req, stop);
        }
        let begin = Instant::now();
        let pack = PackNester {
            threads: 1,
            big_first: 0.25,
        };
        match pack.nest(order, req, stop) {
            // Pieces outside its limits end at once: the other search has the time.
            Err(NestError::Internal(_)) if begin.elapsed().as_secs_f64() < 0.5 * req.seconds => {
                let mut req = req.clone();
                req.seconds -= begin.elapsed().as_secs_f64();
                SparrowNester::default().nest(order, &req, stop)
            }
            result => result,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Whatever the fraction of the length, pairs match the length they get.
    #[test]
    fn pairs_match_the_length_at_every_fraction() {
        let order = Order {
            width: 100.,
            table_len: None,
            sizes: vec!["M".into()],
            demand: vec![2],
            pieces: vec![hpfn_planner::Piece {
                id: "R".into(),
                size: 0,
                quantity: 1,
                angle: None,
                vertices: vec![[0., 0.], [60., 0.], [60., 80.], [0., 80.]],
            }],
        };
        let key = |set| hpfn_planner::Key {
            set,
            piece: 0,
            copy: 0,
        };
        for right in [false, true] {
            for step in 0..4000 {
                let length = 125. + step as f64 * 0.00025;
                let mut placed = vec![Placed {
                    key: key(1),
                    rot: Rot::R0,
                    tx: if right { length - 60. } else { 0. },
                    ty: 0.,
                    locked: false,
                }];
                let groups = [Group {
                    keys: vec![key(1), key(2)],
                    start: None,
                    rotation: None,
                }];
                complete_pairs(&order, &mut placed, &groups, length);
                let end = Bounds::of(placed.iter().flat_map(|&p| vertices(&order, p))).hi[0];
                assert!((end - length).abs() < 0.0011, "{length} {end}");
                let sum = placed[0].tx + placed[1].tx;
                assert!((sum - end).abs() < 1e-9, "{length} {end} {sum}");
            }
        }
    }

    #[test]
    fn duo_keeps_its_shares_for_small_and_huge_seeds() {
        let order = Order {
            width: 100.,
            table_len: None,
            sizes: vec!["M".into()],
            demand: vec![2],
            pieces: vec![],
        };
        let duo = DuoNester {
            shares: [0., 0.5, 1.],
        };
        for base in [1, 1 << 53, u64::MAX - 999] {
            let mut req = NestRequest {
                ratio: vec![1],
                mode: Mode::Free,
                seconds: 0.,
                seed: 0,
                max_len: None,
                start: None,
                symmetric: false,
            };
            let mut packs = 0;
            for i in 0..1000 {
                req.seed = base + i;
                packs += usize::from(duo.packs(&order, &req));
            }
            assert!((490..=510).contains(&packs), "{base}: {packs}");
            req.start = Some(vec![]);
            // This seed maps to the largest fraction.
            req.seed = 0x0e21_7c1e_66c8_8cc3;
            assert!(duo.packs(&order, &req));
            req.start = None;
            // Seed 0 maps to 0: a cold job with it goes to pack, a pair job must not.
            req.seed = 0;
            assert!(duo.packs(&order, &req));
            req.symmetric = true;
            req.ratio = vec![2];
            assert!(!duo.packs(&order, &req));
        }
    }
}
