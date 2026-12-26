use hpfn_planner::*;

fn order() -> Order {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![8, 8];
    o
}

// Leave space on the left to give real, checkable layouts the desired costs.
fn layout(ratio: [u32; 2], length: f64) -> Marker {
    let mut m = fallback::shelves(&order(), Mode::One, &ratio);
    for p in &mut m.placed {
        p.tx += length - m.length;
    }
    m.length = length;
    m
}
fn choices(library: &[Marker], limits: Limits) -> PlanOptions {
    let o = order();
    let result = options::choose(&o, Mode::One, &limits, library).unwrap();
    for option in [Some(&result.a), result.b.as_ref(), result.c.as_ref()]
        .into_iter()
        .flatten()
    {
        assert!(result.a.fabric <= option.fabric + 1e-6);
        check_export(&o, Mode::One, &limits, &export(&o, &option.plan)).unwrap();
    }
    result
}

#[test]
fn nine_sizes_split_at_the_search_cap_or_lower_limit() {
    let mut o = order();
    o.sizes = (0..9).map(|i| format!("S{i}")).collect();
    o.pieces = (0..9)
        .map(|size| Piece {
            size,
            ..o.pieces[0].clone()
        })
        .collect();
    o.demand = vec![1; 9];
    for (max_sets, expected) in [
        (None, vec![8, 1]),
        (Some(10), vec![8, 1]),
        (Some(4), vec![4, 4, 1]),
    ] {
        let l = Limits {
            max_sets,
            ..Default::default()
        };
        let lib: Vec<_> = mixes::tru_lui(&o, &l)
            .into_iter()
            .map(|(mix, _)| fallback::shelves(&o, Mode::One, &mix))
            .collect();
        let c = options::choose(&o, Mode::One, &l, &lib).unwrap().c.unwrap();
        assert!(c.reference);
        assert_eq!(
            c.plan
                .lines
                .iter()
                .map(|l| l.marker.ratio.iter().sum::<u32>())
                .collect::<Vec<_>>(),
            expected
        );
        check_export(&o, Mode::One, &l, &export(&o, &c.plan)).unwrap();
    }
}

#[test]
fn three_covers_can_require_the_same_marker() {
    // 5 = 5 singles = 3 singles + 1 double = 1 single + 2 doubles.
    let mut o = order();
    o.demand = vec![5, 0];
    let lib = [layout([1, 0], 100.), layout([2, 0], 150.)];
    let p = options::choose(&o, Mode::One, &Limits::default(), &lib).unwrap();
    let mut costs = [p.a.fabric, p.b.unwrap().fabric, p.c.unwrap().fabric];
    assert_eq!(costs[0], 400.);
    costs.sort_by(f64::total_cmp);
    assert_eq!(costs, [400., 450., 500.]);
}

#[test]
fn multiplicity_exclusions_work_without_singletons() {
    let mut o = order();
    o.demand = vec![14, 0];
    let lib = [layout([2, 0], 100.), layout([3, 0], 160.)];
    // Exact counts (7,0), (4,2), (1,4) all require the double.
    // The middle cover uses neither mix to capacity.
    let p = options::choose(&o, Mode::One, &Limits::default(), &lib).unwrap();
    assert_eq!(p.a.fabric, 700.);
    assert_eq!(p.b.unwrap().fabric, 720.);
    assert_eq!(p.c.unwrap().fabric, 740.);
}

#[test]
fn reported_length_cannot_displace_a_shorter_layout() {
    let mut o = order();
    o.demand = vec![1, 1];
    let mut misleading = layout([1, 1], 124.0000006);
    misleading.length = 123.9999998;
    let good = layout([1, 1], 124.);
    for lib in [
        vec![good.clone(), misleading.clone()],
        vec![misleading, good],
    ] {
        let p = options::choose(&o, Mode::One, &Limits::default(), &lib).unwrap();
        assert_eq!(p.a.fabric, 124.);
        assert_eq!(p.a.plan.lines[0].marker.length, 124.);
    }
}

