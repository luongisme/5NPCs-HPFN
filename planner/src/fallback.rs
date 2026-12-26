use crate::{
    Key, Limits, Line, Marker, Mode, Order, Placed, Plan, Rot, check_marker, geom, spreads,
};

/// Stack across the width before advancing along the table.
pub fn shelves(order: &Order, mode: Mode, ratio: &[u32]) -> Marker {
    shelves_with_table(order, mode, ratio, None)
}

pub(crate) fn shelves_with_table(
    order: &Order,
    mode: Mode,
    ratio: &[u32],
    table_len: Option<f64>,
) -> Marker {
    let mut marker = Marker {
        ratio: ratio.to_vec(),
        mode,
        length: 0.,
        placed: vec![],
    };
    let (mut x, mut y, mut set) = (0., 0., 0);
    let mut shelf_end: f64 = 0.;
    let translate = |exact: f64, hi: f64, limit: f64| {
        let rounded = (exact * 1000.).ceil() / 1000.;
        if rounded + hi > limit { exact } else { rounded }
    };
    const GAP: f64 = 0.005;
    for (size, &n) in ratio.iter().enumerate() {
        for _ in 0..n {
            set += 1;
            for (piece, p) in order
                .pieces
                .iter()
                .enumerate()
                .filter(|(_, p)| p.size == size)
            {
                let rot = if mode == Mode::Free {
                    p.angle.unwrap_or(Rot::R0)
                } else {
                    Rot::R0
                };
                let oriented = |points: &[[f64; 2]]| {
                    let (min, max) = geom::bounds(points);
                    if rot == Rot::R0 {
                        (min, max)
                    } else {
                        (max.map(|a| -a), min.map(|a| -a))
                    }
                };
                // Pack the cleaned outline, reserving space for spike tips
                // only at the outside edges of the fabric.
                let (lo, hi) = oriented(&geom::clean(&p.vertices));
                let (raw_lo, raw_hi) = oriented(&p.vertices);
                let translate_y = |y: f64| {
                    let exact = (y - lo[1]).max(-raw_lo[1]);
                    let ty = translate(exact, raw_hi[1], order.width);
                    // At a fresh shelf, split excess height across both fabric edges.
                    let height = raw_hi[1] - raw_lo[1];
                    if y == 0.
                        && ty + raw_hi[1] > order.width + geom::EPS
                        && order.fits_height(height)
                    {
                        (order.width - height) / 2. - raw_lo[1]
                    } else {
                        ty
                    }
                };
                for copy in 0..p.quantity {
                    let mut ty = translate_y(y);
                    if y > 0. && ty + raw_hi[1] > order.width + geom::EPS {
                        x = shelf_end + GAP;
                        ty = translate_y(0.);
                    }
                    let tx = translate(
                        (x - lo[0]).max(-raw_lo[0]),
                        raw_hi[0],
                        table_len.unwrap_or(f64::INFINITY),
                    );
                    marker.placed.push(Placed {
                        key: Key { piece, set, copy },
                        rot,
                        tx,
                        ty,
                        locked: false,
                    });
                    shelf_end = shelf_end.max(tx + hi[0]);
                    marker.length = marker.length.max(tx + raw_hi[0]);
                    y = ty + hi[1] + GAP;
                }
            }
        }
    }
    marker
}

/// A shelved layout can be saved with an early plan. It is a valid marker,
/// but its mix has not been nested yet.
pub(crate) fn is_shelf(order: &Order, m: &Marker, table_len: Option<f64>) -> bool {
    // Near a table end a shelf keeps its exact translation, so one saved under
    // another limit can differ by its rounding of 0.001 mm. Allow for that only:
    // a compacted nest can sit 0.003 mm from a shelf. A lock
    // means that the user chose the layout.
    let shelf = shelves_with_table(order, m.mode, &m.ratio, table_len).placed;
    let close = |a: f64, b: f64| (a - b).abs() < 0.0015;
    shelf.len() == m.placed.len()
        && shelf.iter().zip(&m.placed).all(|(a, b)| {
            (a.key, a.rot, a.locked) == (b.key, b.rot, b.locked)
                && close(a.tx, b.tx)
                && close(a.ty, b.ty)
        })
}

pub(crate) fn singles(
    order: &Order,
    mode: Mode,
    table_len: Option<f64>,
) -> impl Iterator<Item = (usize, Marker)> + '_ {
    order
        .demand
        .iter()
        .enumerate()
        .filter(|&(_, n)| *n > 0)
        .map(move |(i, _)| {
            let mut ratio = vec![0; order.demand.len()];
            ratio[i] = 1;
            (i, shelves_with_table(order, mode, &ratio, table_len))
        })
}

pub fn plan_zero(order: &Order, mode: Mode, limits: &Limits) -> Option<Plan> {
    if limits.max_plies == Some(0) {
        return None;
    }
    let mut lines = vec![];
    for (i, marker) in singles(order, mode, limits.table_len) {
        check_marker(order, &marker, limits).ok()?;
        lines.push(Line {
            marker,
            spreads: spreads(order.demand[i], limits.max_plies),
        });
    }
    Some(Plan { lines })
}
