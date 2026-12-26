pub mod check;
pub mod export;
pub mod fallback;
mod geom;
pub mod master;
pub mod metrics;
pub mod mixes;
pub mod options;
pub mod order;
pub mod search;
pub mod spreads;
pub mod types;
mod variant;

pub use check::{Problem, check_marker};
pub use export::{Summary, check_export, export};
pub use metrics::{Metrics, metrics};
pub use options::{OptionId, PlanOption, PlanOptions, measure_length};
pub use order::{OrderError, Warning, parse_order};
pub use search::{Search, SearchError, SearchOptions, Update, Warm};
pub use spreads::spreads;
pub use types::*;
pub use variant::variant;

/// Stop checking dense layouts as soon as a prefix proves there are more
/// reportable problems than requested. All prefix violations persist when
/// appending poses except missing keys and the measured end of the marker.
pub fn check_marker_limited(
    order: &Order,
    marker: &Marker,
    limits: &Limits,
    limit: usize,
    include: impl Fn(&Problem) -> bool,
) -> (Vec<Problem>, bool) {
    let mut prefix = Marker {
        placed: vec![],
        ratio: marker.ratio.clone(),
        mode: marker.mode,
        length: marker.length,
    };
    for chunk in marker.placed.chunks(64) {
        if prefix.placed.len() + chunk.len() == marker.placed.len() {
            break;
        }
        prefix.placed.extend_from_slice(chunk);
        if let Err(mut problems) = check_marker(order, &prefix, limits) {
            problems.retain(|p| {
                !matches!(p, Problem::Missing { .. } | Problem::Length { .. }) && include(p)
            });
            if problems.len() > limit {
                problems.truncate(limit);
                return (problems, true);
            }
        }
    }
    let mut problems = check_marker(order, marker, limits)
        .err()
        .unwrap_or_default();
    problems.retain(include);
    let more = problems.len() > limit;
    problems.truncate(limit);
    (problems, more)
}