#[test]
fn resumed_option_competes_on_measured_length() {
    use std::sync::atomic::AtomicBool;

    struct Stopped;
    impl Nester for Stopped {
        fn nest(&self, _: &Order, _: &NestRequest, _: &AtomicBool) -> Result<Marker, NestError> {
            unreachable!()
        }
    }

    let mut o = order();
    o.demand = vec![1, 1];
    let limits = Limits::default();
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let mut good = layout([1, 1], 124.);
        good.mode = mode;
        let mut saved = layout([1, 1], 124.0000006);
        saved.mode = mode;
        saved.length = 123.9999998;
        check_marker(&o, &saved, &limits).unwrap();
        let plan = Plan {
            lines: vec![Line {
                marker: saved,
                spreads: vec![1],
            }],
        };
        check_export(&o, mode, &limits, &export(&o, &plan)).unwrap();
        let warm = Warm {
            library: vec![good.clone()],
            best: Some(PlanOptions {
                a: PlanOption::new(plan),
                b: None,
                c: None,
                proposed: limits,
            }),
        };
        let (result, _) = Search::resume(
            &o,
            mode,
            &limits,
            SearchOptions::default(),
            &Stopped,
            &AtomicBool::new(true),
            warm,
            |_, _| {},
        );
        let a = result.unwrap().a;
        assert_eq!(a.fabric, 124.);
        assert_eq!(a.plan.lines[0].marker.placed, good.placed);
    }
}

#[test]
fn replacement_omits_the_lowest_total_metres_first() {
    let mut o = order();
    o.demand = vec![4, 2];
    // S costs 240 in total, M costs 200. Omitting S would be cheaper
    // but the first feasible omission is M. No [1,1] chain exists.
    let lib = [
        layout([1, 0], 60.),
        layout([0, 1], 100.),
        layout([2, 0], 125.),
        layout([0, 2], 230.),
    ];
    let p = options::choose(&o, Mode::One, &Limits::default(), &lib).unwrap();
    assert_eq!(p.a.fabric, 440.);
    assert_eq!(p.b.unwrap().fabric, 470.);
    assert_eq!(p.c.unwrap().fabric, 475.);
}

#[test]
fn replacement_moves_past_an_indispensable_mix() {
    let mut o = order();
    o.demand = vec![1, 4];
    let lib = [
        layout([1, 0], 60.),
        layout([0, 1], 100.),
        layout([0, 2], 210.),
    ];
    let p = options::choose(&o, Mode::One, &Limits::default(), &lib).unwrap();
    assert_eq!(p.a.fabric, 460.);
    assert_eq!(p.b.unwrap().fabric, 480.);
    assert_eq!(p.c.unwrap().fabric, 470.);
}

#[test]
fn one_item_has_only_the_reference_cover() {
    let mut o = order();
    o.demand = vec![1, 0];
    let p = options::choose(&o, Mode::One, &Limits::default(), &[layout([1, 0], 65.)]).unwrap();
    assert_eq!(p.b.unwrap().same_as, Some(OptionId::A));
    let c = p.c.unwrap();
    assert!(c.reference);
    assert_eq!(c.same_as, Some(OptionId::A));
}

