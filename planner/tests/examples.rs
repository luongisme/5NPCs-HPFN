use hpfn_planner::*;
use serde_json::{Value, json};

const FIRST: &str = include_str!("fixtures/example1.json");
const SECOND: &str = include_str!("fixtures/example2.json");

fn order(n: usize) -> Order {
    parse_order(
        [
            include_str!("fixtures/order1.json"),
            include_str!("fixtures/order2.json"),
        ][n - 1],
    )
    .unwrap()
    .0
}

fn close(actual: &[f64], expected: &[f64]) {
    assert_eq!(actual.len(), expected.len());
    for (a, b) in actual.iter().zip(expected) {
        assert!((a - b).abs() < 1e-12, "{a} != {b}");
    }
}

fn worked(n: usize, text: &str, ratios: &[&[u32]], plies: &[u32]) -> Metrics {
    let order = order(n);
    let s = check_export(&order, Mode::Set, &Limits::default(), text).unwrap();
    assert_eq!(s.produced, order.demand);
    assert_eq!(s.plan.lines.len(), ratios.len());
    for (i, line) in s.plan.lines.iter().enumerate() {
        assert_eq!(line.marker.ratio, ratios[i]);
        assert_eq!(line.spreads, [plies[i]]);
        check_marker(&order, &line.marker, &Limits::default()).unwrap();
    }
    let output = export(&order, &s.plan);
    assert_eq!(output, text);
    check_export(&order, Mode::Set, &Limits::default(), &output).unwrap();
    let m = metrics(&order, &s.plan, 2.5);
    assert_eq!(
        (m.marker_count, m.spread_count, m.minutes),
        (ratios.len(), plies.len(), 2.5)
    );
    m
}

#[test]
fn example_one() {
    let m = worked(1, FIRST, &[&[2, 1]], &[30]);
    close(&m.lengths_m, &[0.184]);
    close(&m.efficiencies_pct, &[5.426086956521739]);
    close(
        &m.consumption_by_size_m,
        &[0.05897435897435898, 0.06605128205128205],
    );
    close(
        &[m.fabric_m, m.average_m, m.waste_m, m.overall_efficiency_pct],
        &[5.52, 0.06133333333333333, 5.22048, 5.426086956521739],
    );
}

#[test]
fn resume_immediately_from_the_official_example() {
    use std::sync::atomic::AtomicBool;
    struct NoJobs;
    impl Nester for NoJobs {
        fn nest(&self, _: &Order, _: &NestRequest, _: &AtomicBool) -> Result<Marker, NestError> {
            unreachable!()
        }
    }
    let o = order(1);
    let limits = Limits::default();
    let original = check_export(&o, Mode::Set, &limits, FIRST).unwrap();
    let warm = original.plan.lines.into_iter().map(|l| l.marker).collect();
    let mut published = vec![];
    let result = Search::resume(
        &o,
        Mode::Set,
        &limits,
        SearchOptions::default(),
        &NoJobs,
        &AtomicBool::new(true),
        Warm {
            library: warm,
            best: None,
        },
        |u, lib| {
            if let Update::Plan(p) = u {
                assert!(lib.iter().any(|m| m.ratio == [2, 1]));
                check_export(&o, Mode::Set, &limits, &export(&o, &p.a.plan)).unwrap();
                published.push(p.a.fabric);
            }
        },
    )
    .0
    .unwrap();
    // The shelved chain needs 30 x 64 + 30 x 60 mm, less than the example's
    // 5520. The example's own mix must stay available as another option.
    assert_eq!(published, [3720.]);
    assert!(options::is_chain(&o, &limits, &result.a.plan));
    let example = [result.b, result.c].into_iter().flatten().any(|p| {
        p.fabric == 5520. && p.plan.lines.len() == 1 && p.plan.lines[0].marker.ratio == [2, 1]
    });
    assert!(example);
}

