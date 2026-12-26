use crate::{
    Key, Limits, Marker, Mode, Order, Rot,
    geom::{self, EPS, Polygon},
};
use std::{
    collections::{HashMap, HashSet},
    fmt,
};

#[derive(Clone, Debug, PartialEq)]
pub enum Problem {
    Json(String),
    MarkerId {
        marker_id: u32,
    },
    UnknownPiece {
        marker_id: u32,
        set: u32,
        size: String,
        id: String,
    },
    Set {
        marker_id: u32,
        set: u32,
    },
    Missing {
        marker_id: u32,
        key: Key,
    },
    Surplus {
        marker_id: u32,
        key: Key,
    },
    Direction {
        marker_id: u32,
        key: Key,
    },
    TooSmall {
        marker_id: u32,
        size: String,
        id: String,
    },
    Shape {
        marker_id: u32,
        key: Key,
    },
    Outside {
        marker_id: u32,
        key: Key,
    },
    Overlap {
        marker_id: u32,
        a: Key,
        b: Key,
    },
    Length {
        marker_id: u32,
        actual: f64,
    },
    TooLong {
        marker_id: u32,
        actual: f64,
    },
    TooManySets {
        marker_id: u32,
        actual: u64,
    },
    Spreads {
        marker_id: u32,
    },
    Demand {
        size: String,
        expected: u32,
        actual: u128,
    },
}

impl fmt::Display for Problem {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(e) => write!(f, "JSON không hợp lệ: {e}"),
            Self::MarkerId { marker_id } => write!(f, "Mã sơ đồ không hợp lệ: {marker_id}"),
            Self::UnknownPiece {
                marker_id,
                set,
                size,
                id,
            } => write!(
                f,
                "Sơ đồ {marker_id}, bộ {set}: không có chi tiết {size}/{id}"
            ),
            Self::Set { marker_id, set } => {
                write!(f, "Sơ đồ {marker_id}: sai số thứ tự hoặc cỡ bộ {set}")
            }
            Self::Missing { marker_id, key } => {
                write!(f, "Sơ đồ {marker_id}: thiếu chi tiết {key:?}")
            }
            Self::Surplus { marker_id, key } => {
                write!(f, "Sơ đồ {marker_id}: thừa chi tiết {key:?}")
            }
            Self::Direction { marker_id, key } => write!(f, "Sơ đồ {marker_id}: sai hướng {key:?}"),
            Self::TooSmall {
                marker_id,
                size,
                id,
            } => write!(
                f,
                "Sơ đồ {marker_id}: chi tiết {size}/{id} có cạnh khung dưới 1 mm"
            ),
            Self::Shape { marker_id, key } => write!(f, "Sơ đồ {marker_id}: sai hình dạng {key:?}"),
            Self::Outside { marker_id, key } => {
                write!(
                    f,
                    "Sơ đồ {marker_id}: chi tiết {key:?} có đỉnh hoặc gai vượt biên vải"
                )
            }
            Self::Overlap { marker_id, a, b } => {
                write!(f, "Sơ đồ {marker_id}: chồng lấn {a:?} và {b:?}")
            }
            Self::Length { marker_id, actual } => {
                write!(f, "Sơ đồ {marker_id}: chiều dài phải là {actual} mm")
            }
            Self::TooLong { marker_id, actual } => {
                write!(
                    f,
                    "Sơ đồ {marker_id} dài {actual} mm, có đỉnh hoặc gai vượt giới hạn bàn"
                )
            }
            Self::TooManySets { marker_id, actual } => {
                write!(f, "Sơ đồ {marker_id} có {actual} bộ vượt giới hạn")
            }
            Self::Spreads { marker_id } => write!(f, "Sơ đồ {marker_id}: số lớp không hợp lệ"),
            Self::Demand {
                size,
                expected,
                actual,
            } => write!(f, "Cỡ {size}: cần {expected}, đã cắt {actual}"),
        }
    }
}
impl std::error::Error for Problem {}

pub fn check_marker(order: &Order, marker: &Marker, limits: &Limits) -> Result<(), Vec<Problem>> {
    let mut problems = vec![];
    check_world(order, marker, limits, 1, None, &mut problems);
    if problems.is_empty() {
        Ok(())
    } else {
        Err(problems)
    }
}

