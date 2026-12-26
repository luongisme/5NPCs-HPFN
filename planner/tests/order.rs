use hpfn_planner::*;
use serde_json::{Value, json};

fn sample() -> Value {
    serde_json::from_str(include_str!("fixtures/quantity.json")).unwrap()
}
fn reject(v: &Value, fields: &[&str]) {
    let e = parse_order(&v.to_string()).unwrap_err().to_string();
    for f in fields {
        assert!(e.contains(f), "{e} missing {f}");
    }
    assert!(!e.is_ascii(), "{e}");
}

#[test]
fn real_order() {
    let (o, w) = parse_order(include_str!("fixtures/dev3-105-pcs.json")).unwrap();
    assert!(w.is_empty());
    assert_eq!(o.demand, [105]);
    assert_eq!(o.pieces.len(), 4);
    assert_eq!(o.pieces[0].vertices[2], [1435.006, 0.]);
}

#[test]
fn contract_types() {
    let rust = include_str!("../../docs/final-contract.md").replace("\r\n", "\n");
    assert_eq!(
        include_str!("../src/types.rs").replace("\r\n", "\n"),
        rust.split_once("```rust\n")
            .unwrap()
            .1
            .split_once("```")
            .unwrap()
            .0
    );
}

#[test]
fn filtering_and_order() {
    let mut v = sample();
    let mut p = v["pieces"][0].clone();
    v["order"] = json!({"S":0,"Z":3,"B":2,"M":1,"XL":1,"L":1});
    for size in ["Z", "A", "XL", "L", "M", "B"] {
        p["size"] = json!(size);
        v["pieces"].as_array_mut().unwrap().push(p.clone());
    }
    let (o, w) = parse_order(&format!("\u{feff}{v}")).unwrap();
    assert!(w.is_empty());
    assert_eq!(o.sizes, ["M", "L", "XL", "B", "Z"]);
    assert_eq!(o.demand, [1, 1, 1, 2, 3]);
    assert_eq!(
        o.pieces.iter().map(|p| p.size).collect::<Vec<_>>(),
        [4, 2, 1, 0, 3]
    );
}

#[test]
fn clockwise_and_closed() {
    let mut v = sample();
    v["pieces"][0]["vertices"] = json!([[5, 1], [5, 7], [8, 1], [5, 1]]);
    let (o, _) = parse_order(&v.to_string()).unwrap();
    assert_eq!(
        o.pieces[0].vertices,
        [[5., 1.], [5., 7.], [8., 1.], [5., 1.]]
    );
}

#[test]
fn warnings() {
    let mut v = sample();
    v["order"]["M"] = json!(1);
    v["pieces"]
        .as_array_mut()
        .unwrap()
        .push(json!({"size":"M","id":"B","quantity":1,"vertices":[[0,0],[0,1],[1,0]],"other":2}));
    v["comment"] = json!(42);
    let (_, w) = parse_order(&v.to_string()).unwrap();
    assert_eq!(w.len(), 4);
    for s in ["comment", "other", "A", "B"] {
        assert!(w.iter().any(|x| x.to_string().contains(s)));
    }
}

