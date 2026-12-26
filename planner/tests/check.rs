use hpfn_planner::*;
use serde_json::{Value, json};

fn pair() -> (Order, Marker) {
    let order = parse_order(include_str!("fixtures/quantity.json"))
        .unwrap()
        .0;
    let placed = (0..2)
        .map(|copy| Placed {
            key: Key {
                set: 1,
                piece: 0,
                copy,
            },
            rot: Rot::R0,
            tx: 10. * copy as f64,
            ty: 0.,
            locked: false,
        })
        .collect();
    (
        order,
        Marker {
            ratio: vec![1],
            mode: Mode::Set,
            length: 20.,
            placed,
        },
    )
}

fn plan(m: &Marker) -> Plan {
    Plan {
        lines: vec![Line {
            marker: m.clone(),
            spreads: vec![1],
        }],
    }
}

fn both(o: &Order, m: &Marker, l: &Limits, ok: bool) {
    let a = check_marker(o, m, l);
    let b = check_export(o, m.mode, l, &export(o, &plan(m)));
    assert_eq!(a.is_ok(), ok, "{a:?}");
    assert_eq!(b.is_ok(), ok, "{b:?}");
}

#[test]
fn copies() {
    let (o, mut m) = pair();
    let l = Limits::default();
    both(&o, &m, &l, true);
    let metrics = metrics(&o, &plan(&m), 2.5);
    assert_eq!(metrics.efficiencies_pct, [100.]);
    assert_eq!(metrics.waste_m, 0.);
    let mut p = m.placed.pop().unwrap();
    m.length = 10.;
    both(&o, &m, &l, false);
    m.placed.push(p);
    p.key.copy = 2;
    p.tx = 20.;
    m.placed.push(p);
    m.length = 30.;
    both(&o, &m, &l, false);
    m.placed.pop();
    m.length = 20.;
    m.placed[1].key.copy = 0;
    assert!(check_marker(&o, &m, &l).is_err());
}

#[test]
fn angles() {
    let (mut o, mut m) = pair();
    let l = Limits::default();
    m.placed[1].rot = Rot::R180;
    m.placed[1].tx = 20.;
    m.placed[1].ty = 10.;
    for mode in [Mode::Set, Mode::Free, Mode::One] {
        m.mode = mode;
        o.pieces[0].angle = None;
        both(&o, &m, &l, mode == Mode::Free);
        o.pieces[0].angle = Some(Rot::R0);
        both(&o, &m, &l, false);
        let (_, mut straight) = pair();
        straight.mode = mode;
        o.pieces[0].angle = Some(Rot::R180);
        both(&o, &straight, &l, mode != Mode::Free);
    }
}

#[test]
fn limits_and_length() {
    let (mut o, mut m) = pair();
    o.table_len = Some(1.);
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        m.mode = mode;
        both(&o, &m, &Limits::default(), true);
        for (len, ok) in [(20., true), (19.999999, true), (19.999998, false)] {
            both(
                &o,
                &m,
                &Limits {
                    table_len: Some(len),
                    max_sets: Some(1),
                    ..Default::default()
                },
                ok,
            );
        }
        both(
            &o,
            &m,
            &Limits {
                max_sets: Some(0),
                ..Default::default()
            },
            false,
        );
    }
    for (len, ok) in [
        (20.000001, true),
        (20.000002, false),
        (19.999998, false),
        (f64::NAN, false),
    ] {
        m.length = len;
        assert_eq!(check_marker(&o, &m, &Limits::default()).is_ok(), ok);
    }
}

#[test]
fn table_margins_apply_to_each_edge_of_a_single_piece() {
    let (mut o, mut m) = pair();
    o.pieces[0].quantity = 1;
    m.placed.truncate(1);
    let limits = Limits {
        table_len: Some(10.),
        ..Default::default()
    };
    for (extent, tx, fits) in [
        (10.0000015, -0.00000075, true),
        (10.0000015, 0., false),
        (10.0000018, 0., false),
    ] {
        o.pieces[0].vertices = rect(0., 0., extent, 10.);
        m.placed[0].tx = tx;
        m.length = tx + extent;
        both(&o, &m, &Limits::default(), true);
        both(&o, &m, &limits, fits);
    }
}

#[test]
fn bounds() {
    for (d, ok) in [(0., true), (0.000001, true), (0.000002, false)] {
        let (o, mut m) = pair();
        let l = Limits::default();
        m.placed[0].tx = -d;
        both(&o, &m, &l, ok);
        m.placed[0].tx = 0.;
        m.placed[0].ty = -d;
        both(&o, &m, &l, ok);
        m.placed[0].ty = d;
        both(&o, &m, &l, ok);
    }
}

