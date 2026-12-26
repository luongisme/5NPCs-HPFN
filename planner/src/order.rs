use crate::{Order, Piece, geom};
use serde_json::Value;
use std::{collections::BTreeSet, fmt};

const LENGTHS: [&str; 5] = [
    "L",
    "table_length",
    "tableLength",
    "max_length",
    "chieu_dai_ban",
];

#[derive(Debug, PartialEq)]
pub enum OrderError {
    Json(String),
    Field { field: String, reason: &'static str },
    ConflictingLengths(String, String),
}
impl fmt::Display for OrderError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Json(e) => write!(f, "JSON không hợp lệ: {e}"),
            Self::Field { field, reason } => write!(f, "Trường {field}: {reason}"),
            Self::ConflictingLengths(a, b) => write!(f, "Chiều dài bàn {a} và {b} khác nhau"),
        }
    }
}
impl std::error::Error for OrderError {}

#[derive(Debug, PartialEq)]
pub enum Warning {
    Unknown(String),
    Estimated(String),
    Cleaned { size: String, id: String },
    MissingId { size: String, id: String },
}
impl fmt::Display for Warning {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        match self {
            Self::Cleaned { size, id } => write!(
                f,
                "Đã bỏ đỉnh trùng hoặc gai khi kiểm tra chi tiết {size}/{id}"
            ),
            Self::Estimated(size) => write!(
                f,
                "Cỡ {size} được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt."
            ),
            Self::Unknown(key) => write!(f, "Bỏ qua trường không xác định {key}"),
            Self::MissingId { size, id } => write!(f, "Cỡ {size} thiếu chi tiết {id}"),
        }
    }
}

pub(crate) fn invalid(field: impl Into<String>, reason: &'static str) -> OrderError {
    OrderError::Field {
        field: field.into(),
        reason,
    }
}

fn number(v: &Value, field: &str) -> Result<f64, OrderError> {
    v.as_f64()
        .filter(|x| x.is_finite())
        .ok_or_else(|| invalid(field, "phải là số hữu hạn"))
}

/// Some programs write whole numbers as 2.0.
pub(crate) fn count(v: &Value) -> Option<u32> {
    let x = v.as_f64()?;
    (x.fract() == 0. && (0. ..=f64::from(u32::MAX)).contains(&x)).then_some(x as u32)
}

/// Sizes and ids can be numbers, such as trouser size 28.
pub(crate) fn name(v: &Value) -> Option<String> {
    match v {
        Value::String(s) => Some(s.clone()),
        Value::Number(n) => match n.as_f64() {
            // From 2^53 on, a float no longer names one whole number.
            Some(x) if n.is_f64() && x.fract() == 0. => {
                (x.abs() < 9_007_199_254_740_992.).then(|| format!("{:.0}", x + 0.)) // -0.0 is 0
            }
            _ => Some(n.to_string()),
        },
        _ => None,
    }
}

pub(crate) fn estimated(v: &Value) -> Option<Vec<&str>> {
    v.as_array()?.iter().map(Value::as_str).collect()
}

fn table(root: &Value, warnings: &mut Vec<Warning>) -> Result<Option<f64>, OrderError> {
    let mut found: Option<(&str, f64)> = None;
    let fields = root
        .as_object()
        .ok_or_else(|| invalid("W, order, pieces", "cần đối tượng JSON"))?;
    for (k, v) in fields {
        if LENGTHS.contains(&k.as_str()) {
            let n = number(v, k)?;
            if let Some((other, x)) = found
                && x != n
            {
                return Err(OrderError::ConflictingLengths(other.into(), k.clone()));
            }
            found = Some((k, n));
        } else if !matches!(k.as_str(), "W" | "order" | "pieces" | "estimated") {
            warnings.push(Warning::Unknown(k.clone()));
        }
    }
    Ok(found.map(|(_, x)| x))
}

pub(crate) fn demand(v: &Value) -> Result<(Vec<String>, Vec<u32>), OrderError> {
    let fields = v
        .as_object()
        .ok_or_else(|| invalid("order", "cần số lượng theo cỡ"))?;
    let mut sizes = Vec::new();
    for (size, value) in fields {
        let n = count(value)
            .ok_or_else(|| invalid(format!("order.{size}"), "phải là số nguyên không âm"))?;
        if n > 0 {
            sizes.push((size.clone(), n));
        }
    }
    // Every size is compared with every piece id.
    if sizes.len() > 100 {
        return Err(invalid("order", "tối đa 100 cỡ"));
    }
    sizes.sort_by_key(|(s, _)| {
        let known = [
            "XXS", "XS", "S", "M", "L", "XL", "XXL", "2XL", "XXXL", "3XL",
        ];
        known.iter().position(|k| k == s).unwrap_or(known.len())
    });
    Ok(sizes.into_iter().unzip())
}

pub(crate) fn vertices(v: &Value, field: &str) -> Result<Vec<[f64; 2]>, OrderError> {
    let bad = || invalid(field, "cần danh sách đỉnh [x, y]");
    let mut points = Vec::new();
    for point in v.as_array().ok_or_else(bad)? {
        let [x, y] = point.as_array().ok_or_else(bad)?.as_slice() else {
            return Err(bad());
        };
        points.push([number(x, field)?, number(y, field)?]);
    }
    Ok(points)
}

