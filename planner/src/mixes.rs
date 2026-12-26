use crate::{Limits, Order};

pub const SETS: u32 = 8;

/// Keep step order and plies even when a step needs several markers.
pub fn tru_lui(order: &Order, limits: &Limits) -> Vec<(Vec<u32>, u32)> {
    let mut chain = vec![];
    visit_steps(order, limits, |mix, n| {
        chain.push((mix, n));
        true
    });
    chain
}

// Stream steps so start generation can stop without allocating the whole chain.
fn visit_steps(
    order: &Order,
    limits: &Limits,
    mut visit: impl FnMut(Vec<u32>, u32) -> bool,
) -> bool {
    let mut left = order.demand.clone();
    let cap = set_cap(order, limits) as usize;
    if cap == 0 {
        return true;
    }
    while let Some(n) = left.iter().copied().filter(|&n| n > 0).min() {
        let active: Vec<_> = (0..left.len()).filter(|&i| left[i] > 0).collect();
        for group in active.chunks(cap) {
            let mut mix = vec![0; left.len()];
            for &i in group {
                mix[i] = 1;
                left[i] -= n;
            }
            if !visit(mix, n) {
                return false;
            }
        }
    }
    true
}

/// Bound each candidate list during construction, even for many sizes.
const MAX_MIXES: usize = 20_000;
const SINGLE_SETS: u32 = 24;
const START_SETS: u32 = 4;

pub(crate) fn default_cap(order: &Order) -> u32 {
    if order.demand.iter().filter(|&&n| n > 0).count() == 1 {
        SINGLE_SETS
    } else {
        SETS
    }
}

fn set_cap(order: &Order, limits: &Limits) -> u32 {
    let cap = default_cap(order);
    limits.max_sets.unwrap_or(cap).min(cap)
}

// Choose indices in nondecreasing order. Stack depth is the set count,
// independent of the number of sizes. Stop before cloning another mix.
fn enumerate(
    d: &[u32],
    first: usize,
    left: u32,
    distinct: bool,
    mix: &mut [u32],
    out: &mut Vec<Vec<u32>>,
    stopped: &dyn Fn() -> bool,
) -> bool {
    if out.len() == MAX_MIXES || stopped() {
        return false;
    }
    if left == 0 {
        out.push(mix.to_vec());
        return out.len() < MAX_MIXES;
    }
    for i in first..d.len() {
        if mix[i] < d[i] {
            mix[i] += 1;
            let more = enumerate(
                d,
                i + usize::from(distinct),
                left - 1,
                distinct,
                mix,
                out,
                stopped,
            );
            mix[i] -= 1;
            if !more {
                return false;
            }
        }
    }
    true
}

pub(crate) fn all(order: &Order, limits: &Limits, stopped: &dyn Fn() -> bool) -> Vec<Vec<u32>> {
    let mut out = vec![];
    let mut mix = vec![0; order.demand.len()];
    for k in 1..=set_cap(order, limits) {
        if !enumerate(&order.demand, 0, k, false, &mut mix, &mut out, stopped) {
            break;
        }
    }
    out
}

/// Full start families for callers inspecting proportional mixes up to the search cap.
/// The coordinator limits the proportional family when building its job queue.
pub fn start_mixes(order: &Order, limits: &Limits) -> Vec<Vec<u32>> {
    start_families(order, limits, SETS, &|| false)
}

pub(crate) fn starts(order: &Order, limits: &Limits, stopped: &dyn Fn() -> bool) -> Vec<Vec<u32>> {
    start_families(order, limits, START_SETS, stopped)
}

fn start_families(
    order: &Order,
    limits: &Limits,
    proportional_cap: u32,
    stopped: &dyn Fn() -> bool,
) -> Vec<Vec<u32>> {
    let mut mixes = generate(order, limits, proportional_cap, stopped);
    // Preserve family and size order within a count, even for a partial round.
    mixes.sort_by_key(|mix| mix.iter().sum::<u32>());
    mixes
}

