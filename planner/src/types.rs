use serde::{Deserialize, Serialize};
use std::{collections::HashMap, sync::atomic::AtomicBool};

/// Per-edge allowance used by check_marker, in mm.
pub const BORDER_EPS: f64 = crate::geom::EPS;

#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Mode {
    One,
    Set,
    Free,
}

/// 0 or 180 degrees. Never a mirror.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum Rot {
    #[serde(rename = "0")]
    R0,
    #[serde(rename = "180")]
    R180,
}

#[derive(Clone, Debug)]
pub struct Piece {
    pub id: String,
    /// Index into `Order::sizes`.
    pub size: usize,
    pub quantity: u32,
    /// Original vertices, original order, mm.
    pub vertices: Vec<[f64; 2]>,
    /// User choice in free mode; `None` = the software decides.
    pub angle: Option<Rot>,
}

#[derive(Clone, Debug)]
pub struct Order {
    pub width: f64,
    /// Table length found in the input file, if any.
    pub table_len: Option<f64>,
    /// Only sizes with demand > 0. Order: S, M, L, XL, then others by name.
    pub sizes: Vec<String>,
    pub demand: Vec<u32>,
    /// Only pieces of those sizes, in file order.
    pub pieces: Vec<Piece>,
}

impl Order {
    /// A pose can use the checker's allowance at both fabric edges.
    pub fn fits_height(&self, height: f64) -> bool {
        height <= self.width + 2. * BORDER_EPS
    }
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Limits {
    pub max_plies: Option<u32>,
    pub max_sets: Option<u32>,
    pub table_len: Option<f64>,
}

impl Limits {
    /// Piece extent may use both table edges. A marker end uses only the far edge.
    pub fn fits_length(&self, length: f64) -> bool {
        self.table_len
            .is_none_or(|limit| length <= limit + 2. * BORDER_EPS)
    }
}

/// Identity of one physical piece inside a marker. Never derive it from counting.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord, Serialize, Deserialize)]
pub struct Key {
    /** 1-based, unique in the marker */
    pub set: u32,
    /** index into Order::pieces */
    pub piece: usize,
    /** 0-based, < quantity */
    pub copy: u32,
}

/// World vertex = T + Rot(P): R0 -> (tx + x, ty + y); R180 -> (tx - x, ty - y).
#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
pub struct Placed {
    pub key: Key,
    pub rot: Rot,
    pub tx: f64,
    pub ty: f64,
    pub locked: bool,
}

#[derive(Clone, Debug)]
pub struct Marker {
    /// Sets per size, same index as Order::sizes.
    pub ratio: Vec<u32>,
    pub mode: Mode,
    /// Largest world x over all vertices; the smallest world x is >= 0.
    pub length: f64,
    pub placed: Vec<Placed>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct NestRequest {
    pub ratio: Vec<u32>,
    pub mode: Mode,
    pub seconds: f64,
    pub seed: u64,
    pub max_len: Option<f64>,
    /// Start poses. Pieces with `locked` keep their exact pose.
    pub start: Option<Vec<Placed>>,
    /// Request half-turn pairs on eligible cold or warm starts.
    #[serde(default)]
    pub symmetric: bool,
}

impl NestRequest {
    pub fn use_symmetry(&self, order: &Order) -> bool {
        self.symmetric
            && matches!(self.mode, Mode::Free | Mode::Set)
            && self.ratio.iter().all(|n| n.is_multiple_of(2))
            && order.pieces.iter().all(|p| p.angle.is_none())
            && self
                .start
                .as_ref()
                .is_none_or(|start| self.paired(order, start))
    }

    fn paired(&self, order: &Order, start: &[Placed]) -> bool {
        let mut length = 0_f64;
        let mut directions = HashMap::new();
        let mut even = HashMap::new();
        for p in start {
            let Some(piece) = order.pieces.get(p.key.piece) else {
                return false;
            };
            if p.key.set == 0
                || p.locked
                || (self.mode == Mode::Set
                    && directions
                        .insert(p.key.set, p.rot)
                        .is_some_and(|r| r != p.rot))
            {
                return false;
            }
            let (lo, hi) = crate::geom::bounds(&piece.vertices);
            length = length.max(p.tx + if p.rot == Rot::R0 { hi[0] } else { -lo[0] });
            if p.key.set.is_multiple_of(2) {
                even.entry((p.key.set - 1, p.key.piece))
                    .or_insert_with(Vec::new)
                    .push((p, None));
            }
        }
        for p in start.iter().filter(|p| p.key.set % 2 == 1) {
            let Some(mates) = even.get_mut(&(p.key.set, p.key.piece)) else {
                return false;
            };
            if !assign_mate(p, mates, length, order.width) {
                return false;
            }
        }
        !start.is_empty() && even.values().flatten().all(|(_, odd)| odd.is_some())
    }
}

// An overlapping guide can have ambiguous copy slots. Follow an augmenting
// path to a free mate so an earlier choice cannot rule out a complete pairing.
fn assign_mate<'a>(
    odd: &'a Placed,
    mates: &mut [(&Placed, Option<&'a Placed>)],
    length: f64,
    width: f64,
) -> bool {
    const PAIR_MM: f64 = 0.01;
    let close = |a: f64, b: f64| a <= b + PAIR_MM && b <= a + PAIR_MM;
    let mut pending = vec![(odd, None)];
    let mut path = vec![None; mates.len()];
    while let Some((p, from)) = pending.pop() {
        for (i, &(q, assigned)) in mates.iter().enumerate() {
            if path[i].is_some()
                || p.rot == q.rot
                || !close(p.tx + q.tx, length)
                || !close(p.ty + q.ty, width)
            {
                continue;
            }
            path[i] = Some((p, from));
            if let Some(other) = assigned {
                pending.push((other, Some(i)));
                continue;
            }
            let mut slot = Some(i);
            while let Some(j) = slot {
                let (pose, previous) = path[j].unwrap();
                mates[j].1 = Some(pose);
                slot = previous;
            }
            return true;
        }
    }
    false
}

#[derive(Debug, Clone, PartialEq)]
pub enum NestError {
    /// Proven: this piece can never fit the width or the table.
    PieceTooBig {
        piece: usize,
    },
    /// No layout within `max_len` was found; best length reached, if any.
    TooLong {
        best: Option<f64>,
    },
    Locked(String),
    Cancelled,
    Internal(String),
}

/// A nester must return within 1 s after its stop flag is set.
/// `Search::run` joins all workers and returns within `COLLECT_SECONDS`
/// + `FINAL_SECONDS` + the slowest nester's return time after the flag.
pub trait Nester: Sync {
    /// Uses one thread. Every returned marker has passed `check_marker`.
    fn nest(
        &self,
        order: &Order,
        req: &NestRequest,
        stop: &AtomicBool,
    ) -> Result<Marker, NestError>;

    /// Try a strictly shorter translation on this worker, preserving keys,
    /// directions and exact locks. Return promptly on cancellation.
    fn compact(
        &self,
        _order: &Order,
        _marker: &Marker,
        _limits: &Limits,
        _deadline: std::time::Instant,
        _stop: &AtomicBool,
    ) -> Option<Marker> {
        None
    }
}

/// One marker used in a plan, with the plies of each spread.
#[derive(Clone, Debug)]
pub struct Line {
    pub marker: Marker,
    pub spreads: Vec<u32>,
}

#[derive(Clone, Debug)]
pub struct Plan {
    pub lines: Vec<Line>,
}
