use crate::{Order, Plan, geom};

#[derive(Debug, PartialEq)]
pub struct Metrics {
    pub marker_count: usize,
    pub spread_count: usize,
    pub lengths_m: Vec<f64>,
    pub efficiencies_pct: Vec<f64>,
    pub fabric_m: f64,
    pub average_m: f64,
    /// Metres per product, indexed by Order::sizes.
    pub consumption_by_size_m: Vec<f64>,
    pub waste_m: f64,
    pub minutes: f64,
    pub overall_efficiency_pct: f64,
}

fn divide(n: f64, d: f64) -> f64 {
    if d > 0. { n / d } else { 0. }
}

pub fn metrics(order: &Order, plan: &Plan, minutes: f64) -> Metrics {
    let mut areas = vec![0.; order.sizes.len()];
    for p in &order.pieces {
        if let Some(area) = areas.get_mut(p.size) {
            *area += geom::area(&p.vertices) * f64::from(p.quantity);
        }
    }
    let mut fabric = 0.;
    let mut used = 0.;
    let mut by_size = vec![0.; areas.len()];
    let mut lengths_m = vec![];
    let mut efficiencies_pct = vec![];
    for line in &plan.lines {
        let length = line.marker.length;
        let plies: f64 = line.spreads.iter().copied().map(f64::from).sum();
        let shares = areas
            .iter()
            .zip(&line.marker.ratio)
            .map(|(a, &n)| a * f64::from(n));
        let area = shares.clone().sum::<f64>();
        for (total, share) in by_size.iter_mut().zip(shares) {
            *total += length * plies * divide(share, area);
        }
        fabric += length * plies;
        used += area * plies;
        lengths_m.push(length / 1000.);
        efficiencies_pct.push(divide(area * 100., length * order.width));
    }
    let products = order.demand.iter().copied().map(f64::from).sum();
    let fabric_m = fabric / 1000.;
    let consumption_by_size_m = by_size
        .into_iter()
        .zip(&order.demand)
        .map(|(mm, &n)| divide(mm / 1000., f64::from(n)))
        .collect();
    Metrics {
        marker_count: plan.lines.len(),
        spread_count: plan.lines.iter().map(|l| l.spreads.len()).sum(),
        lengths_m,
        efficiencies_pct,
        fabric_m,
        average_m: divide(fabric_m, products),
        consumption_by_size_m,
        waste_m: (fabric - divide(used, order.width)) / 1000.,
        minutes,
        overall_efficiency_pct: divide(used * 100., fabric * order.width),
    }
}
