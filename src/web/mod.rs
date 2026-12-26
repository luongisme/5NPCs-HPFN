mod api;
mod jobs;
mod report;
mod store;

pub use api::{router, router_with_options};
use axum::{
    Json,
    http::StatusCode,
    response::{IntoResponse, Response},
};
use hpfn_planner::{Key, Order, Problem};
use serde_json::json;

fn mode_label(mode: hpfn_planner::Mode) -> &'static str {
    use hpfn_planner::Mode;
    match mode {
        Mode::One => "Một hướng",
        Mode::Set => "Theo bộ",
        Mode::Free => "Tự do",
    }
}

fn problem_text(order: &Order, problem: &Problem) -> String {
    let piece = |key: &Key| {
        let name = order.pieces.get(key.piece).and_then(|p| {
            order
                .sizes
                .get(p.size)
                .map(|size| format!("{size}/{}", p.id))
        });
        format!(
            "chi tiết {} (bộ {})",
            name.as_deref().unwrap_or("không xác định"),
            key.set
        )
    };
    match problem {
        Problem::Missing { marker_id, key } => format!("Sơ đồ {marker_id}: thiếu {}", piece(key)),
        Problem::Surplus { marker_id, key } => format!("Sơ đồ {marker_id}: thừa {}", piece(key)),
        Problem::Direction { marker_id, key } => {
            format!("Sơ đồ {marker_id}: {} sai hướng", piece(key))
        }
        Problem::Shape { marker_id, key } => {
            format!("Sơ đồ {marker_id}: {} sai hình dạng", piece(key))
        }
        Problem::Outside { marker_id, key } => format!(
            "Sơ đồ {marker_id}: {} có đỉnh hoặc gai vượt biên vải",
            piece(key)
        ),
        Problem::Overlap { marker_id, a, b } => {
            format!("Sơ đồ {marker_id}: {} chồng lên {}", piece(a), piece(b))
        }
        Problem::Json(_) => "JSON không hợp lệ.".into(),
        Problem::MarkerId { .. }
        | Problem::UnknownPiece { .. }
        | Problem::Set { .. }
        | Problem::TooSmall { .. }
        | Problem::Length { .. }
        | Problem::TooLong { .. }
        | Problem::TooManySets { .. }
        | Problem::Spreads { .. }
        | Problem::Demand { .. } => problem.to_string(),
    }
}

/// `check_marker` sees a single layout and calls it marker 1.
fn at_marker(mut problem: Problem, id: u32) -> Problem {
    match &mut problem {
        Problem::MarkerId { marker_id }
        | Problem::UnknownPiece { marker_id, .. }
        | Problem::Set { marker_id, .. }
        | Problem::Missing { marker_id, .. }
        | Problem::Surplus { marker_id, .. }
        | Problem::Direction { marker_id, .. }
        | Problem::TooSmall { marker_id, .. }
        | Problem::Shape { marker_id, .. }
        | Problem::Outside { marker_id, .. }
        | Problem::Overlap { marker_id, .. }
        | Problem::Length { marker_id, .. }
        | Problem::TooLong { marker_id, .. }
        | Problem::TooManySets { marker_id, .. }
        | Problem::Spreads { marker_id } => *marker_id = id,
        Problem::Json(_) | Problem::Demand { .. } => {}
    }
    problem
}

type Result<T> = std::result::Result<T, Error>;
#[derive(Debug)]
struct Error(StatusCode, &'static str, String);
impl Error {
    fn bad(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, "invalid", msg.into())
    }
    fn missing(msg: impl Into<String>) -> Self {
        Self(StatusCode::NOT_FOUND, "not_found", msg.into())
    }
    fn conflict(msg: &str) -> Self {
        Self(StatusCode::CONFLICT, "conflict", msg.into())
    }
    fn busy(msg: &str) -> Self {
        Self(StatusCode::TOO_MANY_REQUESTS, "busy", msg.into())
    }
    fn internal(msg: impl Into<String>) -> Self {
        Self(StatusCode::INTERNAL_SERVER_ERROR, "internal", msg.into())
    }
}
impl IntoResponse for Error {
    fn into_response(self) -> Response {
        (self.0, Json(json!({"error":self.2,"code":self.1}))).into_response()
    }
}
fn id() -> String {
    format!("{:016x}", rand::random::<u64>())
}
fn valid(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|c| c.is_ascii_hexdigit())
}

#[test]
fn web_problems_use_vietnamese_and_order_names() {
    use hpfn_planner::Problem::*;

    let (order, _) = store::parse(
        r#"{"W":100,"order":{"S":1,"XL":1},"pieces":[
        {"size":"XL","id":"BK","quantity":1,"vertices":[[0,0],[10,0],[10,10]]},
        {"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[10,0],[10,10]]}
    ]}"#,
    )
    .unwrap();
    let piece = |id: &str| order.pieces.iter().position(|p| p.id == id).unwrap();
    let marker_id = 1;
    let key = Key {
        piece: piece("BK"),
        set: 2,
        copy: 0,
    };
    let b = Key {
        piece: piece("R1"),
        set: 1,
        copy: 0,
    };
    let size = "XL".to_owned();
    let id = "BK".to_owned();
    let cases = [
        (Json("expected {".into()), "JSON không hợp lệ"),
        (MarkerId { marker_id }, "Mã sơ đồ không hợp lệ"),
        (
            UnknownPiece {
                marker_id,
                set: 2,
                size: size.clone(),
                id: id.clone(),
            },
            "không có chi tiết XL/BK",
        ),
        (Set { marker_id, set: 2 }, "sai số thứ tự hoặc cỡ bộ 2"),
        (Missing { marker_id, key }, "thiếu chi tiết XL/BK (bộ 2)"),
        (Surplus { marker_id, key }, "thừa chi tiết XL/BK (bộ 2)"),
        (
            Direction { marker_id, key },
            "chi tiết XL/BK (bộ 2) sai hướng",
        ),
        (
            TooSmall {
                marker_id,
                size,
                id,
            },
            "chi tiết XL/BK có cạnh khung dưới 1 mm",
        ),
        (
            Shape { marker_id, key },
            "chi tiết XL/BK (bộ 2) sai hình dạng",
        ),
        (
            Outside { marker_id, key },
            "chi tiết XL/BK (bộ 2) có đỉnh hoặc gai vượt biên vải",
        ),
        (
            Overlap {
                marker_id,
                a: key,
                b,
            },
            "Sơ đồ 1: chi tiết XL/BK (bộ 2) chồng lên chi tiết S/R1 (bộ 1)",
        ),
        (
            Length {
                marker_id,
                actual: 20.,
            },
            "chiều dài phải là 20 mm",
        ),
        (
            TooLong {
                marker_id,
                actual: 20.,
            },
            "vượt giới hạn bàn",
        ),
        (
            TooManySets {
                marker_id,
                actual: 2,
            },
            "2 bộ vượt giới hạn",
        ),
        (Spreads { marker_id }, "số lớp không hợp lệ"),
        (
            Demand {
                size: "S".into(),
                expected: 1,
                actual: 2,
            },
            "Cỡ S: cần 1, đã cắt 2",
        ),
        (
            Surplus {
                marker_id,
                key: Key {
                    piece: usize::MAX,
                    ..key
                },
            },
            "chi tiết không xác định (bộ 2)",
        ),
    ];
    for (problem, expected) in cases {
        let text = problem_text(&order, &problem);
        assert!(text.contains(expected) && !text.contains('{'), "{text}");
    }
}
