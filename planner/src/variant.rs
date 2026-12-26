use crate::{
    OrderError, geom,
    order::{count, demand, estimated, invalid, name, raw_order, read_order, vertices},
    parse_order,
};
use serde_json::{Value, json};
use std::collections::HashMap;

/// Keep the raw rows, including sizes that disappear from a parsed Order.
/// Estimates are disposable so a second edit never compounds rounding errors.
pub fn variant(
    text: &str,
    width: Option<f64>,
    order: Option<&[(String, u32)]>,
) -> Result<String, OrderError> {
    let mut root = raw_order(text)?;
    let fields = root
        .as_object_mut()
        .ok_or_else(|| invalid("W, order, pieces", "cần đối tượng JSON"))?;
    if let Some(counts) = order {
        if counts.is_empty() {
            return Err(invalid("order", "cần ít nhất một cỡ"));
        }
        let mut replacement = serde_json::Map::new();
        for (size, n) in counts {
            if *n == 0 {
                return Err(invalid(format!("order.{size}"), "số lượng phải dương"));
            }
            if replacement.insert(size.clone(), json!(n)).is_some() {
                return Err(invalid(format!("order.{size}"), "trùng cỡ"));
            }
        }
        fields.insert("order".into(), Value::Object(replacement));
    }
    let old = fields.remove("estimated").unwrap_or_else(|| json!([]));
    let excluded = estimated(&old).ok_or_else(|| invalid("estimated", "cần danh sách tên cỡ"))?;
    let rows = root["pieces"]
        .as_array_mut()
        .ok_or_else(|| invalid("pieces", "cần danh sách chi tiết"))?;
    rows.retain(|p| !name(&p["size"]).is_some_and(|s| excluded.contains(&s.as_str())));

    // Validate even the rows with zero demand before using any as sources.
    let mut all = json!({});
    let mut sizes = Vec::new();
    for row in rows {
        if let Some(size) = name(&row["size"])
            && all.get(&size).is_none()
        {
            all[&size] = json!(1);
            sizes.push(size);
        }
    }
    let (wanted, _) = demand(&root["order"])?;
    let counts = std::mem::replace(&mut root["order"], all);
    // Only the pieces of the new order must suit its width, so the sources are
    // read on a roll that is wide enough for all.
    let old_width = std::mem::replace(&mut root["W"], json!(1e9));
    read_order(&root)?;
    root["order"] = counts;
    root["W"] = width.map_or(old_width, |w| json!(w));

    let mut real = HashMap::<String, Vec<&Value>>::new();
    for row in root["pieces"].as_array().unwrap() {
        real.entry(name(&row["size"]).unwrap())
            .or_default()
            .push(row);
    }
    let mut derived = Vec::new();
    let mut labels = Vec::new();
    for size in wanted {
        if !real.contains_key(&size) {
            let (a, b, factor) = sources(&sizes, &size)?;
            if labels.iter().any(|l: &String| rank(l) == rank(&size)) {
                return Err(invalid(format!("order.{size}"), "trùng cỡ dưới tên khác"));
            }
            grade(&size, &real[a], &real[b], factor, &mut derived)?;
            labels.push(size);
        }
    }
    if !labels.is_empty() {
        root["pieces"].as_array_mut().unwrap().extend(derived);
        root["estimated"] = json!(labels);
    }
    let text = root.to_string();
    parse_order(&text)?;
    Ok(text)
}

#[derive(PartialEq)]
enum Scale {
    Letter,
    Number,
}

