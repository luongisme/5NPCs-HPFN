use crate::{Piece, Placed, Rot};

type Point = [f64; 2];
pub(crate) const EPS: f64 = 1e-6;

pub(crate) fn world(piece: &Piece, pose: &Placed) -> Vec<Point> {
    let sign = if pose.rot == Rot::R0 { 1. } else { -1. };
    piece
        .vertices
        .iter()
        .map(|[x, y]| [pose.tx + sign * x, pose.ty + sign * y])
        .collect()
}

fn cross(a: Point, b: Point, c: Point) -> f64 {
    (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
}

fn edges(p: &[Point]) -> impl Iterator<Item = (Point, Point)> + '_ {
    p.iter().copied().zip(p.iter().copied().cycle().skip(1))
}

fn ring(p: &[Point]) -> &[Point] {
    if p.len() > 1 && p.first() == p.last() {
        &p[..p.len() - 1]
    } else {
        p
    }
}

// Remove backtracking edges only in the working ring. The submitted points
// still determine the fabric bounds and the order of vertices in the export.
pub(crate) fn clean(points: &[Point]) -> Vec<Point> {
    let mut p = ring(points).to_vec();
    loop {
        p.dedup();
        if p.len() > 1 && p.first() == p.last() {
            p.pop();
        }
        if p.len() < 3 {
            break;
        }
        let Some(i) = (0..p.len()).find(|&i| {
            let [a, b, c] = neighbors(&p, i);
            cross(a, b, c) == 0.
                && (a[0] - b[0]) * (c[0] - b[0]) + (a[1] - b[1]) * (c[1] - b[1]) > 0.
        }) else {
            break;
        };
        p.remove(i);
    }
    p
}

pub(crate) fn bounds(points: &[Point]) -> (Point, Point) {
    let mut min = [f64::INFINITY; 2];
    let mut max = [f64::NEG_INFINITY; 2];
    for p in points {
        for i in 0..2 {
            min[i] = min[i].min(p[i]);
            max[i] = max[i].max(p[i]);
        }
    }
    (min, max)
}

pub(crate) fn tiny(points: &[Point]) -> bool {
    let (min, max) = bounds(points);
    (0..2).any(|i| max[i] - min[i] < 1.)
}

pub(crate) fn signed_area(p: &[Point]) -> f64 {
    edges(p).map(|(a, b)| cross(p[0], a, b)).sum::<f64>() * 0.5
}

pub(crate) fn area(p: &[Point]) -> f64 {
    signed_area(&clean(p)).abs()
}

fn intersects(a: Point, b: Point, c: Point, d: Point) -> bool {
    for i in 0..2 {
        if a[i].max(b[i]) < c[i].min(d[i]) || c[i].max(d[i]) < a[i].min(b[i]) {
            return false;
        }
    }
    let straddles =
        |x: f64, y: f64| x == 0. || y == 0. || x.is_sign_positive() != y.is_sign_positive();
    straddles(cross(a, b, c), cross(a, b, d)) && straddles(cross(c, d, a), cross(c, d, b))
}

/// Input is the working ring returned by clean.
pub(crate) fn simple(p: &[Point]) -> bool {
    let area = signed_area(p).abs();
    if p.len() < 3 || !area.is_finite() || area == 0. {
        return false;
    }
    for (i, (a, b)) in edges(p).enumerate() {
        for (j, (c, d)) in edges(p).enumerate().skip(i + 2) {
            if !(i == 0 && j == p.len() - 1) && intersects(a, b, c, d) {
                return false;
            }
        }
    }
    true
}

fn neighbors(p: &[Point], i: usize) -> [Point; 3] {
    [p[(i + p.len() - 1) % p.len()], p[i], p[(i + 1) % p.len()]]
}

// Keep convex outlines whole. Ear clipping only changes the working copy.
fn convex_parts(mut p: Vec<Point>) -> Option<Vec<Vec<Point>>> {
    if signed_area(&p) < 0. {
        p.reverse()
    }
    let mut parts = vec![];
    while p.len() > 3 {
        let convex = (0..p.len()).all(|i| {
            let [a, b, c] = neighbors(&p, i);
            cross(a, b, c) >= 0.
        });
        if convex {
            break;
        }
        let i = (0..p.len()).find(|&i| {
            let [a, b, c] = neighbors(&p, i);
            let turn = cross(a, b, c);
            turn == 0.
                || (turn > 0.
                    && !p.iter().any(|&q| {
                        q != a
                            && q != b
                            && q != c
                            && cross(a, b, q) >= 0.
                            && cross(b, c, q) >= 0.
                            && cross(c, a, q) >= 0.
                    }))
        })?;
        let [a, b, c] = neighbors(&p, i);
        if cross(a, b, c) > 0. {
            parts.push(vec![a, b, c]);
        }
        p.remove(i);
    }
    if signed_area(&p) <= 0. {
        return None;
    }
    parts.push(p);
    Some(parts)
}

// On a CCW edge the cross product divided by edge length is inward depth in mm.
fn separated(p: &[Point], q: &[Point]) -> bool {
    edges(p).any(|(a, b)| {
        let tolerance = EPS * (b[0] - a[0]).hypot(b[1] - a[1]);
        q.iter().all(|&v| cross(a, b, v) <= tolerance)
    })
}

pub(crate) struct Polygon {
    pub min: Point,
    pub max: Point,
    parts: Vec<Vec<Point>>,
}

impl Polygon {
    pub fn new(points: &[Point]) -> Option<Self> {
        if points.iter().flatten().any(|n| !n.is_finite()) {
            return None;
        }
        let ring = clean(points);
        let (min, max) = bounds(&ring);
        Some(Self {
            min,
            max,
            parts: convex_parts(ring)?,
        })
    }

    fn overlaps(&self, other: &Self) -> bool {
        self.parts.iter().any(|a| {
            other
                .parts
                .iter()
                .any(|b| !separated(a, b) && !separated(b, a))
        })
    }
}

pub(crate) fn sweep<K: Copy>(polygons: &mut [(K, Polygon)], mut report: impl FnMut(K, K)) {
    polygons.sort_by(|a, b| a.1.min[0].total_cmp(&b.1.min[0]));
    for (i, (a, p)) in polygons.iter().enumerate() {
        for (b, q) in &polygons[i + 1..] {
            if p.max[0] <= q.min[0] + EPS {
                break;
            }
            if p.max[1] > q.min[1] + EPS && q.max[1] > p.min[1] + EPS && p.overlaps(q) {
                report(*a, *b)
            }
        }
    }
}