#[test]
fn whole_floats_and_numeric_names() {
    let mut v = sample();
    let (plain, _) = parse_order(&v.to_string()).unwrap();
    v["order"]["S"] = json!(f64::from(plain.demand[0]));
    v["pieces"][0]["quantity"] = json!(f64::from(plain.pieces[0].quantity));
    assert!(v.to_string().contains(".0"));
    let (o, w) = parse_order(&v.to_string()).unwrap();
    assert_eq!(o.demand, plain.demand);
    assert_eq!(o.pieces[0].quantity, plain.pieces[0].quantity);
    assert!(w.is_empty());
    v = sample();
    v["order"] = json!({"28": 3});
    v["pieces"][0]["size"] = json!(28);
    v["pieces"][0]["id"] = json!(7.0);
    let (o, w) = parse_order(&v.to_string()).unwrap();
    assert_eq!((o.sizes, o.demand), (vec!["28".to_string()], vec![3]));
    assert_eq!(o.pieces[0].id, "7");
    assert!(w.is_empty());
    let same = v["pieces"][0].clone();
    for id in [
        json!("7"),
        json!(7),
        json!(1e15),
        json!(1_000_000_000_000_000_u64),
    ] {
        let mut twice = v.clone();
        twice["pieces"][0]["id"] = if id.as_f64() == Some(1e15) {
            json!("1000000000000000")
        } else {
            json!(7.0)
        };
        let mut row = same.clone();
        row["id"] = id;
        twice["pieces"].as_array_mut().unwrap().push(row);
        reject(&twice, &["trùng id"]);
    }
    let mut zero = v.clone();
    zero["order"] = json!({"0": 3});
    zero["pieces"][0]["size"] = json!(-0.0);
    assert_eq!(parse_order(&zero.to_string()).unwrap().0.sizes, ["0"]);
    for bad in [json!(1.5), json!(-1), json!(5e9), json!("3"), json!(null)] {
        v["order"]["28"] = bad;
        reject(&v, &["order.28"]);
    }
}

#[test]
fn aliases() {
    for alias in [
        "L",
        "table_length",
        "tableLength",
        "max_length",
        "chieu_dai_ban",
    ] {
        let mut v = sample();
        v[alias] = json!(42);
        let (o, w) = parse_order(&v.to_string()).unwrap();
        assert_eq!(o.table_len, Some(42.));
        assert!(w.is_empty());
        v["L"] = json!(42.0);
        parse_order(&v.to_string()).unwrap();
        if alias != "L" {
            v["L"] = json!(43);
            reject(&v, &["L", alias]);
        }
    }
}

#[test]
fn bad_orders() {
    let mut v = sample();
    v["pieces"]
        .as_array_mut()
        .unwrap()
        .push(sample()["pieces"][0].clone());
    reject(&v, &["id", "S", "A"]);
    v = sample();
    v["order"]["M"] = json!(1);
    reject(&v, &["pieces", "M"]);
    for bad in [json!(-1), json!(1.1), json!("1"), json!(4294967296_u64)] {
        v = sample();
        v["order"]["S"] = bad.clone();
        reject(&v, &["order", "S"]);
        v = sample();
        v["pieces"][0]["quantity"] = bad;
        reject(&v, &["quantity", "S", "A"]);
    }
    v = sample();
    v["pieces"][0]["quantity"] = json!(0);
    reject(&v, &["quantity", "S", "A"]);
    for bad in [json!(0), json!(-0.1), json!("NaN"), json!(null)] {
        v = sample();
        v["W"] = bad;
        reject(&v, &["W"]);
    }
}

#[test]
fn invalid_geometry() {
    for bad in [
        json!([[0, 0], [1, 1]]),
        json!([[0, 0], [1, 1], [0, 0]]),
        json!([[0, 0], [3, 3], [0, 3], [2, 0]]),
        json!([[1, 1], [2, 2], [3, 3]]),
        json!([[0, 0], [1, "NaN"], [2, 0]]),
        json!([[0, 0], [1, 2, 3], [2, 0]]),
    ] {
        let mut v = sample();
        v["pieces"][0]["vertices"] = bad;
        reject(&v, &["vertices", "S", "A"]);
    }
    let s = include_str!("fixtures/quantity.json").replace("[10,0]", "[1e999,0]");
    let e = parse_order(&s).unwrap_err().to_string();
    assert!(
        e.contains("vertices") && e.contains('S') && e.contains('A'),
        "{e}"
    );
}

#[test]
fn nonfinite_literals_name_the_field() {
    for token in ["NaN", "Infinity", "-Infinity", "1e999"] {
        let s = include_str!("fixtures/quantity.json").replace("[10,0]", &format!("[{token},0]"));
        let msg = parse_order(&s).unwrap_err().to_string();
        assert!(
            msg.contains("vertices") && msg.contains("size S") && msg.contains("id A"),
            "{msg}"
        );
    }
}

