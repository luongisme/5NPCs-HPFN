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
            Self::Unknown(key) => write!(f, "Bỏ qua trường không xác định {key}"),
            Self::MissingId { size, id } => write!(f, "Cỡ {size} thiếu chi tiết {id}"),
        }
    }
}

fn invalid(field: impl Into<String>, reason: &'static str) -> OrderError {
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

fn count(v: &Value) -> Option<u32> {
    v.as_u64()?.try_into().ok()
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
        } else if !matches!(k.as_str(), "W" | "order" | "pieces") {
            warnings.push(Warning::Unknown(k.clone()));
        }
    }
    Ok(found.map(|(_, x)| x))
}

fn demand(v: &Value) -> Result<(Vec<String>, Vec<u32>), OrderError> {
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
    sizes.sort_by_key(|(s, _)| {
        ["S", "M", "L", "XL"]
            .iter()
            .position(|k| k == s)
            .unwrap_or(4)
    });
    Ok(sizes.into_iter().unzip())
}

fn vertices(v: &Value, field: &str) -> Result<Vec<[f64; 2]>, OrderError> {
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
        let id = row["id"].as_str().unwrap_or("");
        let size = row["size"]
            .as_str()
            .ok_or_else(|| invalid(format!("pieces[{i}].size (id {id})"), "thiếu tên cỡ"))?;
        let Some(index) = sizes.iter().position(|s| s == size) else {
            continue;
        };
        let path = format!("pieces[{i}] (size {size}, id {id})");
        if id.is_empty() {
            return Err(invalid(path, "thiếu id chi tiết"));
        }
        if !ids[index].insert(id) {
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
                size: size.into(),
                id: id.into(),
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
            id: id.into(),
            size: index,
            quantity,
            vertices,
            angle: None,
        });
    }
    let all: BTreeSet<_> = ids.iter().flatten().copied().collect();
    for (size, seen) in sizes.iter().zip(ids) {
        if seen.is_empty() {
            return Err(invalid(
                format!("pieces (size {size})"),
                "không có chi tiết cho cỡ đã đặt",
            ));
        }
        for &id in all.difference(&seen) {
            warnings.push(Warning::MissingId {
                size: size.clone(),
                id: id.into(),
            });
        }
    }
    Ok(pieces)
}

pub fn parse_order(text: &str) -> Result<(Order, Vec<Warning>), OrderError> {
    let text = text.strip_prefix('\u{feff}').unwrap_or(text);
    match serde_json::from_str(text) {
        Ok(root) => read_order(root),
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
            Ok(root) => return read_order(root).err(),
            Err(e) => {
                (line, column) = (e.line(), e.column());
            }
        }
    }
}

fn read_order(root: Value) -> Result<(Order, Vec<Warning>), OrderError> {
    let mut warnings = Vec::new();
    let table_len = table(&root, &mut warnings)?;
    let width = number(&root["W"], "W")?;
    if width <= 0. {
        return Err(invalid("W", "khổ vải phải lớn hơn 0"));
    }
    let (sizes, demand) = demand(&root["order"])?;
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