#[test]
fn example_two() {
    assert_eq!(order(2).demand.iter().sum::<u32>(), 925);
    let m = worked(
        2,
        SECOND,
        &[&[2, 2, 2, 2], &[1, 1, 1, 1], &[0, 1, 1, 0], &[0, 1, 0, 0]],
        &[80, 40, 50, 25],
    );
    close(&m.lengths_m, &[0.072, 0.072, 0.068, 0.064]);
    close(
        &m.efficiencies_pct,
        &[42.1925925925926, 21.0962962962963, 11.137254901960786, 5.6],
    );
    close(
        &m.consumption_by_size_m,
        &[
            0.009101123595505618,
            0.019082420981455638,
            0.016240797594556104,
            0.012559550561797753,
        ],
    );
    close(
        &[m.fabric_m, m.average_m, m.waste_m, m.overall_efficiency_pct],
        &[
            13.64,
            0.014745945945945946,
            10.133866666666666,
            25.70478983382209,
        ],
    );
}

fn first() -> Value {
    serde_json::from_str(FIRST).unwrap()
}
fn errors(v: Value, mode: Mode, l: Limits) -> Vec<Problem> {
    check_export(&order(1), mode, &l, &v.to_string()).unwrap_err()
}
macro_rules! corrupt {
    ($name:ident, $v:ident, $change:expr, $problem:pat) => {
        #[test]
        fn $name() {
            let mut $v = first();
            $change;
            let e = errors($v, Mode::Set, Limits::default());
            assert!(e.iter().any(|p| matches!(p, $problem)), "{e:?}");
        }
    };
}
corrupt!(
    overlap,
    v,
    v["placements"][1]["vertices"] = json!([[119, 80], [59, 80], [59, 0], [119, 0]]),
    Problem::Overlap { .. }
);
corrupt!(
    outside,
    v,
    v["placements"][0]["vertices"] = json!([[-1, 0], [59, 0], [59, 80], [-1, 80]]),
    Problem::Outside { .. }
);
corrupt!(
    mirror,
    v,
    v["placements"][0]["vertices"] = json!([[60, 0], [0, 0], [0, 80], [60, 80]]),
    Problem::Shape { .. }
);
corrupt!(
    wrong_order,
    v,
    v["placements"][0]["vertices"]
        .as_array_mut()
        .unwrap()
        .rotate_left(1),
    Problem::Shape { .. }
);
corrupt!(
    changed,
    v,
    v["placements"][0]["vertices"][1][0] = json!(59.98),
    Problem::Shape { .. }
);
corrupt!(
    vertex_count,
    v,
    v["placements"][0]["vertices"].as_array_mut().unwrap().pop(),
    Problem::Shape { .. }
);
corrupt!(
    missing,
    v,
    v["placements"].as_array_mut().unwrap().remove(1),
    Problem::Set { .. }
);
corrupt!(
    duplicate,
    v,
    {
        let p = v["placements"][0].clone();
        v["placements"].as_array_mut().unwrap().push(p)
    },
    Problem::Surplus { .. }
);
corrupt!(
    wrong_id,
    v,
    v["placements"][0]["piece_id"] = json!("R2"),
    Problem::UnknownPiece { .. }
);
corrupt!(
    wrong_size,
    v,
    v["placements"][0]["size"] = json!("XX"),
    Problem::UnknownPiece { .. }
);
corrupt!(
    wrong_marker,
    v,
    v["placements"][0]["marker_id"] = json!(4),
    Problem::MarkerId { .. }
);
corrupt!(
    duplicate_marker,
    v,
    v["markers"]
        .as_array_mut()
        .unwrap()
        .push(json!({"marker_id":1,"spreads":[1]})),
    Problem::MarkerId { .. }
);
corrupt!(
    zero_spread,
    v,
    v["markers"][0]["spreads"] = json!([0, 30]),
    Problem::Spreads { .. }
);
corrupt!(
    empty_spreads,
    v,
    v["markers"][0]["spreads"] = json!([]),
    Problem::Spreads { .. }
);
corrupt!(
    set_order,
    v,
    {
        v["placements"][0]["set_id"] = json!(3);
        v["placements"][2]["set_id"] = json!(1)
    },
    Problem::Set { .. }
);
corrupt!(
    mixed_sizes,
    v,
    v["placements"][2]["set_id"] = json!(1),
    Problem::Set { .. }
);
corrupt!(
    overlap_in_text_only,
    v,
    v["placements"][0]["vertices"][1][0] = json!(60.005),
    Problem::Overlap { .. }
);
corrupt!(
    outside_in_text_only,
    v,
    v["placements"][0]["vertices"][3][0] = json!(-0.005),
    Problem::Outside { .. }
);

