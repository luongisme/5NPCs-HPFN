use super::{
    Error, Result, at_marker,
    jobs::{App, View, efficiency},
    problem_text, report,
    store::{self, Choice, Phase, rotation},
};
use axum::{
    Json, Router,
    body::Bytes,
    extract::{
        DefaultBodyLimit, Path, Query, State,
        rejection::{BytesRejection, PathRejection},
    },
    http::{StatusCode, header},
    response::{Html, IntoResponse, Response},
    routing::{MethodFilter, MethodRouter, get, on},
};
use hpfn_planner::{
    Key, Limits, Marker, Mode, NestRequest, Nester, Order, Placed, Problem, Rot, SearchOptions,
    check_marker, metrics,
};
use serde::{Deserialize, de::DeserializeOwned};
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    io,
    path::PathBuf,
    sync::Arc,
    time::Instant,
};
use tower_http::services::ServeDir;

type Reply = Result<Response>;
type Action = fn(&Arc<App>, &[String], Bytes) -> Reply;

fn route(method: MethodFilter, action: Action) -> MethodRouter<Arc<App>> {
    on(
        method,
        move |State(app): State<Arc<App>>,
              path: std::result::Result<Path<Vec<String>>, PathRejection>,
              body: std::result::Result<Bytes, BytesRejection>| async move {
            let Path(args) = path.map_err(|_| Error::bad("Đường dẫn không hợp lệ."))?;
            let bytes = body.map_err(|e| {
                if e.status() == StatusCode::PAYLOAD_TOO_LARGE {
                    Error(e.status(), "too_large", "Dữ liệu vượt quá 10 MiB.".into())
                } else {
                    Error::bad("Không đọc được dữ liệu gửi lên.")
                }
            })?;
            tokio::task::spawn_blocking(move || action(&app, &args, bytes))
                .await
                .map_err(|_| Error::internal("Gặp lỗi nội bộ khi xử lý yêu cầu."))?
        },
    )
}

pub fn router(
    web: PathBuf,
    state: PathBuf,
    threads: usize,
    nester: Arc<dyn Nester + Send>,
) -> io::Result<Router> {
    Ok(routes(web, App::new(state, threads, nester)?))
}

/// Test entry point. The plan's time limit still comes from its settings.
#[doc(hidden)]
pub fn router_with_options(
    web: PathBuf,
    state: PathBuf,
    options: SearchOptions,
    nester: Arc<dyn Nester + Send>,
) -> io::Result<Router> {
    Ok(routes(web, App::with_options(state, options, nester)?))
}