#[test]
fn invalid_keys_and_poses() {
    let (o, m) = pair();
    let l = Limits::default();
    for key in [
        Key {
            set: 0,
            piece: 0,
            copy: 0,
        },
        Key {
            set: 2,
            piece: 0,
            copy: 0,
        },
        Key {
            set: 1,
            piece: 1,
            copy: 0,
        },
    ] {
        let mut bad = m.clone();
        bad.placed[0].key = key;
        assert!(check_marker(&o, &bad, &l).is_err());
    }
    for ratio in [vec![], vec![0], vec![u32::MAX]] {
        let mut bad = m.clone();
        bad.ratio = ratio;
        assert!(check_marker(&o, &bad, &l).is_err());
    }
    let mut bad = m;
    bad.placed[0].ty = f64::INFINITY;
    both(&o, &bad, &l, false);
}

#[test]
fn six_decimals() {
    let (o, mut m) = pair();
    m.placed[1].tx = 10.123456789;
    m.length = 20.123456789;
    let text = export(&o, &plan(&m));
    let v: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v["placements"][1]["vertices"][1], json!([20.123457, 0]));
    check_export(&o, Mode::Set, &Limits::default(), &text).unwrap();
}

type Ring = Vec<[f64; 2]>;
fn rect(x: f64, y: f64, w: f64, h: f64) -> Ring {
    vec![[x, y], [x + w, y], [x + w, y + h], [x, y + h]]
}
fn square() -> Ring {
    rect(0., 0., 10., 10.)
}
fn overlap(a: Ring, b: Ring, want: bool) {
    let (mut o, mut m) = pair();
    o.width = 30.;
    o.pieces[0].quantity = 1;
    o.pieces[0].vertices = a;
    let mut second = o.pieces[0].clone();
    second.id = "B".into();
    second.vertices = b;
    o.pieces.push(second);
    m.placed[1].key = Key {
        set: 1,
        piece: 1,
        copy: 0,
    };
    m.placed[1].tx = 0.;
    m.length = o
        .pieces
        .iter()
        .flat_map(|p| &p.vertices)
        .map(|p| p[0])
        .fold(0., f64::max);
    let r = check_marker(&o, &m, &Limits::default());
    if want {
        assert!(
            matches!(
                r.as_ref().unwrap_err().as_slice(),
                [Problem::Overlap { .. }]
            ),
            "{r:?}"
        )
    } else {
        r.unwrap()
    }
}

#[test]
fn touching() {
    overlap(square(), rect(10., 0., 10., 10.), false)
}
#[test]
fn noise() {
    overlap(square(), rect(10. - 1e-9, 0., 10., 10.), false)
}
#[test]
fn threshold() {
    overlap(square(), rect(10. - 1e-6, 0., 10., 10.), false)
}
#[test]
fn above_threshold() {
    overlap(square(), rect(10. - 1.001e-6, 0., 10., 10.), true)
}
#[test]
fn penetration() {
    overlap(square(), rect(9.999, 0., 10., 10.), true)
}
#[test]
fn identical() {
    overlap(square(), square(), true)
}
#[test]
fn collinear() {
    overlap(square(), rect(5., 0., 10., 10.), true)
}
#[test]
fn plus() {
    overlap(rect(4., 0., 2., 10.), rect(0., 4., 10., 2.), true)
}
#[test]
fn contained() {
    overlap(square(), rect(1., 2., 3., 4.), true)
}
#[test]
fn notch() {
    overlap(
        vec![
            [0., 0.],
            [10., 0.],
            [10., 10.],
            [8., 10.],
            [8., 2.],
            [2., 2.],
            [2., 10.],
            [0., 10.],
        ],
        rect(2., 2., 6., 6.),
        false,
    )
}
#[test]
fn vertex_touch() {
    overlap(square(), vec![[5., 10.], [8., 13.], [2., 13.]], false)
}

#[test]
#[ignore = "requires the local data/final data"]
fn supplied_datasets() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../data/final");
    let mut checked = 0;
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_none_or(|s| s != "json") {
            continue;
        }
        let (o, _) = parse_order(&std::fs::read_to_string(&path).unwrap())
            .unwrap_or_else(|e| panic!("{path:?}: {e}"));
        let mut lines = vec![];
        for (size, &demand) in o.demand.iter().enumerate() {
            let mut ratio = vec![0; o.sizes.len()];
            ratio[size] = 1;
            let mut placed = vec![];
            let mut length = 0.;
            for (piece, p) in o.pieces.iter().enumerate().filter(|(_, p)| p.size == size) {
                let min_x = p
                    .vertices
                    .iter()
                    .map(|v| v[0])
                    .fold(f64::INFINITY, f64::min);
                let max_x = p
                    .vertices
                    .iter()
                    .map(|v| v[0])
                    .fold(f64::NEG_INFINITY, f64::max);
                let min_y = p
                    .vertices
                    .iter()
                    .map(|v| v[1])
                    .fold(f64::INFINITY, f64::min);
                for copy in 0..p.quantity {
                    let tx = length + 1. - min_x;
                    length = tx + max_x;
                    placed.push(Placed {
                        key: Key {
                            set: 1,
                            piece,
                            copy,
                        },
                        rot: Rot::R0,
                        tx,
                        ty: -min_y,
                        locked: false,
                    });
                }
            }
            let marker = Marker {
                mode: Mode::Set,
                ratio,
                length,
                placed,
            };
            check_marker(&o, &marker, &Limits::default())
                .unwrap_or_else(|e| panic!("{path:?}: {e:?}"));
            lines.push(Line {
                marker,
                spreads: vec![demand],
            });
        }
        let text = export(&o, &Plan { lines });
        check_export(&o, Mode::Set, &Limits::default(), &text)
            .unwrap_or_else(|e| panic!("{path:?}: {e:?}"));
        checked += 1;
    }
    assert!(checked > 0);
    println!("{checked} datasets parsed and round-tripped");
}

