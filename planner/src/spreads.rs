/// Largest spreads first. Zero plies or a zero capacity gives no spreads.
pub fn spreads(plies: u32, max_plies: Option<u32>) -> Vec<u32> {
    let limit = max_plies.unwrap_or(plies);
    if plies == 0 || limit == 0 {
        return Vec::new();
    }
    let count = plies.div_ceil(limit);
    let base = plies / count;
    let extra = plies % count;
    (0..count).map(|i| base + u32::from(i < extra)).collect()
}