fn routes(web: PathBuf, app: Arc<App>) -> Router {
    use MethodFilter as M;
    let api = Router::new()
        .route("/orders", route(M::POST, orders))
        .route("/orders/{order_id}/variant", route(M::POST, variant))
        .route("/plans", route(M::POST, plans).get(list))
        .route(
            "/plans/{id}",
            route(M::GET, status).merge(route(M::PATCH, patch)),
        )
        .route("/plans/{id}/order", route(M::GET, reopen))
        .route("/plans/{id}/rerun", route(M::POST, rerun))
        .route(
            "/plans/{id}/stop",
            route(M::POST, |a, p, _| ok(json!({"state":a.stop(&p[0])?}))),
        )
        .route("/plans/{id}/continue", route(M::POST, resume))
        .route(
            "/plans/{id}/options/{key}",
            route(M::GET, |a, p, _| detail(&a.view(&p[0])?, &p[1])),
        )
        .route(
            "/plans/{id}/options/{key}/markers/{marker}",
            route(M::PUT, edit),
        )
        .route("/plans/{id}/options/{key}/export", route(M::GET, download))
        .route(
            "/plans/{id}/options/{key}/report",
            route(M::GET, |a, p, _| {
                let v = a.view(&p[0])?;
                let c = &v.snap.options[v.snap.index(&p[1])?];
                Ok(Html(report::render(&v, c)).into_response())
            }),
        )
        .route("/nest", route(M::POST, nest))
        .route("/nest/{id}", route(M::GET, nest_status))
        .route("/check", route(M::POST, |a, _, b| layout(a, b, false)))
        .route("/renest", route(M::POST, |a, _, b| layout(a, b, true)))
        .fallback(|| async { Error::missing("Không tìm thấy đường dẫn API.") })
        .method_not_allowed_fallback(|| async {
            Error(
                StatusCode::METHOD_NOT_ALLOWED,
                "method",
                "Phương thức không được hỗ trợ.".into(),
            )
        })
        .layer(DefaultBodyLimit::max(10 * 1024 * 1024))
        .with_state(app);
    Router::new()
        .route("/healthz", get(|| async { "ok" }))
        .nest_service("/api/final", api)
        .fallback_service(ServeDir::new(web))
}
fn ok(v: Value) -> Reply {
    Ok(Json(v).into_response())
}
fn body<T: DeserializeOwned>(b: &Bytes) -> Result<T> {
    if b.iter().find(|c| !c.is_ascii_whitespace()) != Some(&b'{') {
        return Err(Error::bad("Cần một đối tượng JSON."));
    }
    serde_json::from_slice(b).map_err(|e| {
        Error::bad(format!(
            "Dữ liệu JSON không đúng mẫu tại dòng {}, cột {}.",
            e.line(),
            e.column()
        ))
    })
}
fn orders(a: &Arc<App>, _: &[String], b: Bytes) -> Reply {
    let raw: Arc<str> = std::str::from_utf8(&b)
        .map_err(|_| Error::bad("Tệp đơn hàng phải dùng UTF-8."))?
        .into();
    insert_order(a, raw)
}
fn variant(a: &Arc<App>, p: &[String], b: Bytes) -> Reply {
    let input = a.input(&p[0])?;
    let v: Value = body(&b)?;
    known_fields(&v, &["width", "order"])?;
    let width = match &v["width"] {
        Value::Null => None,
        w => Some(
            w.as_f64()
                .ok_or_else(|| Error::bad("Khổ vải không hợp lệ."))?,
        ),
    };
    let mut counts = Vec::new();
    let order = match &v["order"] {
        Value::Null => None,
        Value::Array(rows) => {
            for row in rows {
                known_fields(row, &["size", "quantity"])?;
                let size = row["size"]
                    .as_str()
                    .ok_or_else(|| Error::bad("Thiếu tên cỡ."))?;
                let quantity = row["quantity"]
                    .as_u64()
                    .and_then(|n| u32::try_from(n).ok())
                    .ok_or_else(|| Error::bad(format!("Số lượng cỡ {size} không hợp lệ.")))?;
                counts.push((size.to_owned(), quantity));
            }
            Some(counts.as_slice())
        }
        _ => return Err(Error::bad("Cần danh sách số lượng theo cỡ.")),
    };
    if width.is_none() && order.is_none() {
        return Err(Error::bad("Cần khổ vải hoặc số lượng theo cỡ."));
    }
    let raw =
        hpfn_planner::variant(&input.raw, width, order).map_err(|e| Error::bad(e.to_string()))?;
    insert_order(a, raw.into())
}
fn insert_order(a: &Arc<App>, raw: Arc<str>) -> Reply {
    let (o, warnings) = store::parse(&raw)?;
    let o = Arc::new(o);
    let id = a.insert(raw, o.clone());
    order_reply(&id, &o, warnings)
}
fn reopen(a: &Arc<App>, p: &[String], _: Bytes) -> Reply {
    let v = a.view(&p[0])?;
    let (o, warnings) = store::parse(&v.snap.raw)?;
    order_reply(&v.snap.settings.order_id, &o, warnings)
}
fn order_reply(id: &str, o: &Order, warnings: Vec<String>) -> Reply {
    let order: Vec<_> = o
        .sizes
        .iter()
        .zip(&o.demand)
        .map(|(size, n)| json!({"size":size,"quantity":n}))
        .collect();
    let pieces: Vec<_> = o
        .pieces
        .iter()
        .map(|p| {
            json!({
                "size":o.sizes[p.size], "id":p.id,
                "quantity":p.quantity, "vertices":p.vertices
            })
        })
        .collect();
    ok(
        json!({"order_id":id,"order":order,"width":o.width,"table_len":o.table_len,"pieces":pieces,"warnings":warnings}),
    )
}
fn bounds(l: Limits) -> Value {
    json!({"max_sets":l.max_sets,"max_plies":l.max_plies,"table_len":l.table_len})
}

