# Engine contract for the final (2026-12-26)

Source of truth for shared types. `planner/src/types.rs` contains exactly the Rust block below. Changes go through the supervisor.

## Crates

- `planner/` (package `hpfn-planner`): parse, ratios, plan model, spreads, metrics, checker, export. It must not depend on Sparrow or jagua-rs.
- root package `hpfn`: `src/nest.rs` implements `Nester` with Sparrow; `src/bin/hpfn-final.rs` is the CLI; the web server runs from `src/bin/hpfn-web.rs`.

## Types

```rust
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
```

## Rules

`hpfn_planner::variant` creates a separate raw order, preserving every real piece row and any omitted width or counts. A replacement order requires distinct sizes and positive counts. A missing size takes the outlines of the nearest real size, stretched to the length and width that follow linearly from two real sizes with the same piece ids and quantities, with extrapolation limited to two letter ranks or twice the nearest numeric interval. The optional top-level `estimated` string array identifies rows to discard and rederive on subsequent edits. `parse_order` emits `Warning::Estimated` for each active estimate, also printed above the report drawings. Real patterns are required before cutting. Use `POST /api/final/orders/{order_id}/variant` or `hpfn-final variant order.json --width 1450 --order XL:2,XXXL:1,XS:1 --out new.json`. The CLI requires a new output path.

- Set numbering: sets 1..=n in size order (all sets of size 0 first, then size 1, ...).
- Mode One: every piece R0. Mode Set: one rotation per set. Mode Free: `Piece::angle` when given, else either.
- With or without locks, the nester's `Search::run` tries the original translations first when the rotations are allowed. If there is no usable result, `Search::consider` tries the rounded layout. Both paths preserve locked poses bit for bit and require the geometry check and `export::check_layout` to pass. A rejected start can still guide Sparrow. A valid start bounds the returned length even at contact.
- `NestRequest::use_symmetry` enables paired exploration and compression on request in Free or Set mode with even counts and no entered angles. A warm start also requires every piece to be unlocked and each set 2k to match set 2k−1 turned about the block centre within 0.01 mm per axis. Equal copies may exchange slots. Sparrow receives the exact half-turn of each odd-set pose. Other requests run as ordinary nests. In Set mode locks decide their own set's direction. Every other set keeps its start direction regardless of seed. A zero-second re-nest also checks a layout after turning movable pieces to match a lock.
- The search gap is 0.005 mm. Moved translations are rounded to 0.001 mm and checked in f64.
- Exported vertices must match a rigid motion within 0.01 mm. The overlap margin is 1e-6 mm. Each edge allows `BORDER_EPS` (1e-6 mm). `Order::fits_height` and `Limits::fits_length` allow two margins for a piece extent, including spike tips. The final marker end can exceed the table length by only one margin. Touching is legal.
- When a piece needs both fabric margins, `fallback::plan_zero` centres its original outline across the width on a fresh shelf.
- Limits come only from `Limits`. `Order::table_len` is a prefill for the user interface; checkers ignore it.
- A plan is valid when every marker passes, sum(ratio * plies) equals the demand for each size, and every given limit holds.
- The gate parses the exported text again; it does not trust memory.

## Compaction

With a table length, the search skips every mix of two or more sets whose piece
area divided by the width, or whose longest piece, exceeds the table.

`Nester::compact` defaults to `None`. After a successful nest, the search
worker can spend up to eight seconds of the remaining search time on it.
Stop skips or interrupts that step and preserves the nest. The worker sends
the original to `History::accept` for continuations so a symmetric start
keeps its pairs. The shorter checked marker competes for the library slot
and determines the length used for scoring and floor checks.

`SparrowNester::compact` uses microlp to minimize the right edge by
translating pieces together. Each axis starts with a 2 mm movement limit.
Nearby vertices and edges constrain relative motion to leave 0.002 mm
or preserve a smaller existing gap. The limit halves on solver failure,
overlap or gain below 0.001 mm. The loop ends at 0.02 mm or less, after
60 rounds, on cancellation or at the deadline. The newest improvement
that survives 0.001 mm translation rounding, `check_marker` and
`export::check_layout` wins. Locks keep their exact translations. The
ratio, mode, keys and rotations stay unchanged.

`hpfn-final nest`, `/nest` and `/renest` reserve 10% of the requested
seconds for one compaction of the winning marker. A zero-second CLI
request skips compaction. The web routes retain their existing time limits.

## Search, Stop and Continue