#[test]
fn minimum_side() {
    let mut v = sample();
    v["pieces"][0]["vertices"] = json!([[0, 0], [10, 0], [10, 0.999]]);
    reject(&v, &["vertices", "size S", "id A", "1 mm"]);
}

#[test]
fn multiple_nonfinite_literals() {
    let s = include_str!("fixtures/quantity.json")
        .replace("[10,0],[10,10]", "[NaN,Infinity],[-Infinity,10]")
        .replace("\"A\"", "\"NaN\"");
    let msg = parse_order(&s).unwrap_err().to_string();
    assert!(
        msg.contains("vertices") && msg.contains("size S") && msg.contains("id NaN"),
        "{msg}"
    );
}

#[test]
fn cleaned_crossing_still_invalid() {
    let mut v = sample();
    v["pieces"][0]["vertices"] = json!([[0, 0], [0, 0], [3, 3], [0, 3], [2, 0]]);
    reject(&v, &["vertices", "size S", "id A"]);
}

#[test]
fn spike_height_can_use_both_border_margins() {
    let mut v = sample();
    v["pieces"][0]["vertices"] = json!([
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 10],
        [5, 10.0000015],
        [5, 10],
        [0, 10]
    ]);
    let (o, warnings) = parse_order(&v.to_string()).unwrap();
    assert_eq!(warnings.len(), 1);
    assert_eq!(o.pieces[0].vertices[4][1], 10.0000015);
    v["pieces"][0]["vertices"][4][1] = json!(10.1);
    reject(&v, &["size S", "id A", "chi tiết có gai vượt khổ vải"]);
    // Even the cleaned outline needs both margins here.
    for i in [2, 3, 5, 6] {
        v["pieces"][0]["vertices"][i][1] = json!(10.0000015);
    }
    reject(&v, &["size S", "id A", "chi tiết có gai vượt khổ vải"]);
}

#[test]
fn spike_must_fit_the_exported_width() {
    let mut v = sample();
    v["pieces"][0]["vertices"] = json!([
        [0, 0],
        [10, 0],
        [10, 10],
        [5, 10],
        [5, 12],
        [5, 10],
        [0, 10]
    ]);
    v["W"] = json!(10);
    reject(&v, &["size S", "id A", "gai", "khổ vải"]);
    v["W"] = json!(20);
    v["pieces"][0]["quantity"] = json!(1);
    let (o, warnings) = parse_order(&v.to_string()).unwrap();
    assert_eq!(warnings.len(), 1);
    let limits = Limits::default();
    let plan = fallback::plan_zero(&o, Mode::Set, &limits).unwrap();
    check_marker(&o, &plan.lines[0].marker, &limits).unwrap();
    let text = export(&o, &plan);
    check_export(&o, Mode::Set, &limits, &text).unwrap();
    let out: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(out["placements"][0]["vertices"], v["pieces"][0]["vertices"]);
}

#[test]
fn at_most_one_hundred_sizes() {
    let text = |n: usize| {
        let sizes: Vec<_> = (0..n).map(|i| i.to_string()).collect();
        let order: serde_json::Map<_, _> = sizes.iter().map(|s| (s.clone(), 1.into())).collect();
        let square = [[0, 0], [9, 0], [9, 9], [0, 9]];
        let piece = |s| serde_json::json!({"size":s,"id":"a","quantity":1,"vertices":square});
        let pieces: Vec<_> = sizes.iter().map(piece).collect();
        serde_json::json!({"W":100,"order":order,"pieces":pieces}).to_string()
    };
    assert_eq!(parse_order(&text(100)).unwrap().0.sizes.len(), 100);
    assert!(
        parse_order(&text(101))
            .unwrap_err()
            .to_string()
            .contains("100")
    );
}