async fn list(
    State(a): State<Arc<App>>,
    query: std::result::Result<
        Query<HashMap<String, String>>,
        axum::extract::rejection::QueryRejection,
    >,
) -> Reply {
    let Query(q) = query.map_err(|_| Error::bad("Tham số truy vấn không hợp lệ."))?;
    let newest = match q.get("sort").map(String::as_str) {
        None | Some("rank") => false,
        Some("new") => true,
        _ => return Err(Error::bad("Chỉ sắp xếp theo rank hoặc new.")),
    };
    tokio::task::spawn_blocking(move || {
        let rows = a.list(q.get("order_key").map(String::as_str), newest);
        ok(Value::Array(rows.into_iter().map(plan_row).collect()))
    })
    .await
    .map_err(|_| Error::internal("Không đọc được danh sách kế hoạch."))?
}

fn plan_row(r: super::jobs::Row) -> Value {
    let best = r.best.as_ref();
    json!({
        "plan_id": r.plan_id, "name": r.meta.display(r.mode, r.limits),
        "order_name": r.meta.order_name, "order_key": r.order_key,
        "created": r.meta.created, "parent_id": r.meta.parent_id, "pinned": r.meta.pinned,
        "mode": r.mode, "limits": bounds(r.limits), "proposed": bounds(r.proposed),
        "max_minutes": r.max_minutes, "state": r.state, "elapsed_s": r.elapsed_s,
        "best": best.map(|m| &m.key), "efficiency": best.map(|m| m.efficiency),
        "total_m": best.map(|m| m.total_m), "markers": best.map(|m| m.markers),
        "spreads": best.map(|m| m.spreads), "rank": r.rank
    })
}

fn trimmed(v: Value, max: usize) -> Result<String> {
    v.as_str()
        .map(str::trim)
        .filter(|s| (1..=max).contains(&s.chars().count()))
        .map(str::to_owned)
        .ok_or_else(|| Error::bad(format!("Tên phải dài từ 1 đến {max} ký tự.")))
}
fn plan_name(v: Value) -> Result<Option<String>> {
    if v.is_null() {
        Ok(None)
    } else {
        trimmed(v, 80).map(Some)
    }
}
fn patch(a: &Arc<App>, p: &[String], b: Bytes) -> Reply {
    let mut fields: serde_json::Map<String, Value> = body(&b)?;
    let name = fields.remove("name").map(plan_name).transpose()?;
    let pinned = fields
        .remove("pinned")
        .map(|v| {
            v.as_bool()
                .ok_or_else(|| Error::bad("Ghim phải là true hoặc false."))
        })
        .transpose()?;
    if !fields.is_empty() || (name.is_none() && pinned.is_none()) {
        return Err(Error::bad("Chỉ gửi tên hoặc trạng thái ghim."));
    }
    let (name, pinned) = a.patch(&p[0], name, pinned)?;
    ok(json!({"plan_id":p[0],"name":name,"pinned":pinned}))
}

fn known_fields(v: &Value, known: &[&str]) -> Result<()> {
    if let Some(k) = v
        .as_object()
        .and_then(|m| m.keys().find(|k| !known.contains(&k.as_str())))
    {
        return Err(Error::bad(format!("Không có thiết lập {k}.")));
    }
    Ok(())
}

