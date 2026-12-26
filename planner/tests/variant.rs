use hpfn_planner::{Warning, parse_order, variant};
use serde_json::{Value, json};

fn rect(w: f64, h: f64) -> Value {
    json!([[0., 0.], [w, 0.], [w, h], [0., h]])
}

fn file(rows: &[(&str, u32, u32)]) -> Value {
    let pieces: Vec<_> = rows.iter().map(|&(size,w,h)| {
        json!({"id":"R1","size":size,"quantity":2,"vertices":rect(w.into(),h.into())})
    }).collect();
    json!({"W":1500,"L":10000,"order":{(rows[0].0):1},"pieces":pieces})
}

fn make(raw: &Value, sizes: &[&str]) -> Value {
    let counts: Vec<_> = sizes.iter().map(|s| (s.to_string(), 1)).collect();
    let text = variant(&raw.to_string(), None, Some(&counts)).unwrap();
    parse_order(&text).unwrap();
    serde_json::from_str(&text).unwrap()
}

fn check(raw: &Value, size: &str, w: f64, h: f64) {
    let row = raw["pieces"]
        .as_array()
        .unwrap()
        .iter()
        .find(|p| p["size"] == size)
        .unwrap();
    assert_eq!(row["vertices"], rect(w, h), "{size}");
    assert_eq!(row["quantity"], 2);
}

fn refused(raw: &Value, size: &str) -> String {
    let e = variant(&raw.to_string(), None, Some(&[(size.into(), 1)]))
        .unwrap_err()
        .to_string();
    assert!(e.contains(size) && !e.is_ascii(), "{e}");
    e
}

#[test]
fn uneven_steps_and_missing_middle() {
    let raw = file(&[
        ("S", 100, 50),
        ("M", 110, 60),
        ("L", 124, 72),
        ("XL", 140, 86),
    ]);
    let v = make(&raw, &["XXXL", "XS", "XXL", "XL"]);
    assert_eq!(v["estimated"], json!(["XS", "XXL", "XXXL"]));
    check(&v, "XS", 90., 40.);
    check(&v, "XXL", 156., 100.);
    check(&v, "XXXL", 172., 114.);
    check(
        &make(&file(&[("S", 100, 50), ("L", 124, 72)]), &["M"]),
        "M",
        112.,
        61.,
    );
}

#[test]
fn numeric_sizes_ids_translation_and_rounding() {
    let mut raw = file(&[("28", 100, 50), ("30", 110, 60)]);
    raw["pieces"][0]["size"] = json!(28.0);
    raw["pieces"][0]["id"] = json!(7);
    raw["pieces"][1]["id"] = json!("7");
    raw["pieces"][0]["vertices"] = json!([[-10, 5], [90, 5], [90, 55], [-10, 55]]);
    let v = make(&raw, &["29", "34", "30.5", "28.33"]);
    check(&v, "29", 105., 55.);
    check(&v, "34", 130., 80.);
    check(&v, "30.5", 112.5, 62.5);
    check(&v, "28.33", 101.65, 51.65);
    refused(&raw, "35");
    raw["pieces"][1]["size"] = json!(31);
    check(&make(&raw, &["29"]), "29", 103.333, 53.333);
}

#[test]
fn zero_missing_counts_and_repeated_variants_keep_real_rows() {
    let mut raw = file(&[
        ("S", 100, 50),
        ("M", 110, 60),
        ("L", 124, 72),
        ("ABC", 1, 2),
    ]);
    raw["order"]["M"] = json!(0);
    raw["pieces"][1]["extra"] = json!("kept");
    let text = variant(&format!("\u{feff}{raw}"), Some(1450.), None).unwrap();
    let v: Value = serde_json::from_str(&text).unwrap();
    assert_eq!(v["W"], 1450.);
    assert_eq!(v["order"], raw["order"]);
    assert_eq!(v["pieces"], raw["pieces"]);
    let mut graded = make(&v, &["XS"]);
    graded["pieces"][4]["vertices"] = json!([]);
    graded["pieces"][4]["quantity"] = json!(999);
    let again: Value =
        serde_json::from_str(&variant(&graded.to_string(), Some(1400.), None).unwrap()).unwrap();
    check(&again, "XS", 90., 40.);
    let next = make(&graded, &["M", "L", "ABC"]);
    assert_eq!(next["pieces"], raw["pieces"]);
    assert_eq!(next["order"], json!({"M":1,"L":1,"ABC":1}));
    assert_eq!(next["L"], raw["L"]);
    assert!(next.get("estimated").is_none());
    let mut one = file(&[("M", 110, 60), ("L", 124, 72)]);
    one["estimated"] = json!(["L"]);
    refused(&one, "S");
}

#[test]
fn rejects_bad_replacements_and_validates_inactive_rows() {
    let mut raw = file(&[("S", 100, 50), ("M", 110, 60), ("L", 124, 72)]);
    for counts in [
        vec![],
        vec![("M".into(), 0)],
        vec![("L".into(), 1), ("L".into(), 2)],
    ] {
        assert!(variant(&raw.to_string(), None, Some(&counts)).is_err());
    }
    for w in [0., -1., f64::NAN] {
        assert!(variant(&raw.to_string(), Some(w), None).is_err());
    }
    raw["order"]["L"] = json!(0);
    raw["pieces"][2]["vertices"] = json!([]);
    assert!(
        variant(&raw.to_string(), None, Some(&[("XS".into(), 1)]))
            .unwrap_err()
            .to_string()
            .contains("size L")
    );
}