#[test]
fn fewer_then_spreads_and_proposals() {
    let lib = [
        layout([1, 0], 100.),
        layout([0, 1], 100.),
        layout([1, 1], 200.5),
        layout([2, 2], 402.),
    ];
    let l = Limits {
        max_plies: Some(4),
        ..Default::default()
    };
    let p = choices(&lib, l);
    assert_eq!(p.a.fabric, 1600.);
    assert_eq!(p.b.unwrap().fabric, 1608.);
    assert_eq!(p.c.unwrap().fabric, 1604.);
    assert_eq!(
        p.proposed,
        Limits {
            max_plies: Some(4),
            max_sets: Some(1),
            table_len: Some(100.)
        }
    );
}
#[test]
fn above_half_percent_uses_half_sets() {
    let lib = [
        layout([1, 0], 100.),
        layout([0, 1], 100.),
        layout([1, 1], 201.01),
    ];
    let l = Limits {
        max_sets: Some(2),
        max_plies: Some(100),
        table_len: Some(250.),
    };
    let p = choices(&lib, l);
    let b = p.b.unwrap();
    assert_eq!(b.same_as, None);
    assert_eq!(b.fabric, 201.01 * 8.);
    assert_eq!(p.proposed, l);
    assert_eq!(p.c.unwrap().same_as, None);
}
#[test]
fn fewer_markers_may_cost_up_to_three_percent() {
    let limits = Limits {
        max_sets: Some(2),
        ..Default::default()
    };
    let library = |pair| {
        [
            layout([1, 0], 100.),
            layout([0, 1], 100.),
            layout([2, 0], 200.1),
            layout([1, 1], pair),
        ]
    };
    let p = choices(&library(205.9), limits);
    let b = p.b.unwrap();
    assert_eq!(p.a.plan.lines.len(), 2);
    assert_eq!(b.plan.lines.len(), 1);
    assert_eq!(b.fabric, 205.9 * 8.);
    let p = choices(&library(206.1), limits);
    assert_eq!(p.b.unwrap().plan.lines.len(), 2);
}
#[test]
fn half_sets_and_missing_chain() {
    let lib = [
        layout([1, 0], 100.),
        layout([0, 1], 100.),
        layout([2, 2], 301.),
    ];
    let p = choices(
        &lib,
        Limits {
            max_sets: Some(4),
            ..Default::default()
        },
    );
    assert_eq!(p.a.fabric, 1204.);
    assert_eq!(p.b.unwrap().fabric, 1600.);
    let c = p.c.unwrap();
    assert!(!c.reference);
    assert_eq!(c.fabric, 3. * 301. + 400.);
    let p = choices(
        &lib[2..],
        Limits {
            max_sets: Some(4),
            ..Default::default()
        },
    );
    assert!(p.b.is_none());
    assert!(p.c.is_none());
    assert_eq!(
        p.proposed,
        Limits {
            max_sets: Some(4),
            max_plies: Some(4),
            table_len: Some(310.)
        }
    );
}
#[test]
fn identical_and_split_chain() {
    let lib = [
        layout([1, 0], 100.),
        layout([0, 1], 100.),
        layout([1, 1], 190.),
    ];
    for cap in [None, Some(1)] {
        let p = choices(
            &lib,
            Limits {
                max_sets: cap,
                ..Default::default()
            },
        );
        let c = p.c.unwrap();
        let b = p.b.unwrap();
        if cap.is_some() {
            assert!(c.reference);
            assert_eq!(c.same_as, Some(OptionId::A));
            assert_eq!(b.same_as, Some(OptionId::A));
        } else {
            assert!(!c.reference);
            assert_eq!(b.fabric, 1600.);
            assert_eq!(c.fabric, 1530.);
        }
    }
}

#[test]
fn b_and_c_same_as_each_other() {
    let lib = [
        layout([1, 0], 100.),
        layout([0, 1], 100.),
        layout([1, 1], 201.),
    ];
    let p = choices(&lib, Limits::default());
    assert_eq!(p.a.fabric, 1600.);
    assert_eq!(p.b.unwrap().fabric, 1608.);
    let c = p.c.unwrap();
    assert_eq!(c.same_as, None);
    assert!(!c.reference);
    assert_eq!(c.fabric, 1601.);
}

#[test]
fn c_merges_nonadjacent_steps_in_first_use_order_and_reports_plies_per_mix() {
    let mut o = order();
    o.demand = vec![5, 2];
    let l = Limits {
        max_sets: Some(1),
        ..Default::default()
    };
    let lib = [layout([0, 1], 100.), layout([1, 0], 100.)];
    let c = options::choose(&o, Mode::One, &l, &lib).unwrap().c.unwrap();
    // Steps S(2), M(2), S(3) export as two markers, with both S spreads in order.
    assert_eq!(c.plan.lines.len(), 2);
    assert_eq!(c.plan.lines[0].marker.ratio, [1, 0]);
    assert_eq!(c.plan.lines[0].spreads, [2, 3]);
    assert_eq!(c.plan.lines[1].marker.ratio, [0, 1]);
    assert_eq!(c.plan.lines[1].spreads, [2]);
    assert_eq!(c.same_as, Some(OptionId::A));
    assert!(c.reference);
    check_export(&o, Mode::One, &l, &export(&o, &c.plan)).unwrap();
}