fn parse_settings(v: Value) -> Result<store::Settings> {
    // A limit under a wrong name would be ignored without a word, and the plan
    // would break it.
    let known = ["order_id", "mode", "limits", "angles", "max_minutes"];
    let limits = ["max_plies", "max_sets", "table_len"];
    known_fields(&v, &known)?;
    known_fields(&v["limits"], &limits)?;
    // An empty list asks for nothing, so forms can always send the field.
    let set = |a: &Value| a.as_array().is_none_or(|a| !a.is_empty());
    if v.get("angles").is_some_and(set) && v["mode"] != "free" {
        return Err(Error::bad("Chỉ đặt góc riêng trong chế độ tự do."));
    }
    serde_json::from_value(v).map_err(|_| Error::bad("Thiết lập kế hoạch không hợp lệ."))
}

fn rerun(a: &Arc<App>, p: &[String], b: Bytes) -> Reply {
    let now = Instant::now();
    let v = a.view(&p[0])?;
    if v.snap.state.active() {
        return Err(Error::conflict("Kế hoạch đang chạy hoặc đang chờ."));
    }
    let mut changes = if b.is_empty() {
        serde_json::Map::new()
    } else {
        body(&b)?
    };
    let mut meta = store::Metadata::new(v.meta.order_name);
    meta.name = changes
        .remove("name")
        .map(plan_name)
        .transpose()?
        .unwrap_or(v.meta.name);
    meta.parent_id = Some(p[0].clone());
    let mut merged = json!(v.snap.settings);
    if let Some(l) = changes.remove("limits") {
        let fields = l
            .as_object()
            .ok_or_else(|| Error::bad("Giới hạn không hợp lệ."))?;
        for (key, value) in fields {
            if merged["limits"].get(key).is_none() {
                return Err(Error::bad(format!("Không có thiết lập {key}.")));
            }
            merged["limits"][key] = value.clone();
        }
    }
    if let Some(mode) = changes.remove("mode") {
        merged["mode"] = mode;
    }
    if merged["mode"] != "free" {
        merged.as_object_mut().unwrap().remove("angles");
    }
    for (key, value) in changes {
        if !matches!(key.as_str(), "angles" | "max_minutes") {
            return Err(Error::bad(format!("Không có thiết lập {key}.")));
        }
        merged[key] = value;
    }
    let settings = parse_settings(merged)?;
    let key = a.enqueue(settings, now, meta, Some(v.snap))?;
    ok(json!({"plan_id":key,"parent_id":p[0]}))
}

