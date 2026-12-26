use hpfn_planner::{master::*, mixes::*, *};
use std::collections::HashSet;

fn col(mix: &[u32], length: f64) -> Column {
    Column {
        mix: mix.to_vec(),
        length,
    }
}

#[test]
fn worked() {
    let d = [200, 200, 80];
    let c = [
        col(&[2, 2, 0], 1000.),
        col(&[0, 0, 1], 300.),
        col(&[1, 1, 1], 760.),
    ];
    let lp = solve_lp(&d, &c).unwrap();
    assert!((lp.value - 120800.).abs() < 1e-6);
    assert_eq!(lp.duals.len(), 3);
    assert!((lp.duals[0] + lp.duals[1] - 500.).abs() < 1e-6);
    assert!((lp.duals[2] - 260.).abs() < 1e-6);
    let result = solve_int(&d, &c).unwrap();
    assert_eq!(result.plies, [60, 0, 80]);
    assert_eq!(result.fabric, 120800.);
}

#[test]
fn timeout_backtracks_from_full_demand() {
    let c = [col(&[3], 300.), col(&[2], 220.)];
    assert!((solve_lp(&[4], &c).unwrap().value - 400.).abs() < 1e-6);
    let result = solve_int_with(
        &[4],
        &c,
        SolverOptions {
            seconds: 0.,
            ..Default::default()
        },
    )
    .unwrap();
    assert!(result.used_fallback);
    assert_eq!(result.plies, [0, 2]);
    assert_eq!(result.fabric, 440.);
}
#[test]
fn timeout_fills_residual() {
    let c = [col(&[3], 300.), col(&[1], 120.)];
    let result = solve_int_with(
        &[10],
        &c,
        SolverOptions {
            seconds: 0.,
            node_limit: 5,
        },
    )
    .unwrap();
    assert!(result.used_fallback);
    assert_eq!(result.plies, [3, 1]);
}

#[test]
fn impossible_and_ties() {
    assert!(matches!(solve_int(&[5], &[col(&[2], 12.)]), Err(NoCover)));
    let c = [
        col(&[1, 0], 10.),
        col(&[0, 1], 11.),
        col(&[1, 1], 21.0000005),
    ];
    assert_eq!(solve_int(&[1, 1], &c).unwrap().plies, [0, 0, 1]);
}

fn order(d: &[u32]) -> Order {
    let mut order = parse_order(include_str!("fixtures/order2.json")).unwrap().0;
    order.demand = d.to_vec();
    order.sizes.truncate(d.len());
    order.pieces.retain(|p| p.size < d.len());
    order
}
#[test]
fn starts_are_stable_by_set_count_including_proportional_mixes() {
    let mixes = start_mixes(&order(&[8, 4]), &Limits::default());
    let counts: Vec<u32> = mixes.iter().map(|m| m.iter().sum()).collect();
    assert!(counts.is_sorted(), "{mixes:?}");
    assert_eq!(
        &mixes[..8],
        &[
            vec![1, 0],
            vec![0, 1],
            vec![2, 0],
            vec![0, 2],
            vec![1, 1],
            vec![3, 0],
            vec![0, 3],
            vec![2, 1],
        ]
    );
}

#[test]
fn mix_families() {
    let o = order(&[200, 275, 250, 200]);
    for max_sets in [Some(1), Some(2), None] {
        let limits = Limits {
            max_sets,
            ..Default::default()
        };
        let m = start_mixes(&o, &limits);
        assert_eq!(m.len(), m.iter().collect::<HashSet<_>>().len());
        assert!(
            m.iter()
                .all(|v| v.iter().sum::<u32>() <= max_sets.unwrap_or(8))
        );
        for (mix, _) in tru_lui(&o, &limits) {
            assert!(m.contains(&mix));
        }
        match max_sets {
            Some(1) => assert_eq!(m.len(), 4),
            Some(2) => assert_eq!(m.len(), 14),
            _ => {
                for mix in [
                    [4, 0, 0, 0],
                    [1, 1, 0, 0],
                    [0, 1, 1, 1],
                    [1, 1, 1, 1],
                    [1, 2, 2, 1],
                    [2, 2, 2, 2],
                ] {
                    assert!(m.contains(&mix.to_vec()), "{mix:?}");
                }
            }
        }
    }
    let chain = tru_lui(
        &o,
        &Limits {
            max_sets: Some(2),
            ..Default::default()
        },
    );
    assert_eq!(
        chain,
        [
            (vec![1, 1, 0, 0], 200),
            (vec![0, 0, 1, 1], 200),
            (vec![0, 1, 1, 0], 50),
            (vec![0, 1, 0, 0], 25)
        ]
    );
    assert_eq!(
        start_mixes(&order(&[13]), &Limits::default()),
        (1..=13).map(|i| vec![i]).collect::<Vec<_>>()
    );
}