#[test]
fn first_source_per_rank_and_size_refusals() {
    let raw = file(&[("XXL", 150, 100), ("2XL", 140, 90), (" xl ", 130, 80)]);
    check(&make(&raw, &["3xl "]), "3xl ", 170., 120.);
    assert!(refused(&file(&[("2XL", 140, 90), ("XL", 130, 80)]), "XXL").contains("2XL"));
    refused(&file(&[("2XL", 140, 90), ("XXL", 150, 100)]), "XL");
    refused(&file(&[("S", 100, 50), ("28", 110, 60)]), "M");
    for (sizes, twice) in [
        (["L", "XL"], ["XXL", "2XL"]),
        (["28", "30"], ["29", "29.0"]),
    ] {
        let raw = file(&[(sizes[0], 100, 50), (sizes[1], 110, 60)]);
        make(&raw, &twice[..1]);
        let order = twice.map(|s| (s.to_string(), 1));
        let e = variant(&raw.to_string(), None, Some(&order)).unwrap_err();
        assert!(e.to_string().contains("trùng cỡ"), "{e}");
    }
    let letters = file(&[("S", 100, 50), ("M", 110, 60)]);
    refused(&letters, "ABC");
    refused(&letters, "XXL");
}

/// Corners, their number and their order may differ: only the length and width count.
#[test]
fn estimates_keep_the_outline_of_the_nearest_size() {
    let mut raw = file(&[("M", 100, 50), ("L", 110, 60)]);
    raw["pieces"][0]["vertices"] = json!([[103, 7], [103, 57], [3, 57], [3, 7]]);
    raw["pieces"][1]["vertices"] = json!([[5, 5], [115, 5], [115, 65], [60, 35], [5, 65]]);
    let out = make(&raw, &["XL", "S"]);
    let find = |s: &str| {
        let rows = out["pieces"].as_array().unwrap();
        rows.iter().find(|p| p["size"] == s).unwrap()["vertices"].clone()
    };
    assert_eq!(
        find("XL"),
        json!([[0., 0.], [120., 0.], [120., 70.], [60., 35.], [0., 70.]])
    );
    assert_eq!(
        find("S"),
        json!([[90., 0.], [90., 40.], [0., 40.], [0., 0.]])
    );
}

#[test]
fn a_size_between_two_takes_the_outline_of_the_nearer_one() {
    let mut raw = file(&[("S", 100, 50), ("XL", 130, 80)]);
    raw["pieces"][1]["vertices"] = json!([[0, 0], [130, 0], [130, 80], [65, 40], [0, 80]]);
    let out = make(&raw, &["L", "M"]);
    check(&out, "M", 110., 60.);
    let rows = out["pieces"].as_array().unwrap();
    let l = rows.iter().find(|p| p["size"] == "L").unwrap();
    let want = json!([[0., 0.], [120., 0.], [120., 70.], [60., 35.], [0., 70.]]);
    assert_eq!(l["vertices"], want);
}

#[test]
fn a_malformed_list_of_estimates_is_refused() {
    let mut raw = file(&[("S", 100, 50), ("M", 110, 60)]);
    raw["estimated"] = json!("S");
    for order in [None, Some(&[("XS".to_string(), 1)][..])] {
        let e = variant(&raw.to_string(), Some(1450.), order).unwrap_err();
        assert!(e.to_string().contains("estimated"), "{e}");
    }
}

#[test]
fn incompatible_pieces_and_vanishing_sides_are_refused() {
    let raw = file(&[("S", 100, 50), ("M", 110, 60)]);
    for (field, value) in [
        ("id", json!("R2")),
        ("quantity", json!(1)),
        // XS would be 0.5, 0 and -60 mm long.
        ("vertices", rect(199.5, 60.)),
        ("vertices", rect(200., 60.)),
        ("vertices", rect(260., 160.)),
    ] {
        let mut bad = raw.clone();
        bad["pieces"][1][field] = value;
        make(&bad, &["M"]);
        refused(&bad, "XS");
    }
    // The steps between decimal sizes do not divide exactly.
    let mut raw = file(&[("28.2", 100, 50), ("28.3", 200, 50)]);
    raw["pieces"][0]["vertices"] = json!([[0, 0], [100, 0], [80, 50]]);
    refused(&raw, "28.1");
    let raw = file(&[("2000000000000000", 100, 50), ("2000000000000001", 110, 60)]);
    refused(&raw, "2000000000000002");
}