fn plans(a: &Arc<App>, _: &[String], b: Bytes) -> Reply {
    let now = Instant::now();
    let mut fields: serde_json::Map<String, Value> = body(&b)?;
    let order_name = fields
        .remove("order_name")
        .map(|n| trimmed(n, 120))
        .transpose()?;
    let settings = parse_settings(Value::Object(fields))?;
    ok(json!({"plan_id":a.enqueue(settings,now,store::Metadata::new(order_name),None)?}))
}
#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct Continue {
    #[serde(default = "store::default_minutes")]
    max_minutes: u32,
}
fn resume(a: &Arc<App>, p: &[String], b: Bytes) -> Reply {
    let minutes = if b.is_empty() {
        store::default_minutes()
    } else {
        body::<Continue>(&b)?.max_minutes
    };
    a.resume(&p[0], store::minutes(minutes)?)?;
    ok(json!({"plan_id":p[0]}))
}
fn common(c: &Choice, all: &[Choice]) -> Value {
    let mut v = json!({"key":c.key,"name":c.name(all),"edited":c.edited});
    if c.reference {
        v["reference"] = json!(true);
    }
    if let Some(k) = &c.same_as {
        v["same_as"] = json!(k)
    }
    v
}
fn status(a: &Arc<App>, p: &[String], _: Bytes) -> Reply {
    let v = a.view(&p[0])?;
    let s = &v.snap;
    let step = match s.state {
        Phase::Queued => "Đang chờ",
        Phase::Running => "Đang giác sơ đồ",
        Phase::Stopped => "Đã dừng",
        Phase::Done => "Đã hoàn thành",
        Phase::Failed => s.error.as_deref().unwrap_or("Không lập được kế hoạch."),
    };
    let options: Vec<_> = s
        .options
        .iter()
        .zip(v.scores.iter())
        .map(|(c, m)| {
            let mut row = common(c, &s.options);
            row["valid"] = json!(c.valid);
            row["efficiency"] = json!(m.efficiency);
            row["total_m"] = json!(m.total_m);
            row["markers"] = json!(m.markers);
            row["spreads"] = json!(m.spreads);
            row
        })
        .collect();
    let best = v.best.as_ref().map(|x| &x.key);
    let mut reply = json!({"state":s.state,"step":step,"queue_place":v.place,"elapsed_s":v.elapsed,"best":best,"proposed":bounds(s.proposed()),"options":options});
    if let Some(warning) = &s.warning {
        reply["warning"] = json!(warning);
    } else if v.meta_failed {
        reply["warning"] =
            json!("Không lưu được thông tin kế hoạch. Hãy lưu lại tên hoặc trạng thái ghim.");
    }
    ok(reply)
}
fn marker(o: &Order, m: &Marker, i: usize, spreads: &[u32], pct: f64) -> Value {
    let ratio: Vec<_> = o
        .sizes
        .iter()
        .zip(&m.ratio)
        .filter(|&(_, &n)| n > 0)
        .map(|(s, n)| json!({"size":s,"sets":n}))
        .collect();
    let poses: Vec<_> = m
        .placed
        .iter()
        .map(|p| {
            let piece = &o.pieces[p.key.piece];
            json!({
                "size":o.sizes[piece.size], "piece_id":piece.id,
                "angle":if p.rot==Rot::R0{0}else{180}, "set_id":p.key.set,
                "copy":p.key.copy, "tx":p.tx, "ty":p.ty, "locked":p.locked
            })
        })
        .collect();
    json!({
        "marker_id":i+1, "ratio":ratio, "placements":poses, "spreads":spreads,
        "length_m":m.length/1000., "efficiency":pct
    })
}
fn detail(v: &View, key: &str) -> Reply {
    let s = &v.snap;
    let c = &s.options[s.index(key)?];
    let m = metrics(&v.order, &c.plan, v.elapsed / 60.);
    let by_size: Vec<_> = v
        .order
        .sizes
        .iter()
        .zip(&m.consumption_by_size_m)
        .map(|(size, x)| json!({"size":size,"m":x}))
        .collect();
    let markers: Vec<_> = c
        .plan
        .lines
        .iter()
        .enumerate()
        .map(|(i, l)| marker(&v.order, &l.marker, i, &l.spreads, m.efficiencies_pct[i]))
        .collect();
    let mut row = common(c, &s.options);
    row["mode"] = json!(s.settings.mode);
    row["width"] = json!(v.order.width);
    row["proposed"] = bounds(s.proposed());
    row["metrics"] = json!({
        "markers":m.marker_count, "spreads":m.spread_count, "total_m":m.fabric_m,
        "avg_m":m.average_m, "per_size_m":by_size, "waste_m":m.waste_m,
        "minutes":m.minutes, "efficiency":m.overall_efficiency_pct
    });
    row["markers"] = json!(markers);
    ok(row)
}
fn download(a: &Arc<App>, p: &[String], _: Bytes) -> Reply {
    let v = a.view(&p[0])?;
    let s = &v.snap;
    let c = &s.options[s.index(&p[1])?];
    let text = c
        .checked_export(&v.order, &s.settings)
        .map_err(|e| Error::internal(format!("Không thể xuất tệp. {e}")))?;
    let name = format!("attachment; filename=\"hpfn-{}-{}.json\"", p[0], c.key);
    Ok((
        [
            (header::CONTENT_TYPE, "application/json"),
            (header::CONTENT_DISPOSITION, &name),
        ],
        text,
    )
        .into_response())
}