fn rank(size: &str) -> Option<(Scale, f64)> {
    let s = size.trim();
    let r = match s.to_ascii_uppercase().as_str() {
        "XXS" => 0.,
        "XS" => 1.,
        "S" => 2.,
        "M" => 3.,
        "L" => 4.,
        "XL" => 5.,
        "XXL" | "2XL" => 6.,
        "XXXL" | "3XL" => 7.,
        _ => {
            // Digits with at most two decimals, read as whole hundredths, so that
            // every comparison below is exact.
            let decimals = s.split_once('.').map_or(0, |(_, d)| d.len());
            if decimals > 2 || !s.bytes().all(|b| b.is_ascii_digit() || b == b'.') {
                return None;
            }
            let x = s.parse::<f64>().ok().filter(|&x| x < 1e6)?;
            return Some((Scale::Number, (x * 100.).round()));
        }
    };
    Some((Scale::Letter, r))
}

fn sources<'a>(sizes: &'a [String], size: &str) -> Result<(&'a str, &'a str, f64), OrderError> {
    let bad = |reason| invalid(format!("order.{size}"), reason);
    let (scale, t) = rank(size).ok_or_else(|| bad("không nhận ra cỡ"))?;
    let mut ranks = Vec::new();
    for s in sizes {
        if let Some((kind, r)) = rank(s)
            && kind == scale
        {
            if r == t {
                return Err(invalid(
                    format!("order.{size} (cỡ {s})"),
                    "đã có cỡ này dưới tên khác",
                ));
            }
            ranks.push((r, s.as_str()));
        }
    }
    // Stable sort keeps the first spelling in file order for a shared rank.
    ranks.sort_by(|x, y| x.0.total_cmp(&y.0));
    ranks.dedup_by(|x, y| x.0 == y.0);
    if ranks.len() < 2 {
        return Err(bad("cần hai cỡ thật cùng thang cỡ"));
    }
    let right = ranks
        .partition_point(|&(r, _)| r < t)
        .clamp(1, ranks.len() - 1);
    let (mut a, mut b) = (ranks[right - 1], ranks[right]);
    if (b.0 - t).abs() < (a.0 - t).abs() {
        std::mem::swap(&mut a, &mut b);
    }
    let factor = (t - a.0) / (a.0 - b.0);
    let limit = match scale {
        Scale::Letter => 2.,
        Scale::Number => 2. * (a.0 - b.0).abs(),
    };
    if factor > 0. && (t - a.0).abs() > limit {
        return Err(bad("quá xa cỡ thật gần nhất"));
    }
    Ok((a.1, b.1, factor))
}

/// Stretches each piece of the nearest real size a to the length and width that
/// follow from the step between b and a. The outline stays that of a real
/// piece, so the two sizes need no matching corners.
fn grade(
    size: &str,
    a: &[&Value],
    b: &[&Value],
    factor: f64,
    out: &mut Vec<Value>,
) -> Result<(), OrderError> {
    let bad = |reason| invalid(format!("order.{size}"), reason);
    let ids = || bad("hai cỡ gốc khác mã chi tiết");
    if a.len() != b.len() {
        return Err(ids());
    }
    let by_id: HashMap<_, _> = b
        .iter()
        .map(|row| (name(&row["id"]).unwrap(), row))
        .collect();
    for row in a {
        let id = name(&row["id"]).unwrap();
        let other = by_id.get(&id).ok_or_else(ids)?;
        if count(&row["quantity"]) != count(&other["quantity"]) {
            return Err(bad("hai cỡ gốc khác số lượng chi tiết"));
        }
        let mut points = vertices(&row["vertices"], size)?;
        let (lo, hi) = geom::bounds(&points);
        let (blo, bhi) = geom::bounds(&vertices(&other["vertices"], size)?);
        for i in 0..2 {
            let side = hi[i] - lo[i];
            let scale = 1. + factor * (side - (bhi[i] - blo[i])) / side;
            // A negative side would mirror the piece. parse_order refuses
            // sides below 1 mm.
            if scale < 0. {
                return Err(bad("không ước tính được từ hai cỡ gốc"));
            }
            for p in &mut points {
                p[i] = ((p[i] - lo[i]) * scale * 1000.).round() / 1000.;
            }
        }
        out.push(json!({"size":size,"id":row["id"],"quantity":row["quantity"],"vertices":points}));
    }
    Ok(())
}