fn pieces(
    v: &Value,
    sizes: &[String],
    width: f64,
    warnings: &mut Vec<Warning>,
) -> Result<Vec<Piece>, OrderError> {
    let rows = v
        .as_array()
        .ok_or_else(|| invalid("pieces", "cần danh sách chi tiết"))?;
    let mut ids = vec![BTreeSet::new(); sizes.len()];
    let mut pieces = Vec::new();
    for (i, row) in rows.iter().enumerate() {
        let id = name(&row["id"]).unwrap_or_default();
        let size = name(&row["size"])
            .ok_or_else(|| invalid(format!("pieces[{i}].size (id {id})"), "thiếu tên cỡ"))?;
        let Some(index) = sizes.iter().position(|s| *s == size) else {
            continue;
        };
        let path = format!("pieces[{i}] (size {size}, id {id})");
        if id.is_empty() {
            return Err(invalid(path, "thiếu id chi tiết"));
        }
        if !ids[index].insert(id.clone()) {
            return Err(invalid(path, "trùng id trong cùng cỡ"));
        }
        let quantity = count(&row["quantity"])
            .filter(|&q| q > 0)
            .ok_or_else(|| invalid(format!("{path}.quantity"), "phải là số nguyên dương"))?;
        let vertices = vertices(&row["vertices"], &format!("{path}.vertices"))?;
        let cleaned = geom::clean(&vertices);
        if !geom::simple(&cleaned) {
            return Err(invalid(
                format!("{path}.vertices"),
                "cần ít nhất 3 đỉnh tạo đa giác có diện tích dương, không tự cắt",
            ));
        }
        if geom::tiny(&cleaned) {
            return Err(invalid(
                format!("{path}.vertices"),
                "cạnh khung chi tiết phải từ 1 mm",
            ));
        }
        if cleaned.len() + usize::from(vertices.first() == vertices.last()) < vertices.len() {
            let (lo, hi) = geom::bounds(&cleaned);
            let (raw_lo, raw_hi) = geom::bounds(&vertices);
            let max_height = width + 2. * crate::BORDER_EPS;
            if hi[1] - lo[1] <= max_height && raw_hi[1] - raw_lo[1] > max_height {
                return Err(invalid(
                    format!("{path}.vertices"),
                    "chi tiết có gai vượt khổ vải",
                ));
            }
            warnings.push(Warning::Cleaned {
                size: size.clone(),
                id: id.clone(),
            });
        }
        if let Some(fields) = row.as_object() {
            for k in fields
                .keys()
                .filter(|k| !matches!(k.as_str(), "size" | "id" | "quantity" | "vertices"))
            {
                warnings.push(Warning::Unknown(format!("{path}.{k}")));
            }
        }
        pieces.push(Piece {
            id,
            size: index,
            quantity,
            vertices,
            angle: None,
        });
    }
    let all: BTreeSet<_> = ids.iter().flatten().cloned().collect();
    for (size, seen) in sizes.iter().zip(ids) {
        if seen.is_empty() {
            return Err(invalid(
                format!("pieces (size {size})"),
                "không có chi tiết cho cỡ đã đặt",
            ));
        }
        for id in all.difference(&seen) {
            warnings.push(Warning::MissingId {
                size: size.clone(),
                id: id.clone(),
            });
        }
    }
    Ok(pieces)
}

pub fn parse_order(text: &str) -> Result<(Order, Vec<Warning>), OrderError> {
    read_order(&raw_order(text)?)
}

pub(crate) fn raw_order(text: &str) -> Result<Value, OrderError> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    match serde_json::from_str(text) {
        Ok(root) => Ok(root),
        Err(e) => Err(nonfinite_error(text, &e).unwrap_or_else(|| OrderError::Json(e.to_string()))),
    }
}

// JSON forbids bare NaN and Infinity. Diagnose the offending field without accepting the text.
fn nonfinite_error(text: &str, e: &serde_json::Error) -> Option<OrderError> {
    let mut diagnostic = text.to_owned();
    let (mut line, mut column) = (e.line(), e.column());
    loop {
        let text = &diagnostic;
        let line_start = text
            .split_inclusive('\n')
            .take(line.checked_sub(1)?)
            .map(str::len)
            .sum::<usize>();
        let offset = line_start + column.checked_sub(1)?;
        let tail = text.get(offset..)?;
        let token = ["NaN", "Infinity", "-Infinity"]
            .into_iter()
            .find(|s| tail.starts_with(s))?;
        let start = if text[..offset].ends_with('-') {
            offset - 1
        } else {
            offset
        };
        diagnostic.replace_range(start..offset + token.len(), "null");
        match serde_json::from_str(&diagnostic) {
            Ok(root) => return read_order(&root).err(),
            Err(e) => {
                (line, column) = (e.line(), e.column());
            }
        }
    }
}

pub(crate) fn read_order(root: &Value) -> Result<(Order, Vec<Warning>), OrderError> {
    let mut warnings = Vec::new();
    let table_len = table(root, &mut warnings)?;
    let width = number(&root["W"], "W")?;
    if width <= 0. {
        return Err(invalid("W", "khổ vải phải lớn hơn 0"));
    }
    let (sizes, demand) = demand(&root["order"])?;
    if let Some(field) = root.get("estimated") {
        if let Some(list) = estimated(field) {
            for size in &sizes {
                if list.contains(&size.as_str()) {
                    warnings.push(Warning::Estimated(size.clone()));
                }
            }
        } else {
            warnings.push(Warning::Unknown("estimated".into()));
        }
    }
    let pieces = pieces(&root["pieces"], &sizes, width, &mut warnings)?;
    Ok((
        Order {
            width,
            table_len,
            sizes,
            demand,
            pieces,
        },
        warnings,
    ))
}