`Search::run` calls `Search::resume` with an empty library. To continue, pass
the saved library and best plan as `Warm` before the callback. The callback receives the update
and a borrowed slice of the current library. Only the coordinator writes to it.
It rejects a different mode, checks saved markers with `check_marker` under
the current limits and logs rejected layouts. `options::insert` measures
the largest world x of the original vertices, including spike tips, before
comparing layouts. Only the shortest exportable layout per mix survives.
The first selection includes those layouts and the singleton fallbacks,
even on immediate Stop. The start round skips accepted warm mixes.

`mixes::start_mixes` lists the full start families by ascending set count,
preserving generation order within each count. The coordinator's `mixes::starts`
queue skips mixes above four sets except for single-size orders and trừ lùi
steps. The chain splits each step at the search cap of eight active sizes or
the user's smaller `max_sets`. Each active size contributes one set per step.
The chain reserves space before the enumeration cap. Dispatch prioritizes uncovered sizes. Start jobs receive `round_seconds`.
Until a checked plan exists, the search continues to prioritize missing sizes,
balancing failed retries with new mixes.

After the start round, once a plan exists, `Picker::pick` scores **every**
open candidate from `mixes::all`, including previously tried and running mixes.
Each dispatch reserves a try immediately and uses a fresh seed, starting
at `SearchOptions::seed`. A checked warm mix contributes one prior try.
The coordinator keeps up to four lineages per mix, including checked saved
layouts. Each starts with one run. A shorter new cold result can replace the
longest idle lineage. Dispatch reserves a lineage until its worker returns.
A failure releases the reservation and preserves the last checked marker.

After pricing, start cold if prior cold starts are fewer than
`1 + floor(cold_share * tries)` or all lineages are busy. Otherwise continue
the idle lineage maximizing `efficiency + bonus / sqrt(runs)` with all locks
cleared. Cold jobs receive `sets * seconds_per_set` clamped to
`min_job_seconds` and `max_job_seconds`. Continuations get twice that budget
up to `max_job_seconds`. The default `cold_share` is 0.34. Eligible mixes use
symmetry on `ceil(symmetric_share * n)` of the first n cold starts, with a
default share of 0.5. The first `SearchOptions::symmetric_runs` continuations
of a symmetric cold start request paired search (default 1). Zero makes every
continuation ordinary. After setting the start poses, `History::reserve` checks
`NestRequest::use_symmetry` again. Unpaired continuations run as ordinary
jobs and do not count towards `sym`. Lineages from the saved library start as ordinary.

A mix closes within 0.002 mm of the larger of its longest original piece
extent along x and its area divided by fabric width. When every candidate
is closed and no jobs remain, search ends with `floor`.
`SearchOptions::close_at_floor` defaults to `true`. Tests can set it to
`false` to keep both saved and newly improved mixes open.

The estimate is the nearest-rank 75th percentile of library efficiencies
at the nearest available set count, pooling both sides of a tie.
`SearchOptions::bonus` defaults to 0.015 (1.5 percentage points).
`optimistic` caps the following efficiency at 0.995.

| State | Efficiency before the cap |
| --- | --- |
| Untried | `estimate + bonus` |
| Tried with a marker | `best_efficiency + bonus / sqrt(tries)` |
| Tried without a marker | `estimate + bonus / sqrt(tries + 1)` |

Mix area sums the original piece areas with quantities and size counts.
The shortest checked length for that mix gives
`best_efficiency = area / (width * length)`. For optimistic efficiency `e`,
compute `L = area / (width * e)`. Minimize
`(L - dot(duals, mix)) * width / area`. Ties prefer fewer tries, then fewer
sets, then lexicographically smaller mixes. `Picker::price` solves the library
LP from the first library entry and refreshes prices after a library change
before the next pick, even without an exact plan. A failed LP keeps the last successful duals. Until
the first success they are zero, giving `L * width / area`.

After the workers join, the final `Update::Log` reports jobs run, distinct
mixes tried, jobs grouped by set count, `cold`, `warm`, `sym` (paired jobs across both groups),
`compact` (checked improvements over their own nests) and the reason (`time`, `idle`, `floor`,
`stop` or `nothing left`). Counts exclude warm history and requests cancelled
before entering the nester. Early exits also report a summary.

### Stop and collection

1. On Stop, timeout or idle expiry, the coordinator closes the job queues and
   signals cancellation. For up to `search::COLLECT_SECONDS = 0.5` s it accepts
   worker results, checking and inserting them as usual. Collection ends early
   if all workers finish. Send time determines eligibility, so queued arrivals
   still count and later results are discarded.
2. If the library has changed since the last completed selection, the coordinator
   runs one final selection even if collection yielded nothing. Its own clock
   starts after collection. All solves in that selection share at most
   `search::FINAL_SECONDS = 1.0` s, subject to the solver's configured limit.
   A failed selection leaves the best checked plan intact.