#[derive(Deserialize)]
struct Count {
    size: String,
    sets: u32,
}
fn counts(o: &Order, rows: Vec<Count>) -> Result<Vec<u32>> {
    let mut v = vec![0; o.sizes.len()];
    for row in rows {
        let i = o
            .sizes
            .iter()
            .position(|s| s == &row.size)
            .ok_or_else(|| Error::bad(format!("Không có cỡ {}.", row.size)))?;
        if v[i] != 0 || row.sets == 0 {
            return Err(Error::bad("Tỷ lệ cần số bộ dương và không được lặp cỡ."));
        }
        v[i] = row.sets;
    }
    if !(1..=1000).contains(&v.iter().copied().map(u64::from).sum::<u64>()) {
        return Err(Error::bad("Tỷ lệ phải có từ 1 đến 1.000 bộ."));
    }
    Ok(v)
}
#[derive(Deserialize)]
struct Pose {
    size: String,
    piece_id: String,
    set_id: u32,
    copy: u32,
    angle: f64,
    tx: f64,
    ty: f64,
    #[serde(default)]
    locked: bool,
}
#[derive(Deserialize)]
struct Layout {
    ratio: Vec<Count>,
    placements: Vec<Pose>,
}
impl Layout {
    fn build(self, o: &Order, mode: Mode, checking: bool) -> Result<(Marker, HashSet<Key>)> {
        if self.placements.len() > 1500 {
            return Err(Error::bad("Mỗi sơ đồ chỉ nhận tối đa 1.500 vị trí."));
        }
        let ratio = counts(o, self.ratio)?;
        let pieces: HashMap<_, _> = o
            .pieces
            .iter()
            .enumerate()
            .map(|(i, p)| ((o.sizes[p.size].as_str(), p.id.as_str()), i))
            .collect();
        let mut m = Marker {
            ratio,
            mode,
            placed: vec![],
            length: 0.,
        };
        let mut seen = HashSet::new();
        let mut repeats = HashSet::new();
        let mut spare = HashMap::new();
        let mut poses = Vec::new();
        for p in self.placements {
            let &piece = pieces
                .get(&(p.size.as_str(), p.piece_id.as_str()))
                .ok_or_else(|| {
                    Error::bad(format!("Không có chi tiết {}/{}.", p.size, p.piece_id))
                })?;
            let key = Key {
                piece,
                set: p.set_id,
                copy: p.copy,
            };
            let duplicate = !seen.insert(key);
            if duplicate && !checking {
                return Err(Error::bad("Có chi tiết bị lặp."));
            }
            poses.push((p, key, duplicate));
        }
        for (p, mut key, duplicate) in poses {
            let piece = &o.pieces[key.piece];
            if duplicate {
                let n = spare.entry((key.set, key.piece)).or_insert(piece.quantity);
                key.copy = *n;
                while !seen.insert(key) {
                    *n = n
                        .checked_add(1)
                        .ok_or_else(|| Error::bad("Không còn số bản sao dự phòng."))?;
                    key.copy = *n;
                }
                repeats.insert(key);
            }
            let rot = rotation(p.angle)?;
            for &[x, _] in &piece.vertices {
                m.length = m
                    .length
                    .max(if rot == Rot::R0 { p.tx + x } else { p.tx - x });
            }
            m.placed.push(Placed {
                key,
                rot,
                tx: p.tx,
                ty: p.ty,
                locked: p.locked,
            });
        }
        Ok((m, repeats))
    }
}
fn edit(a: &Arc<App>, p: &[String], b: Bytes) -> Reply {
    let mut v = a.view(&p[0])?;
    if v.snap.state.active() {
        return Err(Error::conflict("Hãy dừng kế hoạch trước khi sửa sơ đồ."));
    }
    let mut s = (*v.snap).clone();
    let index = s.index(&p[1])?;
    let i = p[2]
        .parse::<usize>()
        .ok()
        .and_then(|i| i.checked_sub(1))
        .ok_or_else(|| Error::bad("Mã sơ đồ không hợp lệ."))?;
    let line = s.options[index]
        .plan
        .lines
        .get_mut(i)
        .ok_or_else(|| Error::missing("Không tìm thấy sơ đồ."))?;
    let (m, _) = body::<Layout>(&b)?.build(&v.order, s.settings.mode, false)?;
    if m.ratio != line.marker.ratio {
        return Err(Error::bad("Phải giữ nguyên tỷ lệ của sơ đồ."));
    }
    check_marker(&v.order, &m, &s.settings.limits).map_err(|e| {
        Error::bad(problem_text(
            &v.order,
            &at_marker(e[0].clone(), i as u32 + 1),
        ))
    })?;
    line.marker = m;
    v.snap = a.edit(&p[0], &v, s, index)?;
    detail(&v, &p[1])
}

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct NestBody {
    order_id: String,
    mode: Mode,
    ratio: Option<Vec<Count>>,
    max_sets: Option<u32>,
    table_len: Option<f64>,
    seconds: u32,
}
fn submit(
    a: &Arc<App>,
    o: Arc<Order>,
    limits: Limits,
    mode: Mode,
    ratio: Vec<u32>,
    start: Option<Vec<Placed>>,
    seconds: u32,
) -> Reply {
    if !(5..=300).contains(&seconds) {
        return Err(Error::bad("Thời gian giác phải từ 5 đến 300 giây."));
    }
    if limits
        .max_sets
        .is_some_and(|n| ratio.iter().sum::<u32>() > n)
    {
        return Err(Error::bad("Tỷ lệ vượt giới hạn số bộ."));
    }
    let req = NestRequest {
        ratio,
        mode,
        symmetric: start.is_none(),
        start,
        max_len: limits.table_len,
        seed: rand::random(),
        seconds: seconds.into(),
    };
    ok(json!({"nest_id":a.nest(o,limits,req)?}))
}
fn nest(a: &Arc<App>, _: &[String], b: Bytes) -> Reply {
    let n: NestBody = body(&b)?;
    let o = a.input(&n.order_id)?.order;
    let limits = store::limits(Limits {
        max_plies: None,
        max_sets: n.max_sets,
        table_len: n.table_len,
    })?;
    let ratio = n
        .ratio
        .map(|r| counts(&o, r))
        .transpose()?
        .unwrap_or_default();
    submit(a, o, limits, n.mode, ratio, None, n.seconds)
}
fn nest_status(a: &Arc<App>, p: &[String], _: Bytes) -> Reply {
    let v = a.nest_view(&p[0])?;
    let m = v
        .result
        .as_ref()
        .map(|m| marker(&v.order, m, 0, &[], efficiency(&v.order, m)));
    let mut reply = json!({"state":v.state,"elapsed_s":v.elapsed,"marker":m});
    if let Some(e) = v.error {
        reply["error"] = json!(e);
        reply["code"] = json!("nest_failed")
    }
    ok(reply)
}
#[derive(Deserialize)]
struct Submitted {
    order_id: Option<String>,
    plan_id: Option<String>,
    mode: Option<Mode>,
    seconds: Option<u32>,
    ratio: Vec<Count>,
    placements: Vec<Pose>,
}
fn layout(a: &Arc<App>, b: Bytes, renest: bool) -> Reply {
    let r: Submitted = body(&b)?;
    let (o, mode, limits) = if let Some(id) = r.plan_id {
        let v = a.view(&id)?;
        let s = &v.snap.settings;
        if r.order_id.is_some_and(|x| x != s.order_id) || r.mode.is_some_and(|x| x != s.mode) {
            return Err(Error::bad("Đơn hàng hoặc chế độ khác với kế hoạch."));
        }
        (v.order, s.mode, s.limits)
    } else {
        let id = r.order_id.ok_or_else(|| Error::bad("Thiếu mã đơn hàng."))?;
        (
            a.input(&id)?.order,
            r.mode.ok_or_else(|| Error::bad("Thiếu chế độ giác."))?,
            Limits::default(),
        )
    };
    let (m, duplicates) = Layout {
        ratio: r.ratio,
        placements: r.placements,
    }
    .build(&o, mode, !renest)?;
    if renest {
        let issues = check_marker(&o, &m, &limits).err().unwrap_or_default();
        if let Some(e) = issues.iter().find(|e| {
            matches!(
                e,
                Problem::Set { .. } | Problem::Surplus { .. } | Problem::Missing { .. }
            )
        }) {
            return Err(Error::bad(problem_text(&o, e)));
        }
        return submit(
            a,
            o,
            limits,
            mode,
            m.ratio,
            Some(m.placed),
            r.seconds
                .ok_or_else(|| Error::bad("Thiếu thời gian giác."))?,
        );
    }
    let idx: HashMap<_, _> = m
        .placed
        .iter()
        .enumerate()
        .map(|(i, p)| (p.key, i))
        .collect();
    let mut actual = HashMap::<_, u32>::new();
    let sets: Vec<_> = m
        .ratio
        .iter()
        .enumerate()
        .flat_map(|(i, &n)| std::iter::repeat_n(i, n as usize))
        .collect();
    const MAX_PROBLEMS: usize = 500;
    let mut errors = vec![];
    let mut more = false;
    let mut area = 0.;
    for (i, p) in m.placed.iter().enumerate() {
        let k = p.key;
        let item = &o.pieces[k.piece];
        if sets.get(k.set.wrapping_sub(1) as usize) != Some(&item.size) {
            if errors.len() == MAX_PROBLEMS {
                more = true;
            } else {
                errors.push(json!({"kind":"set","a":i}))
            }
        }
        if k.copy < item.quantity {
            *actual.entry((k.set, k.piece)).or_default() += 1
        }
        area += crate::geom::area(&item.vertices);
    }
    let mut incomplete = vec![];
    for (i, size) in sets.into_iter().enumerate() {
        let set = (i + 1) as u32;
        let missing: Vec<_> = o
            .pieces
            .iter()
            .enumerate()
            .filter(|(j, p)| {
                p.size == size && actual.get(&(set, *j)).copied().unwrap_or(0) < p.quantity
            })
            .map(|(_, p)| &p.id)
            .collect();
        if !missing.is_empty() {
            incomplete.push(json!({"set_id":set,"size":o.sizes[size],"missing":missing}))
        }
    }
    let (issues, truncated) =
        hpfn_planner::check_marker_limited(&o, &m, &limits, MAX_PROBLEMS - errors.len(), |e| {
            !matches!(e, Problem::Missing { .. } | Problem::Set { .. })
        });
    more |= truncated;
    for e in issues {
        let problem = match e {
            Problem::Surplus { key, .. } => {
                json!({"kind":if duplicates.contains(&key){"duplicate"}else{"surplus"},"a":idx[&key]})
            }
            Problem::Direction { key, .. } => json!({"kind":"direction","a":idx[&key]}),
            Problem::Shape { key, .. } => json!({"kind":"shape","a":idx[&key]}),
            Problem::Outside { key, .. } => json!({"kind":"outside","a":idx[&key]}),
            Problem::Overlap { a, b, .. } => json!({"kind":"overlap","a":idx[&a],"b":idx[&b]}),
            Problem::TooLong { .. } => json!({"kind":"too_long"}),
            Problem::TooManySets { .. } => json!({"kind":"too_many_sets"}),
            _ => return Err(Error::bad(problem_text(&o, &e))),
        };
        errors.push(problem);
    }
    let pct = if m.length > 0. {
        area * 100. / (m.length * o.width)
    } else {
        0.
    };
    let mut reply = json!({
        "ok":errors.is_empty()&&incomplete.is_empty(), "length_m":m.length/1000.,
        "efficiency":pct, "problems":errors, "incomplete_sets":incomplete
    });
    if more {
        reply["more_problems"] = json!(true);
    }
    ok(reply)
}