#[test]
fn wrong_mode() {
    assert!(
        errors(first(), Mode::One, Limits::default())
            .iter()
            .any(|p| matches!(p, Problem::Direction { .. }))
    );
}

#[test]
fn exact_demand() {
    for n in [24, 26] {
        let mut v: Value = serde_json::from_str(SECOND).unwrap();
        v["markers"][3]["spreads"] = json!([n]);
        let e = check_export(&order(2), Mode::Set, &Limits::default(), &v.to_string()).unwrap_err();
        assert!(
            matches!(&e[..],[Problem::Demand{size,expected:275,actual}] if size=="M" && *actual==250+n)
        );
    }
}

#[test]
fn export_limits() {
    let l = Limits {
        max_plies: Some(30),
        max_sets: Some(3),
        table_len: Some(184.),
    };
    check_export(&order(1), Mode::Set, &l, FIRST).unwrap();
    assert!(matches!(
        errors(
            first(),
            Mode::Set,
            Limits {
                max_plies: Some(29),
                ..l
            }
        )[0],
        Problem::Spreads { .. }
    ));
    assert!(matches!(
        errors(
            first(),
            Mode::Set,
            Limits {
                max_sets: Some(2),
                ..l
            }
        )[0],
        Problem::TooManySets { .. }
    ));
    assert!(matches!(
        errors(
            first(),
            Mode::Set,
            Limits {
                table_len: Some(183.999),
                ..l
            }
        )[0],
        Problem::TooLong { .. }
    ));
    let mut v = first();
    v["markers"][0]["spreads"] = json!([16, 14]);
    let o = order(1);
    let s = check_export(
        &o,
        Mode::Set,
        &Limits {
            max_plies: Some(16),
            ..l
        },
        &v.to_string(),
    )
    .unwrap();
    let m = metrics(&o, &s.plan, 0.);
    assert_eq!(m.spread_count, 2);
    close(&[m.fabric_m], &[5.52]);
}

#[test]
fn vertex_tolerance() {
    for (x, valid) in [(59.99, true), (59.989999, false)] {
        let mut v = first();
        // Balance the errors to keep the inferred pose on the fabric border.
        v["placements"][0]["vertices"][0][0] = json!(60. - x);
        v["placements"][0]["vertices"][1][0] = json!(x);
        assert_eq!(
            check_export(&order(1), Mode::Set, &Limits::default(), &v.to_string()).is_ok(),
            valid
        );
    }
}

#[test]
fn balanced_spreads() {
    assert_eq!(spreads(130, Some(50)), [44, 43, 43]);
    assert_eq!(spreads(130, None), [130]);
    assert_eq!(spreads(100, Some(50)), [50, 50]);
    assert_eq!(spreads(1, Some(10)), [1]);
    assert!(spreads(0, None).is_empty());
    assert!(spreads(4, Some(0)).is_empty());
}

#[test]
fn malformed_export() {
    let mut v = first();
    v["markers"][0] = json!([1, [30]]);
    for text in ["{}", "not json", &v.to_string()] {
        assert!(
            check_export(&order(1), Mode::Set, &Limits::default(), text).is_err(),
            "{text}"
        );
    }
}

corrupt!(
    reconstructed_overlap,
    v,
    v["placements"][0]["vertices"][0] = json!([0.005, 0]),
    Problem::Overlap { .. }
);

#[test]
fn mean_translation() {
    let mut v = first();
    v["placements"][0]["vertices"][2][1] = json!(80.008);
    let s = check_export(&order(1), Mode::Set, &Limits::default(), &v.to_string()).unwrap();
    close(&[s.plan.lines[0].marker.placed[0].ty], &[0.002]);
}

#[test]
fn vietnamese_json_error() {
    let e = check_export(&order(1), Mode::Set, &Limits::default(), "[]").unwrap_err();
    assert_eq!(
        e,
        [Problem::Json("Cần đối tượng JSON có tên trường".into())]
    );
}

corrupt!(
    reconstructed_border,
    v,
    v["placements"][0]["vertices"][1][0] = json!(59.99),
    Problem::Outside { .. }
);
corrupt!(
    reconstructed_length,
    v,
    v["placements"][2]["vertices"][1][0] = json!(184.008),
    Problem::Length { .. }
);
