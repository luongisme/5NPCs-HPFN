use crate::{
    Key, Limits, Line, Marker, Mode, Order, Piece, Placed, Plan, Problem, Rot, check::check_world,
    geom,
};
use serde::{Deserialize, Serialize};
use serde_json::{Number, value::RawValue};
use std::collections::{BTreeMap, HashMap};

const VERTEX_EPS: f64 = 0.01;

#[derive(Debug)]
pub struct Summary {
    pub plan: Plan,
    pub produced: Vec<u32>,
}

#[derive(Serialize, Deserialize)]
struct File<H, P> {
    markers: Vec<H>,
    placements: Vec<P>,
}
#[derive(Serialize, Deserialize)]
struct Header {
    marker_id: u32,
    spreads: Vec<u32>,
}
#[derive(Serialize, Deserialize)]
struct Placement<T> {
    marker_id: u32,
    set_id: u32,
    size: String,
    piece_id: String,
    vertices: Vec<[T; 2]>,
}

fn decimal(n: f64) -> Option<Number> {
    let text = format!("{n:.6}");
    text.trim_end_matches('0')
        .trim_end_matches('.')
        .parse()
        .ok()
}

fn encode(order: &Order, plan: &Plan) -> Option<File<Header, Placement<Number>>> {
    let mut file = File {
        markers: vec![],
        placements: vec![],
    };
    for (i, line) in plan.lines.iter().enumerate() {
        let marker_id = u32::try_from(i + 1).ok()?;
        file.markers.push(Header {
            marker_id,
            spreads: line.spreads.clone(),
        });
        for pose in &line.marker.placed {
            let piece = order.pieces.get(pose.key.piece)?;
            let vertices = geom::world(piece, pose)
                .into_iter()
                .map(|[x, y]| Some([decimal(x)?, decimal(y)?]))
                .collect::<Option<_>>()?;
            file.placements.push(Placement {
                marker_id,
                set_id: pose.key.set,
                size: order.sizes.get(piece.size)?.clone(),
                piece_id: piece.id.clone(),
                vertices,
            });
        }
    }
    Some(file)
}

/// An unrepresentable pose yields empty text so the export gate fails closed.
pub fn export(order: &Order, plan: &Plan) -> String {
    encode(order, plan)
        .and_then(|file| serde_json::to_string(&file).ok())
        .unwrap_or_default()
}

fn pose(piece: &Piece, key: Key, points: &[[f64; 2]]) -> Option<Placed> {
    if points.len() != piece.vertices.len() || !geom::simple(&geom::clean(points)) {
        return None;
    }
    if geom::signed_area(points).is_sign_positive()
        != geom::signed_area(&piece.vertices).is_sign_positive()
    {
        return None;
    }
    let mut best = None;
    let mut lowest = f64::INFINITY;
    for (rot, sign) in [(Rot::R0, 1.), (Rot::R180, -1.)] {
        let mean = |i: usize| {
            points
                .iter()
                .zip(&piece.vertices)
                .map(|(q, p)| q[i] - sign * p[i])
                .sum::<f64>()
                / points.len() as f64
        };
        let (tx, ty) = (mean(0), mean(1));
        let close = |a: f64, b: f64| a <= b + VERTEX_EPS && b <= a + VERTEX_EPS;
        let mut error = 0_f64;
        for ([x, y], [px, py]) in points.iter().zip(&piece.vertices) {
            let (ex, ey) = (tx + sign * px, ty + sign * py);
            if !close(*x, ex) || !close(*y, ey) {
                error = f64::INFINITY;
                break;
            }
            error = error.max((x - ex).abs()).max((y - ey).abs());
        }
        if error < lowest {
            lowest = error;
            best = Some(Placed {
                key,
                rot,
                tx,
                ty,
                locked: false,
            });
        }
    }
    best
}

// Serde also accepts positional arrays for structs. Official rows require named fields.
fn object<'de, T: Deserialize<'de>>(text: &'de str) -> Result<T, Vec<Problem>> {
    if !text.trim_start().starts_with('{') {
        return Err(vec![Problem::Json(
            "Cần đối tượng JSON có tên trường".into(),
        )]);
    }
    serde_json::from_str(text).map_err(|e| vec![Problem::Json(e.to_string())])
}