fn generate(
    order: &Order,
    limits: &Limits,
    proportional_cap: u32,
    stopped: &dyn Fn() -> bool,
) -> Vec<Vec<u32>> {
    let d = &order.demand;
    let cap = set_cap(order, limits);
    let mut out = vec![];
    let single = default_cap(order) == SINGLE_SETS;
    // Reserve chain steps before the combinations can exhaust MAX_MIXES.
    // Keep the old family order by moving only missing steps into the tail.
    let mut chain = vec![];
    if !single
        && !visit_steps(order, limits, |mix, _| {
            chain.push(mix);
            chain.len() < MAX_MIXES && !stopped()
        })
    {
        return chain;
    }
    let mut mix = vec![0; d.len()];
    'families: for k in 1..=cap {
        if single && k > 16 && k != SINGLE_SETS {
            continue;
        }
        if single || k <= START_SETS {
            for (i, &n) in d.iter().enumerate() {
                if stopped() || out.len() == MAX_MIXES {
                    break 'families;
                }
                if k <= n {
                    mix[i] = k;
                    out.push(mix.clone());
                    mix[i] = 0;
                }
            }
        }
        if !single && (2..=3).contains(&k) && !enumerate(d, 0, k, true, &mut mix, &mut out, stopped)
        {
            break;
        }
    }
    if single || stopped() {
        return out;
    }
    // A chain mix in the truncated suffix must survive too.
    let reserved: std::collections::HashSet<_> = chain.iter().collect();
    let mut room = MAX_MIXES - reserved.len();
    out.retain(|m| {
        if reserved.contains(m) {
            return true;
        }
        if room == 0 {
            return false;
        }
        room -= 1;
        true
    });
    let mut add = |mix: Vec<u32>| {
        if !out.contains(&mix) {
            out.push(mix);
        }
        out.len() < MAX_MIXES && !stopped()
    };
    for mix in chain {
        if !add(mix) {
            return out;
        }
    }
    let total = d.iter().map(|&x| u64::from(x)).sum::<u64>();
    for k in 3..=cap.min(proportional_cap) {
        if u64::from(k) > total || stopped() {
            break;
        }
        let scaled: Vec<_> = d.iter().map(|&n| u64::from(n) * u64::from(k)).collect();
        let mut mix: Vec<_> = scaled.iter().map(|v| (v / total) as u32).collect();
        let mut rank: Vec<_> = (0..d.len()).collect();
        rank.sort_by_key(|&i| std::cmp::Reverse(scaled[i] % total));
        for &i in &rank[..(k - mix.iter().sum::<u32>()) as usize] {
            mix[i] += 1;
        }
        if !add(mix) {
            break;
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_chain_steps_and_single_size_orders_start_above_four_sets() {
        let mut o = crate::parse_order(include_str!("../tests/fixtures/order1.json"))
            .unwrap()
            .0;
        let limits = Limits::default();
        o.demand = vec![12, 8, 6, 5, 4, 1];
        let starts = starts(&o, &limits, &|| false);
        let count = |m: &Vec<u32>| m.iter().sum::<u32>();
        assert!(starts.iter().map(count).is_sorted());
        assert_eq!(
            starts
                .into_iter()
                .filter(|m| count(m) > 4)
                .collect::<Vec<_>>(),
            [vec![1, 1, 1, 1, 1, 0], vec![1; 6]]
        );
        assert!(all(&o, &limits, &|| false).contains(&vec![5, 0, 0, 0, 0, 0]));
        o.demand = vec![24];
        assert!(super::starts(&o, &limits, &|| false).contains(&vec![24]));
    }

    #[test]
    fn exploration_is_bounded_and_smallest_first() {
        let mut o = crate::parse_order(include_str!("../tests/fixtures/order1.json"))
            .unwrap()
            .0;
        o.demand = vec![8; 12];
        let calls = std::cell::Cell::new(0);
        let partial = all(&o, &Limits::default(), &|| {
            calls.set(calls.get() + 1);
            calls.get() > 5
        });
        assert_eq!(partial.len(), 4);
        let mixes = all(&o, &Limits::default(), &|| false);
        assert_eq!(mixes.len(), 20_000);
        let counts: Vec<u32> = mixes.iter().map(|v| v.iter().sum()).collect();
        assert!(counts.is_sorted());
        assert_eq!(counts.iter().take_while(|&&n| n == 1).count(), 12);
        o.demand = vec![32];
        assert_eq!(
            all(&o, &Limits::default(), &|| false),
            (1..=24).map(|n| vec![n]).collect::<Vec<_>>()
        );
    }
}