/// The M piece has a spike that sticks out of the narrow roll only.
#[test]
fn unused_sizes_need_not_suit_the_new_width() {
    let mut raw = file(&[("S", 100, 50), ("M", 110, 60)]);
    raw["pieces"][1]["vertices"] = json!([
        [0, 0],
        [110, 0],
        [110, 60],
        [50, 60],
        [50, 90],
        [50, 60],
        [0, 60]
    ]);
    let make = |sizes: &str| {
        let order = [(sizes.to_string(), 1)];
        variant(&raw.to_string(), Some(70.), Some(&order))
    };
    let narrow = make("S").unwrap();
    make("M").unwrap_err();
    // The roll can grow again, and M comes back with it.
    let wide = variant(&narrow, Some(1500.), Some(&[("M".into(), 1)])).unwrap();
    let wide: Value = serde_json::from_str(&wide).unwrap();
    assert_eq!(
        (&wide["W"], &wide["pieces"]),
        (&json!(1500.), &raw["pieces"])
    );
}

#[test]
fn estimated_warnings_only_for_active_sizes_and_malformed_is_unknown() {
    let mut raw = file(&[("XS", 90, 40), ("S", 100, 50)]);
    raw["estimated"] = json!(["XS", "S", "M"]);
    let (_, w) = parse_order(&raw.to_string()).unwrap();
    assert_eq!(w.len(), 1);
    assert_eq!(
        w[0].to_string(),
        "Cỡ XS được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt."
    );
    for bad in [json!("XS"), json!(["XS", 1]), Value::Null] {
        raw["estimated"] = bad;
        assert_eq!(
            parse_order(&raw.to_string()).unwrap().1,
            [Warning::Unknown("estimated".into())]
        );
    }
}

#[test]
fn real_order_largest_four_grow_and_real_rows_are_identical() {
    let text = include_str!("../../data/final/228.json");
    let raw: Value = serde_json::from_str(text).unwrap();
    let sizes = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"];
    let graded = variant(text, Some(1450.), Some(&sizes.map(|s| (s.into(), 1)))).unwrap();
    let v: Value = serde_json::from_str(&graded).unwrap();
    let real = raw["pieces"].as_array().unwrap();
    assert_eq!(&v["pieces"].as_array().unwrap()[..real.len()], real);
    let (o, w) = parse_order(&graded).unwrap();
    assert_eq!(o.width, 1450.);
    assert_eq!(o.sizes, sizes);
    assert_eq!(o.demand, [1; 7]);
    assert_eq!(
        w.iter()
            .filter(|w| matches!(w, Warning::Estimated(_)))
            .count(),
        3
    );
    let area = |p: &hpfn_planner::Piece| {
        let v = &p.vertices;
        v.iter()
            .zip(v.iter().cycle().skip(1))
            .map(|(a, b)| a[0] * b[1] - b[0] * a[1])
            .sum::<f64>()
            .abs()
            / 2.
    };
    let mut middle: Vec<_> = o.pieces.iter().filter(|p| o.sizes[p.size] == "M").collect();
    middle.sort_by(|a, b| area(b).total_cmp(&area(a)));
    for piece in &middle[..4] {
        let areas = sizes.map(|s| {
            area(
                o.pieces
                    .iter()
                    .find(|p| o.sizes[p.size] == s && p.id == piece.id)
                    .unwrap(),
            )
        });
        assert!(
            areas.windows(2).all(|a| a[0] < a[1]),
            "{} {areas:?}",
            piece.id
        );
    }
}

#[test]
fn fractional_steps_include_the_boundary_but_no_further() {
    let raw = file(&[("28.1", 100, 50), ("28.2", 110, 60)]);
    check(&make(&raw, &["28.4"]), "28.4", 130., 80.);
    for size in [
        "28.41",
        "27.89",
        "28.400000001",
        "2.83e1",
        "+28.3",
        "-28.3",
        "inf",
        ".",
    ] {
        refused(&raw, size);
    }
    let raw = file(&[("28", 100, 50), ("28.000000000000004", 110, 60)]);
    refused(&raw, "28.000000000000014");
    let raw = file(&[("28", 100, 50), ("28.000000000000006", 110, 60)]);
    refused(&raw, "28.00000000000002");
    let raw = file(&[("28", 100, 50), ("30", 110, 60)]);
    assert!(refused(&raw, "28.0").contains("28"));
    refused(&raw, "28.005");
}

#[test]
fn grade_matches_ids_across_reordered_rows_and_uses_the_nearest_size() {
    let mut raw = file(&[("S", 100, 50), ("XL", 130, 80)]);
    let rows = raw["pieces"].as_array_mut().unwrap();
    rows.push(json!({"size":"XL","id":"R2","quantity":1,"vertices":rect(45.,65.)}));
    rows.insert(
        0,
        json!({"size":"S","id":"R2","quantity":1,"vertices":rect(30.,50.)}),
    );
    let v = make(&raw, &["L", "XXS"]);
    check(&v, "L", 120., 70.);
    assert_eq!(v["pieces"][5]["vertices"], rect(80., 30.));
    let rows = v["pieces"].as_array().unwrap();
    assert_eq!(rows[4]["id"], "R2");
    assert_eq!(rows[4]["vertices"], rect(20., 40.));
    assert_eq!(rows[6]["id"], "R1");
    assert_eq!(rows[7]["vertices"], rect(40., 60.));
    assert_eq!(rows[7]["quantity"], 1);
}