#[test]
fn tiny_rotation_and_mirror() {
    let (mut o, mut m) = pair();
    o.pieces[0].vertices = rect(0., 0., 0.004, 0.004);
    o.pieces[0].quantity = 1;
    m.placed.truncate(1);
    m.placed[0].rot = Rot::R180;
    m.placed[0].tx = 0.004;
    m.placed[0].ty = 0.004;
    m.length = 0.004;
    m.mode = Mode::One;
    both(&o, &m, &Limits::default(), false);
    m.mode = Mode::Free;
    o.pieces[0].angle = Some(Rot::R180);
    both(&o, &m, &Limits::default(), false);
    let mut v: Value = serde_json::from_str(&export(&o, &plan(&m))).unwrap();
    v["placements"][0]["vertices"]
        .as_array_mut()
        .unwrap()
        .reverse();
    assert!(check_export(&o, Mode::Set, &Limits::default(), &v.to_string()).is_err());
}

#[test]
fn export_rejects_an_undersized_order_piece() {
    let (mut o, m) = pair();
    o.pieces[0].vertices = rect(0., 0., 10., 0.9);
    assert!(check_export(&o, m.mode, &Limits::default(), &export(&o, &plan(&m))).is_err());
}

#[test]
fn clean_only_for_geometry() {
    for vertices in [
        json!([[0, 0], [10, 0], [10, 0], [10, 10], [0, 10]]),
        json!([[0, 0], [10, 0], [10, 10], [5, 10], [5, 4], [5, 10], [0, 10]]),
    ] {
        let mut v: Value = serde_json::from_str(include_str!("fixtures/quantity.json")).unwrap();
        v["pieces"][0]["vertices"] = vertices.clone();
        let (o, w) = parse_order(&v.to_string()).unwrap();
        assert!(w.iter().any(|x| x.to_string().contains("S/A")));
        let (_, m) = pair();
        both(&o, &m, &Limits::default(), true);
        let out: Value = serde_json::from_str(&export(&o, &plan(&m))).unwrap();
        assert_eq!(out["placements"][0]["vertices"], vertices);
    }
}

#[test]
fn crossing_after_cleanup_is_invalid_in_memory() {
    let (mut o, mut m) = pair();
    o.pieces[0].quantity = 1;
    o.pieces[0].vertices = vec![
        [5., 0.],
        [5., 0.],
        [8., 10.],
        [0., 4.],
        [10., 4.],
        [2., 10.],
    ];
    m.placed.truncate(1);
    m.length = 10.;
    both(&o, &m, &Limits::default(), false);
}

#[test]
fn export_matches_a_one_mm_order_side_within_vertex_tolerance() {
    let (mut o, m) = pair();
    o.pieces[0].vertices = rect(0., 0., 10., 1.);
    let mut v: Value = serde_json::from_str(&export(&o, &plan(&m))).unwrap();
    // Symmetric inset keeps the inferred translation unchanged.
    v["placements"][0]["vertices"] = json!([[0, 0.004], [10, 0.004], [10, 0.996], [0, 0.996]]);
    check_export(&o, m.mode, &Limits::default(), &v.to_string()).unwrap();
}

#[test]
fn spike_is_ignored_for_overlap_but_counts_for_length_and_table() {
    let (mut o, mut m) = pair();
    o.pieces[0]
        .vertices
        .splice(2..2, [[10., 5.], [12., 5.], [10., 5.]]);
    m.length = 22.;
    both(&o, &m, &Limits::default(), true);
    let l = Limits {
        table_len: Some(21.),
        ..Default::default()
    };
    both(&o, &m, &l, false);
    assert!(
        check_marker(&o, &m, &l)
            .unwrap_err()
            .iter()
            .any(|e| e.to_string().contains("gai"))
    );
    m.length = 20.;
    assert!(matches!(
        check_marker(&o, &m, &Limits::default()).unwrap_err()[0],
        Problem::Length { actual: 22., .. }
    ));
}