A `Nester` must return within 1 s after its stop flag is set. With prompt
callbacks, `Search::run` returns within `COLLECT_SECONDS + FINAL_SECONDS`
plus the slowest nester's return time. Scoped threads join before return,
so a nester taking 3 s can hold up the caller even after the last plan is ready.

## Selection and publication

Every new candidate passes `check_export`, including exact order counts.
After the first plan, the coordinator publishes only when A saves at least
0.001 mm of total fabric against the last publication. Smaller savings still
count toward the returned best plan. The threshold follows the placement
grid. The JSON writer retains up to six decimals.

A uses the least fabric among the checked choices. B first seeks fewer
markers within 0.5% of A, then a plan using at most half the set limit.
C starts with the trừ lùi chain. Only C showing that chain has
`PlanOption::reference` set to true.
Every search starts with a shelved layout for each mix of the chain that has
no nest, so option C exists even after an immediate Stop. A shorter nest
replaces the shelf. C is absent only when a shelved mix breaks a limit and
no other distinct plan is known.
A resumed search keeps such a shelf as a usable layout, but its mix still
counts as not nested, and no continuation starts from it.

Plans differ by their set of (mix, total plies) pairs. Neither a different
placement nor a different split into spreads creates another plan. For a
missing or duplicate B, then C, the coordinator compares distinct known
plans, the half-set choice and the first feasible integer cover obtained by
omitting a marker of A in ascending order of length times plies. C must also
differ from B. When all markers are needed, the solver can exclude just the
previous ply counts. Simple covers using a repeated mix and singleton fills
are available even without solver time. If no replacement is found, a
duplicate retains `same_as` and an unavailable option stays absent.

## Official output

```json
{"markers":[{"marker_id":1,"spreads":[80,20]}],
 "placements":[{"marker_id":1,"set_id":1,"size":"S","piece_id":"R1","vertices":[[0,0],[60,0],[60,80],[0,80]]}]}
```

One entry per physical piece (quantity q gives q entries). Numbers are written with at most 6 decimals.

`hpfn-final nest --out` requires a new path. It refuses existing entries
before search and creates the file exclusively after validation. The output
includes exact `poses` for `nest --start`. The checker ignores this field.
The hidden `--symmetric` flag works with or without `--start`. The JSON line
reports the actual mode in `symmetric`. Hidden `plan --cold-share` and
`--symmetric-share` accept fractions from zero through one. The hidden
`--symmetric-runs` option accepts a nonnegative continuation count.

## Continuation and checkpoints

`Search::run` starts cold. `Search::resume` accepts `Warm { library: Vec<Marker>, best: Option<PlanOptions> }` and returns `(Result<PlanOptions, SearchError>, Vec<Marker>)` including the final library on failure. The coordinator checks saved markers, checks each option with `check_export` under the current mode and limits, logs rejected entries and recomputes scores. The first publication includes the best valid cover even on immediate stop. Subsequent publications require `published - fabric >= 0.001` mm. `PlanOption::reference` identifies the trừ lùi chain in C. A distinct replacement C has no reference flag in the API.

`POST /api/final/plans/{id}/continue` accepts an empty body, `{}` or e.g. `{"max_minutes":5}` (1–60, default 15 per run). Done and stopped jobs, and failed jobs with saved options, rejoin the FIFO queue under their original ID. Active jobs and failures without options return 409. Only the time budget changes. Waiting counts toward cumulative elapsed seconds and minutes. Pauses between runs do not count. Edited keys stay available unchanged. The server replaces unedited options and retains the last publication on error.

`Snapshot::save` replaces `{id}.library` and `{id}.json` independently by temporary file and rename on publication and at search end. A missing or damaged library falls back to saved option markers. Recovery stops active jobs and discards options with empty or zero spreads or production different from demand. A failed write leaves the in-memory result available and sets `warning` in plan status until a successful write. Downloads pass the exact outgoing bytes through `check_export`, including after restart.

`Snapshot::proposed` derives limits for status, history, option details, reports and warm starts from the current snapshot. With A it calls `options::proposals` on A's plan and the entered limits. Entered values always win. Without A, automatic limits stay null even if B or C survives recovery. An edited 30 mm A still proposes 30 mm when a 20 mm alternative becomes best. Snapshots omit `proposed` on save and ignore it in older files.

`Snapshot::refresh_duplicates` compares lines as multisets by ratio, placements and spreads. Each line matches once, so [X, Y] matches [Y, X] and differs from [X, X].

The web API rejects more angle entries than order pieces and more than 1,500 submitted placements. `POST /api/final/check` returns at most 500 problems and sets `more_problems` to true when truncated. See [the UI API](final-ui-api.md) for requests and responses.