fn check_keys(
    order: &Order,
    m: &Marker,
    limits: &Limits,
    marker_id: u32,
    errors: &mut Vec<Problem>,
) {
    let mut total = 0u64;
    let ranges: Vec<_> = m
        .ratio
        .iter()
        .map(|&n| {
            let start = total + 1;
            total += u64::from(n);
            start..=total
        })
        .collect();
    if ranges.len() != order.sizes.len() || total == 0 || total > u32::MAX as u64 {
        errors.push(Problem::Set { marker_id, set: 0 });
        return;
    }
    if limits.max_sets.is_some_and(|max| total > max.into()) {
        errors.push(Problem::TooManySets {
            marker_id,
            actual: total,
        });
    }
    let mut seen = HashSet::new();
    let mut rotations = HashMap::new();
    for pose in &m.placed {
        let key = pose.key;
        let Some(p) = order.pieces.get(key.piece) else {
            errors.push(Problem::Surplus { marker_id, key });
            continue;
        };
        if !ranges
            .get(p.size)
            .is_some_and(|r| r.contains(&u64::from(key.set)))
        {
            errors.push(Problem::Set {
                marker_id,
                set: key.set,
            });
        }
        if key.copy >= p.quantity || !seen.insert(key) {
            errors.push(Problem::Surplus { marker_id, key });
        }
        let required = match m.mode {
            Mode::One => Some(Rot::R0),
            Mode::Set => Some(*rotations.entry(key.set).or_insert(pose.rot)),
            Mode::Free => p.angle,
        };
        if required.is_some_and(|rot| rot != pose.rot) {
            errors.push(Problem::Direction { marker_id, key });
        }
    }
    // Stop at the first absent key, even for an untrusted u32::MAX ratio or quantity.
    for (piece, p) in order.pieces.iter().enumerate() {
        let Some(range) = ranges.get(p.size) else {
            continue;
        };
        for set in range.clone() {
            for copy in 0..p.quantity {
                let key = Key {
                    set: set as u32,
                    piece,
                    copy,
                };
                if !seen.contains(&key) {
                    errors.push(Problem::Missing { marker_id, key });
                    return;
                }
            }
        }
    }
}

pub(crate) fn check_world(
    order: &Order,
    m: &Marker,
    limits: &Limits,
    marker_id: u32,
    submitted: Option<&[Vec<[f64; 2]>]>,
    errors: &mut Vec<Problem>,
) -> f64 {
    check_keys(order, m, limits, marker_id, errors);
    let mut polygons = Vec::new();
    let mut shapes = vec![None; order.pieces.len()];
    let mut length = 0_f64;
    for (i, pose) in m.placed.iter().enumerate() {
        let key = pose.key;
        let Some(piece) = order.pieces.get(key.piece) else {
            continue;
        };
        // The 1 mm minimum applies to the order. Submitted vertices are
        // already bound to that outline by the rigid-motion tolerance.
        let &mut (tiny, simple) = shapes[key.piece].get_or_insert_with(|| {
            let cleaned = geom::clean(&piece.vertices);
            (
                geom::tiny(&cleaned),
                submitted.is_some() || geom::simple(&cleaned),
            )
        });
        if tiny {
            errors.push(Problem::TooSmall {
                marker_id,
                size: order.sizes.get(piece.size).cloned().unwrap_or_default(),
                id: piece.id.clone(),
            });
            continue;
        }
        if !simple {
            errors.push(Problem::Shape { marker_id, key });
            continue;
        }
        let transformed;
        let points = if let Some(rows) = submitted {
            &rows[i]
        } else {
            transformed = geom::world(piece, pose);
            &transformed
        };
        let Some(p) = Polygon::new(points) else {
            errors.push(Problem::Shape { marker_id, key });
            continue;
        };
        // Judges measure every vertex, including zero-area spikes.
        let (min, max) = geom::bounds(points);
        if min[0] < -EPS || min[1] < -EPS || max[1] > order.width + EPS {
            errors.push(Problem::Outside { marker_id, key });
        }
        length = length.max(max[0]);
        polygons.push((key, p));
    }
    if submitted.is_none()
        && (!m.length.is_finite() || m.length > length + EPS || length > m.length + EPS)
    {
        errors.push(Problem::Length {
            marker_id,
            actual: length,
        });
    }
    if limits
        .table_len
        .is_some_and(|n| !n.is_finite() || length > n + EPS)
    {
        errors.push(Problem::TooLong {
            marker_id,
            actual: length,
        });
    }
    geom::sweep(&mut polygons, |a, b| {
        errors.push(Problem::Overlap { marker_id, a, b })
    });
    length
}