#[test]
fn random_exact_through_export() {
    use std::sync::atomic::AtomicBool;
    struct NoJobs;
    impl Nester for NoJobs {
        fn nest(&self, _: &Order, _: &NestRequest, _: &AtomicBool) -> Result<Marker, NestError> {
            unreachable!()
        }
    }
    let mut demands = vec![
        vec![7],
        vec![0, 2, 3, 5],
        vec![100003, 99991],
        vec![u32::MAX],
        vec![0, 0],
    ];
    let mut seed = 71u32;
    for _ in 0..20 {
        demands.push(
            (0..4)
                .map(|_| {
                    seed = seed.wrapping_mul(1664525).wrapping_add(1013904223);
                    seed % 41
                })
                .collect(),
        );
    }
    for d in demands {
        let o = order(&d);
        let limits = Limits::default();
        let library: Vec<_> = start_mixes(&o, &limits)
            .into_iter()
            .map(|mix| fallback::shelves(&o, Mode::Set, &mix))
            .collect();
        let cols: Vec<_> = library.iter().map(Column::from).collect();
        let sol = solve_int_with(
            &d,
            &cols,
            SolverOptions {
                seconds: 0.02,
                ..Default::default()
            },
        )
        .unwrap();
        let plan = sol.plan(&library, &limits);
        assert_eq!(
            check_export(&o, Mode::Set, &limits, &export(&o, &plan))
                .unwrap()
                .produced,
            d
        );
        let validate = |p: &PlanOptions| {
            for x in [Some(&p.a), p.b.as_ref(), p.c.as_ref()]
                .into_iter()
                .flatten()
            {
                let summary = check_export(&o, Mode::Set, &limits, &export(&o, &x.plan)).unwrap();
                assert_eq!(summary.produced, d);
                assert!(p.a.fabric <= x.fabric);
            }
        };
        let resumed = Search::resume(
            &o,
            Mode::Set,
            &limits,
            SearchOptions {
                solver: SolverOptions {
                    seconds: 0.05,
                    ..Default::default()
                },
                ..Default::default()
            },
            &NoJobs,
            &AtomicBool::new(true),
            Warm {
                library,
                best: None,
            },
            |u, _| {
                if let Update::Plan(p) = u {
                    validate(p);
                }
            },
        )
        .0
        .unwrap();
        validate(&resumed);
    }
}

#[test]
fn real_single_size_starts_and_limits() {
    let o = parse_order(include_str!("fixtures/dev3-105-pcs.json"))
        .unwrap()
        .0;
    for (cap, last, extra) in [
        (None, 16, true),
        (Some(23), 16, false),
        (Some(11), 11, false),
        (Some(0), 0, false),
    ] {
        let l = Limits {
            max_sets: cap,
            ..Default::default()
        };
        let expected: Vec<_> = (1..=last)
            .chain(extra.then_some(24))
            .map(|i| vec![i])
            .collect();
        assert_eq!(start_mixes(&o, &l), expected);
    }
    let many = order(&[8; 32]);
    assert!(
        start_mixes(&many, &Limits::default())
            .iter()
            .all(|v| v.iter().sum::<u32>() <= 8)
    );
}

#[test]
fn dfs_stops_at_deadline_even_with_a_large_node_limit() {
    let cols = vec![col(&[2], 1.); 10];
    let now = std::time::Instant::now();
    assert!(
        solve_int_with(
            &[9999],
            &cols,
            SolverOptions {
                seconds: 0.001,
                node_limit: 5_000_000
            }
        )
        .is_err()
    );
    assert!(now.elapsed().as_secs_f64() < 0.5);
}