fn decode(
    order: &Order,
    mode: Mode,
    limits: &Limits,
    header: Header,
    rows: Vec<Placement<f64>>,
    errors: &mut Vec<Problem>,
) -> Line {
    let Header { marker_id, spreads } = header;
    if spreads.is_empty()
        || spreads
            .iter()
            .any(|&n| n == 0 || limits.max_plies.is_some_and(|h| n > h))
    {
        errors.push(Problem::Spreads { marker_id });
    }
    let mut sets = BTreeMap::new();
    let mut copies = HashMap::new();
    let mut placed = vec![];
    let mut submitted = vec![];
    for row in rows {
        let set = row.set_id;
        let Some((piece, p)) = order
            .pieces
            .iter()
            .enumerate()
            .find(|(_, p)| p.id == row.piece_id && order.sizes.get(p.size) == Some(&row.size))
        else {
            errors.push(Problem::UnknownPiece {
                marker_id,
                set,
                size: row.size,
                id: row.piece_id,
            });
            continue;
        };
        if sets.insert(set, p.size).is_some_and(|s| s != p.size) {
            errors.push(Problem::Set { marker_id, set });
        }
        // Official rows have no copy field. Only occurrences of this exact set/id count.
        let copy = copies.entry((set, piece)).or_insert(0u32);
        let key = Key {
            set,
            piece,
            copy: *copy,
        };
        *copy = copy.saturating_add(1);
        let Some(item) = pose(p, key, &row.vertices) else {
            errors.push(Problem::Shape { marker_id, key });
            continue;
        };
        placed.push(item);
        submitted.push(row.vertices);
    }
    let mut ratio = vec![0u32; order.sizes.len()];
    for size in sets.into_values() {
        ratio[size] = ratio[size].saturating_add(1)
    }
    let mut marker = Marker {
        ratio,
        mode,
        length: 0.,
        placed,
    };
    // The tolerance for matching a pose is much larger than the border and overlap margin.
    let before = errors.len();
    marker.length = check_world(order, &marker, limits, marker_id, Some(&submitted), errors);
    if errors.len() == before {
        check_world(order, &marker, limits, marker_id, None, errors);
    }
    Line { marker, spreads }
}

pub fn check_export(
    order: &Order,
    mode: Mode,
    limits: &Limits,
    text: &str,
) -> Result<Summary, Vec<Problem>> {
    check_counts(order, mode, limits, text, &order.demand)
}

// A single library entry has to survive the same decimal rounding and pose
// reconstruction as an exported plan, before it displaces a usable layout.
pub fn check_layout(order: &Order, marker: &Marker, limits: &Limits) -> Result<(), Problem> {
    let plan = Plan {
        lines: vec![Line {
            marker: marker.clone(),
            spreads: vec![1],
        }],
    };
    check_counts(
        order,
        marker.mode,
        limits,
        &export(order, &plan),
        &marker.ratio,
    )
    .map(|_| ())
    .map_err(|errors| errors.into_iter().next().unwrap())
}

fn check_counts(
    order: &Order,
    mode: Mode,
    limits: &Limits,
    text: &str,
    expected_counts: &[u32],
) -> Result<Summary, Vec<Problem>> {
    let file: File<&RawValue, &RawValue> = object(text)?;
    let mut headers = Vec::new();
    let mut errors = vec![];
    let mut groups = HashMap::new();
    for raw in file.markers {
        let h: Header = object(raw.get())?;
        let marker_id = h.marker_id;
        if marker_id == 0 || groups.insert(marker_id, Vec::new()).is_some() {
            return Err(vec![Problem::MarkerId { marker_id }]);
        }
        headers.push(h);
    }
    for raw in file.placements {
        let row: Placement<f64> = object(raw.get())?;
        let marker_id = row.marker_id;
        let Some(group) = groups.get_mut(&marker_id) else {
            return Err(vec![Problem::MarkerId { marker_id }]);
        };
        group.push(row);
    }
    let mut lines = vec![];
    let mut totals = vec![0u128; order.sizes.len()];
    for header in headers {
        let rows = groups.remove(&header.marker_id).unwrap_or_default();
        let line = decode(order, mode, limits, header, rows, &mut errors);
        let plies: u128 = line.spreads.iter().copied().map(u128::from).sum();
        for (total, &n) in totals.iter_mut().zip(&line.marker.ratio) {
            *total += plies * u128::from(n);
        }
        lines.push(line);
    }
    let mut produced = Vec::new();
    for ((size, &expected), actual) in order.sizes.iter().zip(expected_counts).zip(totals) {
        if actual != u128::from(expected) {
            errors.push(Problem::Demand {
                size: size.clone(),
                expected,
                actual,
            });
        } else {
            produced.push(actual as u32);
        }
    }
    if errors.is_empty() {
        Ok(Summary {
            plan: Plan { lines },
            produced,
        })
    } else {
        Err(errors)
    }
}
