use hpfn_planner::*;
use serde_json::{Value, json};

fn order() -> Value {
    json!({"W":100,"L":7,"order":{"S":3},"pieces":[
        {"size":"S","id":"R<&>","quantity":1,"vertices":[[0,0],[20,0],[20,10],[0,10]]}
    ]})
}

#[test]
fn planner_fixture() {
    let (o, _) = parse_order(&order().to_string()).unwrap();
    let p = fallback::plan_zero(
        &o,
        Mode::One,
        &Limits {
            max_plies: Some(2),
            ..Default::default()
        },
    )
    .unwrap();
    let bytes = export(&o, &p);
    println!("{bytes}");
    assert_eq!(
        check_export(&o, Mode::One, &Limits::default(), &bytes)
            .unwrap()
            .produced,
        [3]
    );
    assert_eq!(metrics(&o, &p, 0.).fabric_m, 0.06);
}

use axum::{
    Router,
    body::{Body, to_bytes},
    http::Request,
};
use hpfn::web;
use std::{
    path::PathBuf,
    sync::{
        Arc,
        atomic::{AtomicBool, AtomicUsize, Ordering::SeqCst},
    },
    time::{Duration, Instant},
};
use tower::ServiceExt;

struct Dir(PathBuf);
impl Dir {
    fn new() -> Self {
        Self(std::env::temp_dir().join(format!("hpfn-web-{:016x}", rand::random::<u64>())))
    }
    fn app(&self, n: impl Nester + Send + 'static) -> Router {
        let options = SearchOptions {
            threads: 2,
            close_at_floor: false,
            ..Default::default()
        };
        web::router_with_options("web-final".into(), self.0.clone(), options, Arc::new(n)).unwrap()
    }
}
impl Drop for Dir {
    fn drop(&mut self) {
        let _ = std::fs::remove_dir_all(&self.0);
    }
}

#[derive(Clone, Default)]
struct Fake(Arc<AtomicUsize>);
impl Nester for Fake {
    fn nest(&self, o: &Order, r: &NestRequest, stop: &AtomicBool) -> Result<Marker, NestError> {
        // Plan fixture blocks until cancellation. Standalone jobs use five seconds.
        if r.seconds > 5. {
            self.0.fetch_add(1, SeqCst);
            while !stop.load(SeqCst) {
                std::thread::sleep(Duration::from_millis(2))
            }
            return Err(NestError::Cancelled);
        }
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        if let Some(start) = &r.start {
            m.placed = start.clone();
            m.length = m
                .placed
                .iter()
                .map(|p| p.tx + if p.rot == Rot::R0 { 20. } else { 0. })
                .fold(0., f64::max);
        }
        Ok(m)
    }
}

fn example(name: &str) -> Value {
    let doc = include_str!("../docs/final-ui-api.md");
    let body = doc
        .split_once(name)
        .unwrap()
        .1
        .split_once("```json")
        .unwrap()
        .1
        .split_once("```")
        .unwrap()
        .0;
    serde_json::from_str(body).unwrap()
}
fn keys(actual: &Value, sample: &Value) {
    if let Some(obj) = sample.as_object() {
        assert_eq!(
            actual.as_object().unwrap().keys().collect::<Vec<_>>(),
            obj.keys().collect::<Vec<_>>(),
            "{actual}"
        );
        for (k, v) in obj {
            keys(&actual[k], v)
        }
    } else if let Some(a) = sample.as_array() {
        for (x, y) in actual.as_array().unwrap().iter().zip(a) {
            keys(x, y)
        }
    }
}
async fn raw(
    app: &Router,
    method: &str,
    path: &str,
    body: String,
    status: u16,
) -> (axum::http::HeaderMap, String) {
    let r = app
        .clone()
        .oneshot(
            Request::builder()
                .method(method)
                .uri(path)
                .header("content-type", "application/json")
                .body(Body::from(body))
                .unwrap(),
        )
        .await
        .unwrap();
    let (parts, body) = r.into_parts();
    let s = String::from_utf8(to_bytes(body, usize::MAX).await.unwrap().to_vec()).unwrap();
    assert_eq!(parts.status.as_u16(), status, "{method} {path} {s}");
    (parts.headers, s)
}
async fn api(app: &Router, method: &str, path: &str, body: Value, status: u16) -> Value {
    let (_, s) = raw(
        app,
        method,
        &format!("/api/final{path}"),
        if body.is_null() {
            String::new()
        } else {
            body.to_string()
        },
        status,
    )
    .await;
    let v: Value = serde_json::from_str(&s).unwrap_or_else(|e| panic!("{method} {path} {s}: {e}"));
    if status >= 400 {
        keys(&v, &example("ví dụ dưới đây của"));
        assert!(
            !v["error"].as_str().unwrap().is_ascii() && v["code"].is_string(),
            "{v}"
        );
    }
    v
}
async fn get(app: &Router, path: &str) -> Value {
    api(app, "GET", path, Value::Null, 200).await
}
async fn post(app: &Router, path: &str, b: Value) -> Value {
    api(app, "POST", path, b, 200).await
}
async fn upload(app: &Router) -> Value {
    let o = post(app, "/orders", order()).await;
    keys(&o, &example("Trả về của `POST /orders`"));
    let id = o["order_id"].as_str().unwrap();
    assert!(id.len() == 16 && id.bytes().all(|c| c.is_ascii_hexdigit()));
    assert_eq!(o["table_len"], 7.);
    o["order_id"].clone()
}
fn settings(id: &Value, angle: i32) -> Value {
    json!({"order_id":id,"mode":"free","limits":{"max_plies":2,"max_sets":1,"table_len":100.0},
 "angles":[{"size":"S","id":"R<&>","angle":angle}],"max_minutes":1})
}
async fn start(app: &Router, b: Value) -> String {
    let v = post(app, "/plans", b).await;
    keys(&v, &example("Trả về của `POST /plans`"));
    format!("/plans/{}", v["plan_id"].as_str().unwrap())
}
async fn wait(app: &Router, path: &str, ready: impl Fn(&Value) -> bool) -> Value {
    let t = Instant::now();
    loop {
        let v = get(app, path).await;
        if ready(&v) {
            return v;
        }
        assert!(t.elapsed().as_secs() < 12, "{path} {v}");
        tokio::time::sleep(Duration::from_millis(10)).await;
    }
}
async fn running(app: &Router, p: &str) -> Value {
    wait(app, p, |v| v["state"] == "running" && v["best"] == "A").await
}
async fn stop(app: &Router, p: &str) {
    let v = post(app, &format!("{p}/stop"), Value::Null).await;
    keys(&v, &example("Trả về của `POST /plans/{plan_id}/stop`"));
    assert_eq!(v["state"], "stopped");
}
fn layout() -> Value {
    json!({"ratio":[{"size":"S","sets":1}],"placements":[{"set_id":1,"size":"S","piece_id":"R<&>","copy":0,"angle":0,"tx":0.0,"ty":0.0,"locked":true}]})
}

#[tokio::test]
async fn default_floor_completes_exports_continues_and_reruns() {
    let dir = Dir::new();
    let a = web::router(
        "web-final".into(),
        dir.0.clone(),
        2,
        Arc::new(Fake::default()),
    )
    .unwrap();
    let b = settings(&upload(&a).await, 0);
    let p = tokio::time::timeout(Duration::from_secs(5), async {
        let p = start(&a, b.clone()).await;
        wait(&a, &p, |v| v["state"] == "done").await;
        p
    })
    .await
    .unwrap();
    check_continued_export(&a, &format!("{p}/options/A"), &b).await;

    post(&a, &format!("{p}/continue"), json!({"max_minutes":2})).await;
    wait(&a, &p, |v| v["state"] == "done").await;
    assert_eq!(history(&a, &p).await["max_minutes"], 2);

    for (b, k) in [
        (json!({"mdoe":"one"}), "mdoe"),
        (json!({"limits":{"plies":3}}), "plies"),
    ] {
        let v = api(&a, "POST", &format!("{p}/rerun"), b, 400).await;
        assert!(v["error"].as_str().unwrap().contains(k), "{v}");
    }
    let child = rerun(&a, &p, json!({"mode":"one"})).await;
    wait(&a, &child, |v| v["state"] == "done").await;
    assert_eq!(get(&a, &format!("{child}/options/A")).await["mode"], "one");
}

/// The shade tells the direction of every piece, whatever its shape.
#[tokio::test]
async fn report_shades_follow_the_entered_angles() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    for (angle, class, other) in [(0, "r0", "r180"), (180, "r180", "r0")] {
        let p = start(&a, settings(&id, angle)).await;
        running(&a, &p).await;
        stop(&a, &p).await;
        let path = format!("{p}/options/A");
        let d = get(&a, &path).await;
        let placed: Vec<_> = d["markers"]
            .as_array()
            .unwrap()
            .iter()
            .flat_map(|m| m["placements"].as_array().unwrap())
            .collect();
        assert!(!placed.is_empty() && placed.iter().all(|x| x["angle"] == angle));
        let url = format!("/api/final{path}/report");
        let s = raw(&a, "GET", &url, String::new(), 200).await.1;
        let count = |c: &str| s.matches(&format!("<polygon class=\"{c}\"")).count();
        assert_eq!((count(class), count(other)), (placed.len(), 0));
        assert!(s.contains(&format!("· {angle}°</title>")) && s.contains(".r180{fill-opacity:.4}"));
    }
}

#[tokio::test]
async fn routes_metrics_edit_restart_export_and_report() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    assert_eq!(raw(&a, "GET", "/healthz", String::new(), 200).await.1, "ok");
    assert!(
        raw(&a, "GET", "/", String::new(), 200)
            .await
            .1
            .contains("HPFN")
    );
    let id = upload(&a).await;
    let b = settings(&id, 0);
    keys(&b, &example("Gửi lên `POST /plans`"));
    let p = start(&a, b).await;
    let v = running(&a, &p).await;
    keys(&v, &example("Trả về của `GET /plans/{plan_id}`"));
    assert_eq!(v["options"][1]["same_as"], "A");
    assert_eq!(get(&a, &format!("{p}/options/B")).await["same_as"], "A");
    let path = format!("{p}/options/A");
    let m = format!("{path}/markers/1");
    api(&a, "PUT", &m, layout(), 409).await;
    assert_eq!(
        api(&a, "POST", &format!("{p}/continue"), Value::Null, 409).await["code"],
        "conflict"
    );
    stop(&a, &p).await;
    let d = get(&a, &path).await;
    keys(&d, &example("Trả về của `GET /plans/{plan_id}/options/A`"));
    assert_eq!(d["proposed"], settings(&id, 0)["limits"]);
    assert_eq!(
        d["metrics"],
        json!({"markers":1,"spreads":2,"total_m":0.06,"efficiency":10.0,
 "avg_m":0.02,"per_size_m":[{"size":"S","m":0.02}],"waste_m":0.054,"minutes":get(&a,&p).await["elapsed_s"].as_f64().unwrap()/60.})
    );
    for (field, value) in [("tx", -1), ("tx", 99), ("angle", 180)] {
        let mut bad = layout();
        bad["placements"][0][field] = json!(value);
        api(&a, "PUT", &m, bad, 400).await;
        assert_eq!(get(&a, &path).await, d);
    }
    let mut edit = layout();
    edit["ratio"][0]["sets"] = json!(2);
    api(&a, "PUT", &m, edit.clone(), 400).await;
    edit["ratio"][0]["sets"] = json!(1);
    edit["placements"][0]["tx"] = json!(10);
    keys(&edit, &example("Gửi lên `PUT"));
    let changed = api(&a, "PUT", &m, edit, 200).await;
    keys(&changed, &example("Trả về của `PUT"));
    assert_eq!(changed["metrics"]["total_m"], 0.09);
    let row = history(&a, &p).await;
    assert_eq!(row["best"], "B");
    assert_eq!(row["best"], get(&a, &p).await["best"]);
    assert_eq!(row["total_m"], 0.06);
    assert_eq!(changed["edited"], true);
    drop(a);
    std::fs::write(dir.0.join("1111111111111111.json"), "{").unwrap();
    let a = dir.app(Fake::default());
    assert_eq!(get(&a, &path).await, changed);
    let (h, s) = raw(
        &a,
        "GET",
        &format!("/api/final{path}/export"),
        String::new(),
        200,
    )
    .await;
    assert!(h["content-disposition"].to_str().unwrap().contains(".json"));
    let mut o = parse_order(&order().to_string()).unwrap().0;
    o.pieces[0].angle = Some(Rot::R0);
    let limits = Limits {
        max_sets: Some(1),
        max_plies: Some(2),
        table_len: Some(100.),
    };
    assert_eq!(
        check_export(&o, Mode::Free, &limits, &s)
            .unwrap()
            .plan
            .lines[0]
            .marker
            .length,
        30.
    );
    let (h, s) = raw(
        &a,
        "GET",
        &format!("/api/final{path}/report"),
        String::new(),
        200,
    )
    .await;
    assert!(h["content-type"].to_str().unwrap().contains("text/html"));
    for x in [
        "A4",
        "Bảng tác nghiệp cắt",
        "bàn lẻ",
        "<svg",
        "<polygon",
        "R&lt;&amp;&gt;",
        "0.090",
    ] {
        assert!(s.contains(x), "{x} {s}")
    }
    assert!(!s.contains("R<&>") && !s.contains("src="));
}

#[tokio::test]
async fn layout_errors_name_the_order_pieces_and_sets() {
    let dir = Dir::new();
    let app = dir.app(Fake::default());
    let mut input = order();
    input["pieces"][0]["id"] = json!("R1");
    let mut second = input["pieces"][0].clone();
    second["id"] = json!("BK");
    input["pieces"].as_array_mut().unwrap().push(second);
    let id = post(&app, "/orders", input).await["order_id"].clone();
    let p = start(
        &app,
        json!({"order_id":id,"mode":"one","limits":{"max_sets":1}}),
    )
    .await;
    running(&app, &p).await;
    stop(&app, &p).await;
    let path = format!("{p}/options/A");
    let original = get(&app, &path).await;
    let mut marker = original["markers"][0].clone();
    for pose in marker["placements"].as_array_mut().unwrap() {
        pose["tx"] = json!(0);
        pose["ty"] = json!(0);
    }
    let error = api(
        &app,
        "PUT",
        &format!("{path}/markers/1"),
        marker.clone(),
        400,
    )
    .await;
    let message = error["error"].as_str().unwrap();
    for part in [
        "Sơ đồ 1",
        "chi tiết S/R1 (bộ 1)",
        "chồng lên",
        "chi tiết S/BK (bộ 1)",
    ] {
        assert!(message.contains(part), "{message}");
    }
    assert!(!message.contains('{'));
    assert_eq!(get(&app, &path).await, original);

    marker["order_id"] = id;
    marker["mode"] = json!("one");
    marker["seconds"] = json!(1);
    marker["placements"]
        .as_array_mut()
        .unwrap()
        .retain(|x| x["piece_id"] == "BK");
    let error = api(&app, "POST", "/renest", marker, 400).await;
    assert_eq!(error["error"], "Sơ đồ 1: thiếu chi tiết S/R1 (bộ 1)");
}

#[tokio::test]
async fn rounded_export_rejects_edit_without_replacing_saved_option() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut input: Value =
        serde_json::from_str(include_str!("../planner/tests/fixtures/quantity.json")).unwrap();
    for i in [1, 2] {
        input["pieces"][0]["vertices"][i][0] = json!(10.00000039);
    }
    let o = parse_order(&input.to_string()).unwrap().0;
    let id = post(&a, "/orders", input).await["order_id"].clone();
    let p = start(&a, json!({"order_id":id,"mode":"set"})).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    let path = format!("{p}/options/A");
    let old = get(&a, &path).await;
    let file = state_path(&dir, &p);
    let before = std::fs::read(&file).unwrap();

    // Same translations as failed_export_is_logged_and_previous_survives.
    let limits = Limits::default();
    let mut plan = fallback::plan_zero(&o, Mode::Set, &limits).unwrap();
    let marker = &mut plan.lines[0].marker;
    let mut edit = old["markers"][0].clone();
    for (i, tx) in [-0.0000009, 10.000001].into_iter().enumerate() {
        marker.placed[i].tx = tx;
        edit["placements"][i]["tx"] = json!(tx);
    }
    marker.length = 20.00000139;
    check_marker(&o, marker, &limits).unwrap();
    let errors = check_export(&o, Mode::Set, &limits, &export(&o, &plan)).unwrap_err();
    assert!(matches!(errors[0], Problem::Outside { .. }));
    let error = api(&a, "PUT", &format!("{path}/markers/1"), edit, 400).await;
    assert_eq!(
        error["error"],
        "Sơ đồ 1: chi tiết S/A (bộ 1) có đỉnh hoặc gai vượt biên vải"
    );
    assert_eq!(get(&a, &path).await, old);
    assert_eq!(std::fs::read(file).unwrap(), before);
}

#[tokio::test]
async fn errors_and_limits() {
    let dir = Dir::new();
    let app = dir.app(Fake::default());
    let id = upload(&app).await;
    for path in [
        "",
        "/",
        "/unknown",
        "/plans/../../test",
        "/plans/ffffffffffffffff",
        "/nest/0000000000000000",
    ] {
        api(&app, "GET", path, Value::Null, 404).await;
    }
    api(&app, "GET", "/orders", Value::Null, 405).await;
    for (body, status) in [("{".into(), 400), (" ".repeat(10 * 1024 * 1024 + 1), 413)] {
        let (_, s) = raw(&app, "POST", "/api/final/orders", body, status).await;
        keys(
            &serde_json::from_str(&s).unwrap(),
            &example("ví dụ dưới đây của"),
        );
    }
    api(&app, "POST", "/orders", json!({}), 400).await;
    for mode in ["one", "set"] {
        let mut b = settings(&id, 0);
        b["mode"] = json!(mode);
        api(&app, "POST", "/plans", b, 400).await;
    }
    for n in [0, 61] {
        let mut b = settings(&id, 0);
        b["max_minutes"] = json!(n);
        api(&app, "POST", "/plans", b, 400).await;
    }
    for (k, x) in [
        ("angle", json!(90)),
        ("angle", json!(90.5)),
        ("id", json!("bad")),
        ("size", json!("XL")),
    ] {
        let mut b = settings(&id, 0);
        b["angles"][0][k] = x.clone();
        let v = api(&app, "POST", "/plans", b, 400).await;
        assert!(
            v["error"]
                .as_str()
                .unwrap()
                .contains(x.to_string().trim_matches('"'))
        );
    }
    for (at, k) in [("", "table_len"), ("/limits", "plies")] {
        let mut b = settings(&id, 0);
        b["limits"] = json!({});
        b.pointer_mut(at).unwrap()[k] = json!(3);
        let v = api(&app, "POST", "/plans", b, 400).await;
        assert!(v["error"].as_str().unwrap().contains(k));
    }
    // A wrong name is told before anything that follows from it.
    let b = json!({"order_id":id,"mdoe":"free","angles":[{"size":"S","piece_id":"p","angle":0}]});
    let v = api(&app, "POST", "/plans", b, 400).await;
    assert!(v["error"].as_str().unwrap().contains("mdoe"));
    let b = json!({"order_id":id,"mode":"set","ratio":null,"seconds":5,"limits":{"table_len":3}});
    api(&app, "POST", "/nest", b, 400).await;
    for n in [4, 301] {
        api(
            &app,
            "POST",
            "/nest",
            json!({"order_id":id,"mode":"set","ratio":null,"seconds":n}),
            400,
        )
        .await;
    }
    let mut b = layout();
    b["order_id"] = id;
    b["mode"] = json!("free");
    let mut big = b.clone();
    big["ratio"][0]["sets"] = json!(1001);
    api(&app, "POST", "/check", big, 400).await;
    b["placements"] = json!(vec![b["placements"][0].clone(); 5001]);
    api(&app, "POST", "/check", b, 400).await;
}

#[tokio::test]
async fn queue_and_recovery() {
    let dir = Dir::new();
    let fake = Fake::default();
    let app = dir.app(fake.clone());
    let id = upload(&app).await;
    let mut b = settings(&id, 0);
    b.as_object_mut().unwrap().remove("max_minutes");
    b["limits"]["max_sets"] = json!(2);
    let p = start(&app, b.clone()).await;
    running(&app, &p).await;
    let mut queue = vec![];
    for i in 1..=20 {
        let q = start(&app, b.clone()).await;
        assert_eq!(get(&app, &q).await["queue_place"], i);
        queue.push(q);
    }
    assert_eq!(fake.0.load(SeqCst), 2);
    api(&app, "POST", "/plans", b.clone(), 429).await;
    stop(&app, &queue[0]).await;
    assert_eq!(get(&app, &queue[1]).await["queue_place"], 1);
    let q = start(&app, b).await;
    assert_eq!(get(&app, &q).await["queue_place"], 20);
    let restored = dir.app(Fake::default());
    for path in [&p, &queue[0], &queue[1]] {
        assert_eq!(get(&restored, path).await["state"], "stopped")
    }
    assert_eq!(
        get(&restored, &format!("{p}/options/A")).await["metrics"]["total_m"],
        0.06
    );
    api(
        &restored,
        "GET",
        &format!("{p}/options/X"),
        Value::Null,
        400,
    )
    .await;
    drop(restored);
    let waited = get(&app, &queue[1]).await["elapsed_s"].as_f64().unwrap();
    stop(&app, &p).await;
    running(&app, &queue[1]).await;
    assert_eq!(get(&app, &queue[2]).await["queue_place"], 1);
    for path in queue.iter().skip(2).chain([&q]) {
        stop(&app, path).await
    }
    stop(&app, &queue[1]).await;
    assert!(
        get(&app, &format!("{}/options/A", queue[1])).await["metrics"]["minutes"]
            .as_f64()
            .unwrap()
            * 60.
            >= waited
    );
}

#[tokio::test]
async fn indexed_problems_complete_missing_list_and_latency() {
    let dir = Dir::new();
    let app = dir.app(Fake::default());
    let mut o = order();
    o["pieces"][0]["quantity"] = json!(2);
    for id in ["X", "Y"] {
        let mut row = order()["pieces"][0].clone();
        row["id"] = json!(id);
        o["pieces"].as_array_mut().unwrap().push(row);
    }
    let id = post(&app, "/orders", o).await["order_id"].clone();
    let mut b = layout();
    b["order_id"] = id;
    b["mode"] = json!("one");
    let mut x = b["placements"][0].clone();
    x["tx"] = json!(-1);
    b["placements"] = json!([x, x, x]);
    let v = post(&app, "/check", b).await;
    let mut sample = example("Trả về của `POST /check`");
    let shapes = sample["problems"].clone();
    sample["problems"] = json!(
        v["problems"]
            .as_array()
            .unwrap()
            .iter()
            .map(|p| &shapes[usize::from(p["kind"] != "overlap")])
            .collect::<Vec<_>>()
    );
    keys(&v, &sample);
    assert_eq!(
        v["incomplete_sets"][0]["missing"],
        json!(["R<&>", "X", "Y"])
    );
    let errors = v["problems"].as_array().unwrap();
    for i in 0..3 {
        assert!(errors.contains(&json!({"kind":"outside","a":i})))
    }
    for i in 1..3 {
        assert!(errors.contains(&json!({"kind":"duplicate","a":i})))
    }
    assert_eq!(
        errors
            .iter()
            .filter(|e| e["kind"] == "overlap" && e["a"] != e["b"])
            .count(),
        3
    );
    let mut b = layout();
    b["order_id"] = upload(&app).await;
    b["mode"] = json!("set");
    b["ratio"][0]["sets"] = json!(200);
    b["placements"] = json!(
        (1..=200)
            .map(|i| {
                let mut p = x.clone();
                p["tx"] = json!(i * 20);
                p["set_id"] = json!(i);
                p
            })
            .collect::<Vec<_>>()
    );
    let t = Instant::now();
    let v = post(&app, "/check", b).await;
    println!("200 placements {:?}", t.elapsed());
    assert!(t.elapsed() < Duration::from_millis(200));
    assert_eq!(v["ok"], true);
    assert_eq!(v["length_m"], 4.02);
    assert!((v["efficiency"].as_f64().unwrap() - 40000. / 4020.).abs() < 1e-9);
}

async fn nested(a: &Router, path: &str, b: Value) -> Value {
    let v = post(a, path, b).await;
    keys(&v, &example(&format!("Trả về của `POST {path}`")));
    let path = format!("/nest/{}", v["nest_id"].as_str().unwrap());
    let v = wait(a, &path, |v| v["state"] != "running").await;
    assert_eq!(v["state"], "done", "{v}");
    keys(&v, &example("Trả về của `GET /nest/{nest_id}`"));
    v["marker"].clone()
}
#[tokio::test]
async fn opposite_angles_and_plan_precedence() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let p = start(&a, settings(&id, 0)).await;
    running(&a, &p).await;
    let q = start(&a, settings(&id, 180)).await;
    for (path, angle) in [(&p, 0), (&q, 180)] {
        let mut b = layout();
        b["order_id"] = id.clone();
        b["mode"] = json!("free");
        b["plan_id"] = json!(&path[7..]);
        keys(&b, &example("`POST /check` và `POST /renest`"));
        assert_eq!(post(&a, "/check", b.clone()).await["ok"], angle == 0);
        if angle == 180 {
            let x = &mut b["placements"][0];
            x["angle"] = json!(180);
            x["tx"] = json!(33.125);
            x["ty"] = json!(10.0);
        }
        let mut long = b.clone();
        long["placements"][0]["tx"] = json!(101);
        assert_eq!(
            post(&a, "/check", long).await["problems"][0]["kind"],
            "too_long"
        );
        b["seconds"] = json!(5);
        for (field, value) in [("mode", "one"), ("order_id", "123456789abcdef0")] {
            let mut bad = b.clone();
            bad[field] = json!(value);
            for route in ["/check", "/renest"] {
                api(&a, "POST", route, bad.clone(), 400).await;
            }
        }
        assert_eq!(
            nested(&a, "/renest", b.clone()).await["placements"],
            b["placements"]
        );
    }
    stop(&a, &p).await;
    running(&a, &q).await;
    stop(&a, &q).await;
    for (path, angle) in [(&p, 0), (&q, 180)] {
        assert_eq!(
            get(&a, &format!("{path}/options/A")).await["markers"][0]["placements"][0]["angle"],
            angle
        );
    }
}
#[tokio::test]
async fn nest_alternates_symmetry_only_without_a_start() {
    #[derive(Clone, Default)]
    struct Recording(Arc<std::sync::Mutex<Vec<NestRequest>>>);
    impl Nester for Recording {
        fn nest(&self, o: &Order, r: &NestRequest, stop: &AtomicBool) -> Result<Marker, NestError> {
            self.0.lock().unwrap().push(r.clone());
            Fake::default().nest(o, r, stop)
        }
    }

    let dir = Dir::new();
    let calls = Recording::default();
    let a = dir.app(calls.clone());
    let mut b = json!({"order_id":upload(&a).await,"mode":"set","ratio":[{"size":"S","sets":2}],"seconds":5});
    for (path, started, expected) in [
        ("/nest", false, [true, false, true, false]),
        ("/renest", true, [false; 4]),
    ] {
        let marker = nested(&a, path, b.clone()).await;
        b["placements"] = marker["placements"].clone();
        let mut tries = std::mem::take(&mut *calls.0.lock().unwrap());
        assert_eq!(tries.len(), expected.len());
        // Four concurrent lanes get consecutive seeds, even across u64 wraparound.
        let anchor = tries[0].seed;
        tries.sort_by_key(|t| t.seed.wrapping_sub(anchor) as i64);
        for (i, t) in tries.iter().enumerate() {
            assert_eq!(t.seed, tries[0].seed.wrapping_add(i as u64));
            assert_eq!(t.start.is_some(), started);
            assert_eq!(t.symmetric, expected[i]);
        }
    }
}

#[tokio::test]
async fn compact_once_after_standalone_ranking() {
    #[derive(Clone, Default)]
    struct Finish(Arc<AtomicUsize>);
    impl Nester for Finish {
        fn nest(&self, o: &Order, r: &NestRequest, _: &AtomicBool) -> Result<Marker, NestError> {
            assert!(r.seconds <= 4.5);
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            let offset = 1. + (r.seed % 4) as f64;
            m.placed[0].tx += offset;
            m.length += offset;
            Ok(m)
        }

        fn compact(
            &self,
            _: &Order,
            m: &Marker,
            _: &Limits,
            deadline: Instant,
            _: &AtomicBool,
        ) -> Option<Marker> {
            self.0.fetch_add(1, SeqCst);
            assert_eq!(m.length, 21.);
            assert!(deadline <= Instant::now() + Duration::from_millis(500));
            let mut short = m.clone();
            short.placed[0].tx = 0.;
            short.length = 20.;
            Some(short)
        }
    }
    let dir = Dir::new();
    let n = Finish::default();
    let a = dir.app(n.clone());
    let mut b =
        json!({"order_id":upload(&a).await,"mode":"set","ratio":layout()["ratio"],"seconds":5});
    for path in ["/nest", "/renest"] {
        let m = nested(&a, path, b.clone()).await;
        assert_eq!(m["length_m"], 0.020);
        b["placements"] = m["placements"].clone();
    }
    assert_eq!(n.0.load(SeqCst), 2);
}

#[tokio::test]
async fn real_sparrow() {
    let dir = Dir::new();
    let a = dir.app(hpfn::nest::SparrowNester::default());
    let b = json!({"order_id":upload(&a).await,"mode":"set","ratio":[{"size":"S","sets":1}],"max_sets":null,"table_len":null,"seconds":5});
    keys(&b, &example("`POST /nest`. Để"));
    let m = nested(&a, "/nest", b).await;
    assert_eq!(m["placements"].as_array().unwrap().len(), 1);
}

#[tokio::test]
async fn missing_option_and_rejected_export() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut o = order();
    o["order"]["M"] = json!(1);
    // One piece per shelf, so the table is too short for both sizes together.
    o["W"] = json!(19);
    let mut row = o["pieces"][0].clone();
    row["size"] = json!("M");
    o["pieces"].as_array_mut().unwrap().push(row);
    let id = post(&a, "/orders", o).await["order_id"].clone();
    let p = start(
        &a,
        json!({"order_id":id,"mode":"set","limits":{"table_len":20}}),
    )
    .await;
    let v = running(&a, &p).await;
    assert!(
        !v["options"]
            .as_array()
            .unwrap()
            .iter()
            .any(|c| c["key"] == "C")
    );
    let err = api(&a, "GET", &format!("{p}/options/C"), Value::Null, 404).await;
    assert!(err["error"].as_str().unwrap().contains("trừ lùi"));
    stop(&a, &p).await;
    let d = get(&a, &format!("{p}/options/A")).await;
    assert_eq!(
        d["proposed"],
        json!({"max_sets":1,"max_plies":3,"table_len":20.0})
    );
    drop(a);
    let file = dir.0.join(format!("{}.json", &p[7..]));
    let mut s: Value = serde_json::from_slice(&std::fs::read(&file).unwrap()).unwrap();
    assert_eq!(s["settings"]["max_minutes"], 15);
    let original = d["markers"][0].clone();
    s["options"][0]["plan"][0]["placed"][0]["tx"] = json!(-1);
    std::fs::write(&file, s.to_string()).unwrap();
    let a = dir.app(Fake::default());
    let e = api(
        &a,
        "GET",
        &format!("{p}/options/A/export"),
        Value::Null,
        500,
    )
    .await;
    let message = e["error"].as_str().unwrap();
    assert!(
        message.contains("vượt biên") && message.contains("R<&> (bộ 1)"),
        "{e}"
    );
    assert!(!message.contains('{'));
    let status = get(&a, &p).await;
    assert_eq!(status["state"], "stopped");
    assert_eq!(status["options"][0]["valid"], false);
    assert_eq!(status["options"][1]["valid"], true);
    assert_eq!(status["best"], "B");

    // A valid second marker cannot repair a bad first marker.
    let path = format!("{p}/options/A/markers");
    api(
        &a,
        "PUT",
        &format!("{path}/2"),
        d["markers"][1].clone(),
        400,
    )
    .await;
    assert_eq!(read_state(&dir, &p), s);
    drop(a);
    s["options"].as_array_mut().unwrap().truncate(1);
    std::fs::write(file, s.to_string()).unwrap();
    let a = dir.app(Fake::default());
    assert_eq!(get(&a, &p).await["best"], Value::Null);
    api(&a, "PUT", &format!("{path}/1"), original, 200).await;
    let repaired = get(&a, &p).await;
    assert_eq!(repaired["options"][0]["valid"], true);
    assert_eq!(repaired["best"], "A");
}

#[derive(Clone, Default)]
struct Racing {
    entered: Arc<AtomicUsize>,
    release: Arc<AtomicBool>,
    plans: Arc<AtomicUsize>,
}
impl Nester for Racing {
    fn nest(&self, o: &Order, r: &NestRequest, stop: &AtomicBool) -> Result<Marker, NestError> {
        if r.seconds > 5. {
            if self.plans.fetch_add(1, SeqCst) == 0 {
                panic!("one plan seed")
            }
            return Fake::default().nest(o, r, stop);
        }
        self.entered.fetch_add(1, SeqCst);
        let t = Instant::now();
        while !self.release.load(SeqCst) && t.elapsed().as_secs() < 5 {
            std::thread::sleep(Duration::from_millis(2));
        }
        if r.mode == Mode::One {
            panic!("standalone worker")
        }
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        // For a fixed mix the unshifted seed is invalid. Of the rest 21 mm wins.
        // Auto prefers three sets at 23 mm (26.09%) over one at 21 mm (9.52%).
        let shift = if r.mode == Mode::Free {
            f64::from(r.ratio[0])
        } else {
            (r.seed % 4) as f64
        };
        for p in &mut m.placed {
            p.tx += shift;
        }
        if shift == 0. {
            m.placed[0].ty = -10.;
        }
        m.length += shift;
        Ok(m)
    }
}
#[tokio::test]
async fn seed_recovery_concurrent_nests_ranking_and_panic() {
    let dir = Dir::new();
    let fake = Racing::default();
    let a = dir.app(fake.clone());
    let id = upload(&a).await;
    let p = start(&a, settings(&id, 0)).await;
    let q = start(&a, settings(&id, 0)).await;
    running(&a, &p).await;
    let mut b = json!({"order_id":id,"mode":"set","ratio":layout()["ratio"],"seconds":5});
    let fixed = post(&a, "/nest", b.clone()).await;
    b["ratio"] = Value::Null;
    b["mode"] = json!("free");
    let auto = post(&a, "/nest", b.clone()).await;
    let t = Instant::now();
    while fake.entered.load(SeqCst) < 8 || fake.plans.load(SeqCst) < 2 {
        assert!(t.elapsed().as_secs() < 4);
        tokio::time::sleep(Duration::from_millis(5)).await;
    }
    api(&a, "POST", "/nest", b.clone(), 429).await;
    assert_eq!(fake.entered.load(SeqCst), 8);
    fake.release.store(true, SeqCst);
    for (r, sets, length) in [(fixed, 1, 0.021), (auto, 3, 0.023)] {
        let path = format!("/nest/{}", r["nest_id"].as_str().unwrap());
        let v = wait(&a, &path, |v| v["state"] == "done").await;
        assert_eq!(v["marker"]["ratio"][0]["sets"], sets);
        assert_eq!(v["marker"]["length_m"], length);
    }
    b["mode"] = json!("one");
    let failed = post(&a, "/nest", b.clone()).await;
    let path = format!("/nest/{}", failed["nest_id"].as_str().unwrap());
    let v = wait(&a, &path, |v| v["state"] == "failed").await;
    assert!(v["error"].as_str().unwrap().contains("nội bộ") && v["marker"].is_null());
    b["mode"] = json!("free");
    nested(&a, "/nest", b).await;
    assert_eq!(get(&a, &p).await["state"], "running");
    stop(&a, &p).await;
    running(&a, &q).await;
    stop(&a, &q).await;
}

#[tokio::test]
async fn all_modes_inherit_plan_limits_and_reject_conflicts() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    for mode in ["one", "set", "free"] {
        let p=start(&a,json!({"order_id":id,"mode":mode,"limits":{"max_sets":1,"table_len":25},"max_minutes":60})).await;
        running(&a, &p).await;
        let mut b = layout();
        b["plan_id"] = json!(&p[7..]);
        b["placements"][0]["tx"] = json!(6.);
        assert_eq!(
            post(&a, "/check", b.clone()).await["problems"][0]["kind"],
            "too_long"
        );
        b["placements"][0]["tx"] = json!(4.);
        assert_eq!(post(&a, "/check", b.clone()).await["ok"], true);
        b["seconds"] = json!(5);
        assert_eq!(nested(&a, "/renest", b.clone()).await["length_m"], 0.024);
        let mut other = b.clone();
        other["mode"] = json!(if mode == "set" { "free" } else { "set" });
        for route in ["/check", "/renest"] {
            api(&a, "POST", route, other.clone(), 400).await;
        }
        b["ratio"][0]["sets"] = json!(2);
        let mut x = b["placements"][0].clone();
        x["set_id"] = json!(2);
        x["ty"] = json!(20.);
        b["placements"].as_array_mut().unwrap().push(x);
        api(&a, "POST", "/renest", b.clone(), 400).await;
        assert_eq!(
            post(&a, "/check", b).await["problems"][0]["kind"],
            "too_many_sets"
        );
        stop(&a, &p).await;
    }
}

#[tokio::test]
async fn failed_search_advances_and_disk_failure_preserves_edit() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let mut b = settings(&id, 0);
    b["limits"]["table_len"] = json!(1);
    let p = start(&a, b).await;
    let q = start(&a, settings(&id, 0)).await;
    let failed = wait(&a, &p, |v| v["state"] == "failed").await;
    assert!(failed["step"].as_str().unwrap().contains("vượt"));
    running(&a, &q).await;
    stop(&a, &q).await;
    let path = format!("{q}/options/A");
    let old = get(&a, &path).await;
    let file = dir.0.join(format!("{}.json", &q[7..]));
    let backup = file.with_extension("bak");
    std::fs::rename(&file, &backup).unwrap();
    std::fs::create_dir(&file).unwrap();
    let edited = api(&a, "PUT", &format!("{path}/markers/1"), layout(), 200).await;
    assert_eq!(edited["edited"], true);
    assert_eq!(get(&a, &path).await, edited);
    assert!(get(&a, &q).await["warning"].is_string());
    api(&a, "POST", &format!("{p}/continue"), Value::Null, 409).await;
    std::fs::remove_dir(&file).unwrap();
    std::fs::rename(backup, file).unwrap();
    assert_eq!(get(&dir.app(Fake::default()), &path).await, old);
    api(&a, "PUT", &format!("{path}/markers/1"), layout(), 200).await;
    assert!(get(&a, &q).await.get("warning").is_none());
    assert_eq!(get(&dir.app(Fake::default()), &path).await, edited);
}

#[tokio::test]
async fn documented_order_through_edit() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let order = post(&a, "/orders", example("Gửi lên `POST /orders`")).await;
    let mut b = example("Gửi lên `POST /plans`");
    b["order_id"] = order["order_id"].clone();
    let path = start(&a, b).await;
    let v = running(&a, &path).await;
    keys(&v, &example("Trả về của `GET /plans/{plan_id}`"));
    stop(&a, &path).await;
    let result = api(
        &a,
        "PUT",
        &format!("{path}/options/A/markers/1"),
        example("Gửi lên `PUT"),
        200,
    )
    .await;
    let expected = example("Trả về của `PUT");
    keys(&result, &expected);
    assert_eq!(result["metrics"]["total_m"], 6.);
    assert_eq!(result["metrics"]["waste_m"], 5.68);
    assert_eq!(result["markers"][0]["spreads"], json!([100]));
    assert_eq!(result["proposed"]["max_plies"], 100);
}

struct ImproveAfterPatch(Arc<AtomicBool>);
impl Nester for ImproveAfterPatch {
    fn nest(&self, o: &Order, r: &NestRequest, cancel: &AtomicBool) -> Result<Marker, NestError> {
        while !self.0.load(SeqCst) && !cancel.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(2));
        }
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        for (i, x) in m.placed.iter_mut().enumerate() {
            x.tx = 0.;
            x.ty = 10. * i as f64;
        }
        m.length = 20.;
        Ok(m)
    }
}

#[tokio::test]
async fn patch_survives_later_publication_in_same_search() {
    let dir = Dir::new();
    let gate = Arc::new(AtomicBool::new(false));
    let a = dir.app(ImproveAfterPatch(gate.clone()));
    let mut b = settings(&upload(&a).await, 0);
    b["limits"]["max_sets"] = json!(3);
    let p = start(&a, b).await;
    assert_eq!(running(&a, &p).await["options"][0]["total_m"], 0.06);
    api(&a, "PATCH", &p, json!({"name":"Ba bộ","pinned":true}), 200).await;
    gate.store(true, SeqCst);
    wait(&a, &p, |v| v["options"][0]["total_m"] == 0.02).await;
    assert_eq!(history(&a, &p).await["total_m"], 0.02);
    stop(&a, &p).await;
    drop(a);
    let row = history(&dir.app(BlockFresh::default()), &p).await;
    assert_eq!(row["name"], "Ba bộ");
    assert_eq!(row["pinned"], true);
    assert_eq!(row["total_m"], 0.02);
}

#[derive(Clone, Default)]
struct BlockFresh(Arc<AtomicUsize>);
impl Nester for BlockFresh {
    fn nest(&self, _: &Order, _: &NestRequest, cancel: &AtomicBool) -> Result<Marker, NestError> {
        self.0.fetch_add(1, SeqCst);
        while !cancel.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(2));
        }
        self.0.fetch_sub(1, SeqCst);
        Err(NestError::Cancelled)
    }
}

async fn rerun(a: &Router, p: &str, changes: Value) -> String {
    let r = post(a, &format!("{p}/rerun"), changes).await;
    keys(&r, &example("Trả về của `POST /plans/{plan_id}/rerun`"));
    assert_eq!(r["parent_id"], p[7..]);
    assert_ne!(r["plan_id"], r["parent_id"]);
    format!("/plans/{}", r["plan_id"].as_str().unwrap())
}

async fn verify_child(
    a: &Router,
    fresh: &BlockFresh,
    p: &str,
    o: &Order,
    mode: Mode,
    limits: Limits,
    total: f64,
) {
    // Search::resume publishes synchronously before starting fresh nesting.
    // Fetch again after the barrier: the polling response can still be a seed.
    wait(a, p, |v| {
        v["state"] == "running" && fresh.0.load(SeqCst) > 0
    })
    .await;
    let v = get(a, p).await;
    assert_eq!(v["state"], "running");
    assert_eq!(v["options"][0]["total_m"], total);
    for c in v["options"].as_array().unwrap() {
        let path = format!(
            "/api/final{p}/options/{}/export",
            c["key"].as_str().unwrap()
        );
        let text = raw(a, "GET", &path, String::new(), 200).await.1;
        assert_eq!(
            check_export(o, mode, &limits, &text).unwrap().produced,
            o.demand
        );
    }
}

#[tokio::test]
async fn queued_plan_shows_entered_limits_before_first_publication() {
    let dir = Dir::new();
    let a = dir.app(BlockFresh::default());
    let mut b = settings(&upload(&a).await, 0);
    let busy = start(&a, b.clone()).await;
    running(&a, &busy).await;
    b["limits"]["table_len"] = Value::Null;
    let p = start(&a, b.clone()).await;
    let v = get(&a, &p).await;
    let row = history(&a, &p).await;
    api(
        &a,
        "GET",
        &format!("{p}/options/A/report"),
        Value::Null,
        404,
    )
    .await;
    let queued = read_state(&dir, &p);
    stop(&a, &p).await;
    stop(&a, &busy).await;
    assert!(queued.get("proposed").is_none());
    assert_eq!(v["state"], "queued");
    assert_eq!(v["queue_place"], 1);
    assert_eq!(v["proposed"], b["limits"]);
    assert_eq!(row["proposed"], b["limits"]);
}

async fn check_proposal(app: &Router, p: &str, key: &str, expected: Value, label: &str) {
    let option = format!("{p}/options/{key}");
    assert_eq!(get(app, p).await["proposed"], expected);
    assert_eq!(history(app, p).await["proposed"], expected);
    assert_eq!(get(app, &option).await["proposed"], expected);
    let report = raw(
        app,
        "GET",
        &format!("/api/final{option}/report"),
        String::new(),
        200,
    )
    .await
    .1;
    assert!(report.contains(label), "{label}");
}

#[tokio::test]
async fn continued_proposal_follows_edited_a_instead_of_shorter_publication() {
    let dir = Dir::new();
    let fresh = BlockFresh::default();
    let a = dir.app(fresh.clone());
    let mut b = settings(&upload(&a).await, 0);
    b["limits"]["table_len"] = Value::Null;
    let p = start(&a, b).await;
    let initial = running(&a, &p).await;
    stop(&a, &p).await;
    assert_eq!(initial["proposed"]["table_len"], 20.);
    let mut edit = layout();
    edit["placements"][0]["tx"] = json!(10.);
    api(&a, "PUT", &format!("{p}/options/A/markers/1"), edit, 200).await;
    post(&a, &format!("{p}/continue"), Value::Null).await;
    // A new nest starts only after the first publication of the resumed search.
    wait(&a, &p, |_| fresh.0.load(SeqCst) > 0).await;
    stop(&a, &p).await;
    let check = async |app: &Router| {
        let status = get(app, &p).await;
        let best = status["best"].as_str().unwrap();
        assert_ne!(best, "A");
        for (key, length) in [("A", 0.03), (best, 0.02)] {
            let detail = get(app, &format!("{p}/options/{key}")).await;
            assert_eq!(detail["markers"][0]["length_m"], length);
            check_proposal(
                app,
                &p,
                key,
                json!({"max_plies":2,"max_sets":1,"table_len":30.0}),
                "2 lớp, 1 bộ, bàn 30 mm",
            )
            .await;
        }
    };
    check(&a).await;
    assert!(read_state(&dir, &p).get("proposed").is_none());
    drop(a);
    check(&dir.app(Fake::default())).await;
}

#[tokio::test]
async fn recovered_proposal_ignores_legacy_values_and_preserves_entered_limits() {
    for mode in ["free", "one", "set"] {
        let dir = Dir::new();
        let a = dir.app(Fake::default());
        let mut request = settings(&upload(&a).await, 0);
        request["mode"] = json!(mode);
        request["angles"] = json!([]);
        let p = start(&a, request).await;
        running(&a, &p).await;
        stop(&a, &p).await;
        drop(a);

        let mut state = read_state(&dir, &p);
        state["proposed"] = json!({"max_plies":9,"max_sets":8,"table_len":70.0});
        // A uses two plies at most, one set and a 20 mm table.
        for (limits, expected, label) in [
            (
                json!({"max_plies":null,"max_sets":null,"table_len":null}),
                json!({"max_plies":2,"max_sets":1,"table_len":20.0}),
                "2 lớp, 1 bộ, bàn 20 mm",
            ),
            (
                json!({"max_plies":7,"max_sets":4,"table_len":100.0}),
                json!({"max_plies":7,"max_sets":4,"table_len":100.0}),
                "7 lớp, 4 bộ, bàn 100 mm",
            ),
        ] {
            state["settings"]["limits"] = limits;
            std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
            let app = dir.app(Fake::default());
            check_proposal(&app, &p, "A", expected, label).await;
        }
    }
}

#[tokio::test]
async fn recovered_proposal_without_a_does_not_use_b() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut b = settings(&upload(&a).await, 0);
    b["limits"] = json!({"max_plies":7,"max_sets":null,"table_len":null});
    let p = start(&a, b.clone()).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);

    let mut state = read_state(&dir, &p);
    state["options"][0]["plan"][0]["spreads"] = json!([0]);
    state["proposed"] = json!({"max_plies":7,"max_sets":1,"table_len":20.0});
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
    let app = dir.app(Fake::default());
    api(
        &app,
        "GET",
        &format!("{p}/options/A/report"),
        Value::Null,
        404,
    )
    .await;
    check_proposal(&app, &p, "B", b["limits"].clone(), "7 lớp, — bộ, bàn — mm").await;
}

#[tokio::test]
async fn duplicate_lines_must_match_once_each_in_any_order() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut input = order();
    input["order"]["S"] = json!(2);
    let id = post(&a, "/orders", input).await;
    let p = start(&a, settings(&id["order_id"], 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);

    let mut state = read_state(&dir, &p);
    let mut x = state["options"][0]["plan"][0].clone();
    x["spreads"] = json!([1]);
    x["placed"][0]["locked"] = json!(true);
    let mut y = x.clone();
    y["placed"][0]["ty"] = json!(10.);
    state["options"][0]["plan"] = json!([x, y]);
    state["options"][1]["plan"] = json!([x, x]);
    state["options"][2]["plan"] = json!([y, x]);
    // An older version stored this wrong flag. Loading must correct it.
    state["options"][1]["same_as"] = json!("A");
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
    let app = dir.app(Fake::default());
    let status = get(&app, &p).await;
    assert!(status["options"][1].get("same_as").is_none());
    // Saving X in A triggers the same duplicate refresh as a manual edit.
    api(
        &app,
        "PUT",
        &format!("{p}/options/A/markers/1"),
        layout(),
        200,
    )
    .await;
    let status = get(&app, &p).await;
    assert_eq!(status["options"][2]["same_as"], "A");
    assert!(status["options"][1].get("same_as").is_none());
}

#[tokio::test]
async fn edit_refreshes_automatic_limits_from_a_through_restart() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut b = settings(&upload(&a).await, 0);
    b["limits"]["table_len"] = Value::Null;
    b["limits"]["max_plies"] = json!(7);
    let p = start(&a, b.clone()).await;
    let v = running(&a, &p).await;
    stop(&a, &p).await;
    assert_eq!(v["proposed"]["table_len"], 20.);
    let mut edit = layout();
    edit["placements"][0]["tx"] = json!(10.);
    let changed = api(
        &a,
        "PUT",
        &format!("{p}/options/A/markers/1"),
        edit.clone(),
        200,
    )
    .await;
    let proposed = json!({"max_plies":7,"max_sets":1,"table_len":30.0});
    assert_eq!(changed["proposed"], proposed);
    let check = async |app: &Router| {
        assert_eq!(get(app, &p).await["proposed"], proposed);
        let row = history(app, &p).await;
        assert_eq!(row["limits"], b["limits"]);
        assert_eq!(row["proposed"], proposed);
        let report = raw(
            app,
            "GET",
            &format!("/api/final{p}/options/A/report"),
            String::new(),
            200,
        )
        .await
        .1;
        assert!(report.contains("7 lớp, 1 bộ, bàn 30 mm"));
    };
    check(&a).await;
    edit["placements"][0]["tx"] = json!(20.);
    api(&a, "PUT", &format!("{p}/options/B/markers/1"), edit, 200).await;
    check(&a).await;
    drop(a);
    check(&dir.app(Fake::default())).await;
}

#[tokio::test]
async fn rerun_inherited_proposals_survive_queued_stop_and_restart() {
    let dir = Dir::new();
    let a = dir.app(BlockFresh::default());
    let b = settings(&upload(&a).await, 0);
    let parent = start(&a, b.clone()).await;
    running(&a, &parent).await;
    stop(&a, &parent).await;
    let busy = start(&a, b).await;
    running(&a, &busy).await;
    let limits = json!({"max_plies":null,"max_sets":null,"table_len":null});
    let child = rerun(&a, &parent, json!({"limits":limits})).await;
    let flag = async |p: &str| get(&a, p).await["options"][2]["reference"].clone();
    assert_eq!(flag(&parent).await, true);
    assert_eq!(flag(&child).await, true);
    // Inherited A has spreads [2, 1] and one 20 mm set. The parent's
    // entered table length is 100 mm and a fresh search could use 3 plies.
    let proposed = json!({"max_plies":2,"max_sets":1,"table_len":20.0});
    let check = async |app: &Router, phase: &str| {
        let row = history(app, &child).await;
        assert_eq!(row["state"], phase);
        assert_eq!(row["limits"], limits);
        assert_eq!(row["proposed"], proposed, "{phase}");
        let option = format!("{child}/options/A");
        for path in [&child, &option] {
            assert_eq!(get(app, path).await["proposed"], proposed, "{phase} {path}");
        }
        let report = raw(
            app,
            "GET",
            &format!("/api/final{option}/report"),
            String::new(),
            200,
        )
        .await
        .1;
        assert!(report.contains("2 lớp, 1 bộ, bàn 20 mm"), "{phase}");
    };
    check(&a, "queued").await;
    // An explicit child limit wins over both the parent's 1 and A's 1 set.
    let mixed = rerun(
        &a,
        &parent,
        json!({"limits":{"max_sets":4,"table_len":null}}),
    )
    .await;
    let row = history(&a, &mixed).await;
    assert_eq!(
        row["limits"],
        json!({"max_plies":2,"max_sets":4,"table_len":null})
    );
    assert_eq!(
        row["proposed"],
        json!({"max_plies":2,"max_sets":4,"table_len":20.0})
    );
    stop(&a, &mixed).await;
    stop(&a, &child).await;
    check(&a, "stopped").await;
    stop(&a, &busy).await;
    drop(a);
    check(&dir.app(BlockFresh::default()), "stopped").await;
}

#[tokio::test]
async fn empty_angles_are_accepted_in_every_mode() {
    let dir = Dir::new();
    let a = dir.app(BlockFresh::default());
    let id = upload(&a).await;
    for mode in ["one", "set", "free"] {
        let p = start(&a, json!({"order_id":id,"mode":mode,"angles":[]})).await;
        running(&a, &p).await;
        stop(&a, &p).await;
        let child = rerun(&a, &p, json!({"angles":[]})).await;
        stop(&a, &child).await;
        let mut b = settings(&id, 180);
        b["mode"] = json!(mode);
        let code = if mode == "free" { 200 } else { 400 };
        let reply = api(&a, "POST", "/plans", b, code).await;
        if code == 200 {
            stop(
                &a,
                &format!("/plans/{}", reply["plan_id"].as_str().unwrap()),
            )
            .await;
        }
        let b = json!({"order_id":id,"mode":mode,"angles":null});
        api(&a, "POST", "/plans", b, 400).await;
    }
}

#[tokio::test]
async fn rerun_settings_refusals_and_immutable_parent() {
    let dir = Dir::new();
    let fresh = BlockFresh::default();
    let a = dir.app(fresh.clone());
    let mut b = settings(&upload(&a).await, 180);
    b["order_name"] = json!("Áo.json");
    let p = start(&a, b).await;
    running(&a, &p).await;
    let path = format!("{p}/rerun");
    api(&a, "POST", &path, json!({}), 409).await;
    api(&a, "PATCH", &p, json!({"name":"Gốc","pinned":true}), 200).await;
    stop(&a, &p).await;
    let files = || {
        ["json", "library", "meta"]
            .map(|ext| std::fs::read(state_path(&dir, &p).with_extension(ext)).unwrap())
    };
    let before = files();
    for bad in [
        json!({"mode":"set","angles":settings(&Value::Null,0)["angles"]}),
        json!({"limits":{"max_sets":0}}),
        json!({"max_minutes":61}),
        json!({"name":" "}),
        json!({"order_id":"bad"}),
    ] {
        api(&a, "POST", &path, bad, 400).await;
    }
    let mut o = parse_order(&order().to_string()).unwrap().0;
    let l = Limits {
        max_sets: Some(1),
        max_plies: Some(2),
        table_len: Some(100.),
    };
    let same = rerun(&a, &p, json!({})).await;
    let child = history(&a, &same).await;
    assert_eq!(child["order_name"], "Áo.json");
    assert_eq!(child["name"], "Gốc");
    assert_eq!(child["pinned"], false);
    assert_eq!(child["parent_id"], p[7..]);
    o.pieces[0].angle = Some(Rot::R180);
    verify_child(&a, &fresh, &same, &o, Mode::Free, l, 0.06).await;
    stop(&a, &same).await;
    let one = rerun(
        &a,
        &p,
        json!({"mode":"one","name":"Mới","limits":{"max_plies":null},"max_minutes":4}),
    )
    .await;
    let row = history(&a, &one).await;
    assert_eq!(row["name"], "Mới");
    assert_eq!(
        row["limits"],
        json!({"max_sets":1,"max_plies":null,"table_len":100.})
    );
    assert_eq!(row["max_minutes"], 4);
    assert_eq!(read_state(&dir, &one)["settings"]["angles"], json!([]));
    o.pieces[0].angle = None;
    verify_child(
        &a,
        &fresh,
        &one,
        &o,
        Mode::One,
        Limits {
            max_plies: None,
            ..l
        },
        0.06,
    )
    .await;
    stop(&a, &one).await;
    let changed = rerun(&a, &p, json!({"angles":settings(&Value::Null,0)["angles"]})).await;
    o.pieces[0].angle = Some(Rot::R0);
    verify_child(&a, &fresh, &changed, &o, Mode::Free, l, 0.06).await;
    stop(&a, &changed).await;
    assert_eq!(files(), before);
}

#[tokio::test]
async fn rerun_reuses_edited_pairs_and_library_across_queued_restart() {
    let dir = Dir::new();
    let fresh = BlockFresh::default();
    let a = dir.app(fresh.clone());
    let mut input = order();
    input["order"]["S"] = json!(6);
    let o = parse_order(&input.to_string()).unwrap().0;
    let id = post(&a, "/orders", input).await["order_id"].clone();
    let b = json!({"order_id":id,"mode":"one","limits":{"max_sets":3}});
    let p = start(&a, b.clone()).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);
    let mut state = read_state(&dir, &p);
    let single = state["options"][0]["plan"][0].clone();
    let pack = |n| {
        let mut m = single.clone();
        m["ratio"] = json!([n]);
        m["spreads"] = json!([1]);
        m["placed"] = json!(
            (1..=n)
                .map(|i| {
                    let mut x = single["placed"][0].clone();
                    x["set"] = json!(i);
                    x["ty"] = json!(10 * (i - 1));
                    x
                })
                .collect::<Vec<_>>()
        );
        m
    };
    let lib = state_path(&dir, &p).with_extension("library");
    std::fs::write(&lib, json!([pack(3)]).to_string()).unwrap();
    // Only the library has the tight triple. The edited option alone has
    // the tight pair, but its longer triple invalidates the whole option at 2.
    let mut loose = pack(3);
    loose["placed"][0]["tx"] = json!(5.);
    loose["length"] = json!(25.);
    state["options"][0]["plan"] = json!([loose, pack(2), pack(1)]);
    state["options"][0]["edited"] = json!(true);
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
    let a = dir.app(fresh.clone());
    assert_eq!(get(&a, &p).await["options"][0]["valid"], true);
    let busy = start(&a, b).await;
    running(&a, &busy).await;
    let child = rerun(&a, &p, json!({"limits":{"max_sets":2},"mode":"free"})).await;
    let queued = history(&a, &child).await;
    assert_eq!(queued["state"], "queued");
    assert_ne!(queued["total_m"], 0.06);
    api(&a, "POST", &format!("{child}/rerun"), json!({}), 409).await;
    let saved = Dir::new();
    std::fs::create_dir(&saved.0).unwrap();
    for ext in ["json", "library", "meta"] {
        std::fs::copy(
            state_path(&dir, &child).with_extension(ext),
            state_path(&saved, &child).with_extension(ext),
        )
        .unwrap();
    }
    stop(&a, &child).await;
    stop(&a, &busy).await;
    let app = saved.app(fresh.clone());
    post(&app, &format!("{child}/continue"), json!({})).await;
    // 3 pairs cost 60 mm, singles alone cost 120, two illegal triples cost 40.
    verify_child(
        &app,
        &fresh,
        &child,
        &o,
        Mode::Free,
        Limits {
            max_sets: Some(2),
            ..Default::default()
        },
        0.06,
    )
    .await;
    assert_eq!(read_state(&saved, &child)["state"], "running");
    assert_eq!(
        get(&app, &format!("{child}/options/A")).await["markers"][0]["ratio"][0]["sets"],
        2
    );
    stop(&app, &child).await;
    // The disk library must beat the edited triple (2 x 25 mm).
    let best = rerun(&a, &p, json!({})).await;
    verify_child(
        &a,
        &fresh,
        &best,
        &o,
        Mode::One,
        Limits {
            max_sets: Some(3),
            ..Default::default()
        },
        0.04,
    )
    .await;
    stop(&a, &best).await;
    // The in-memory library still contains pairs. A stale disk library
    // with only singles must not override it.
    let file = state_path(&dir, &best).with_extension("library");
    std::fs::write(&file, json!([pack(1)]).to_string()).unwrap();
    let from_memory = rerun(&a, &best, json!({"limits":{"max_sets":2}})).await;
    verify_child(
        &a,
        &fresh,
        &from_memory,
        &o,
        Mode::One,
        Limits {
            max_sets: Some(2),
            ..Default::default()
        },
        0.06,
    )
    .await;
    stop(&a, &from_memory).await;
    drop(a);
    std::fs::remove_file(&file).unwrap();
    for broken in [false, true] {
        if broken {
            std::fs::write(&file, "[").unwrap();
        }
        let app = dir.app(fresh.clone());
        let x = rerun(&app, &best, json!({})).await;
        verify_child(
            &app,
            &fresh,
            &x,
            &o,
            Mode::One,
            Limits {
                max_sets: Some(3),
                ..Default::default()
            },
            0.04,
        )
        .await;
        stop(&app, &x).await;
    }
}

async fn history(a: &Router, p: &str) -> Value {
    get(a, "/plans")
        .await
        .as_array()
        .unwrap()
        .iter()
        .find(|x| x["plan_id"] == p[7..])
        .unwrap()
        .clone()
}

#[tokio::test]
async fn history_metadata_restart_and_order() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let uploaded = post(&a, "/orders", order()).await;
    let mut b = settings(&uploaded["order_id"], 180);
    for n in [json!(" "), json!("a".repeat(121)), json!(3)] {
        b["order_name"] = n;
        api(&a, "POST", "/plans", b.clone(), 400).await;
    }
    b["order_name"] = json!(" <A&>.json ");
    let p = start(&a, b).await;
    let status = running(&a, &p).await;
    let row = history(&a, &p).await;
    assert_eq!(row["name"], "Tự do · tối đa 1 bộ");
    assert_eq!(row["best"], status["best"]);
    for field in ["efficiency", "total_m", "markers", "spreads"] {
        assert_eq!(row[field], status["options"][0][field]);
    }
    assert_eq!(row["rank"], 1);
    assert_eq!(row["state"], "running");
    assert!(row["created"].as_str().unwrap().ends_with('Z'));
    api(&a, "GET", "/plans?sort=wrong", Value::Null, 400).await;
    for bad in [
        json!({}),
        json!({"name":" "}),
        json!({"name":"é".repeat(81)}),
        json!({"name":false}),
        json!({"pinned":1}),
        json!({"pinned":null}),
        json!({"name":"x","extra":1}),
    ] {
        api(&a, "PATCH", &p, bad, 400).await;
    }
    let (name, pin) = tokio::join!(
        api(&a, "PATCH", &p, json!({"name":"  Mẫu  "}), 200),
        api(&a, "PATCH", &p, json!({"pinned":true}), 200)
    );
    keys(&name, &example("Trả về của `PATCH /plans/{plan_id}`"));
    assert_eq!(name["name"], "Mẫu");
    assert_eq!(pin["pinned"], true);
    let meta = state_path(&dir, &p).with_extension("meta");
    let saved = std::fs::read(&meta).unwrap();
    assert_eq!(
        serde_json::from_slice::<Value>(&saved).unwrap()["name"],
        "Mẫu"
    );
    stop(&a, &p).await;
    post(&a, &format!("{p}/continue"), json!({})).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    assert_eq!(std::fs::read(&meta).unwrap(), saved);
    drop(a);
    let a = dir.app(Fake::default());
    let old = history(&a, &p).await;
    assert_eq!(old["name"], "Mẫu");
    assert_eq!(old["pinned"], true);
    assert_eq!(old["created"], row["created"]);
    assert_eq!(old["order_name"], "<A&>.json");
    let reopened = get(&a, &format!("{p}/order")).await;
    keys(
        &reopened,
        &example("Trả về của `GET /plans/{plan_id}/order`"),
    );
    assert_eq!(reopened, uploaded);
    let reopen = start(&a, settings(&uploaded["order_id"], 0)).await;
    stop(&a, &reopen).await;
    let report = raw(
        &a,
        "GET",
        &format!("/api/final{p}/options/A/report"),
        String::new(),
        200,
    )
    .await
    .1;
    assert!(report.contains("&lt;A&amp;&gt;.json") && !report.contains("<A&>"));
    std::fs::remove_file(&meta).unwrap();
    std::fs::create_dir(&meta).unwrap();
    api(&a, "PATCH", &p, json!({"name":"lost","pinned":false}), 500).await;
    let after = history(&a, &p).await;
    assert_eq!(after["name"], old["name"]);
    assert_eq!(after["pinned"], old["pinned"]);
    std::fs::remove_dir(&meta).unwrap();
    assert_eq!(
        api(&a, "PATCH", &p, json!({"name":null}), 200).await["name"],
        row["name"]
    );
    drop(a);
    std::fs::remove_file(&meta).unwrap();
    std::fs::File::options()
        .write(true)
        .open(state_path(&dir, &p))
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH + Duration::from_secs(951782400))
        .unwrap();
    for broken in [false, true] {
        if broken {
            std::fs::write(&meta, "{").unwrap();
        }
        let app = dir.app(Fake::default());
        let fallback = history(&app, &p).await;
        assert_eq!(fallback["created"], "2000-02-29T00:00:00.000000000Z");
        assert_eq!(fallback["order_name"], Value::Null);
        assert_eq!(fallback["parent_id"], Value::Null);
        assert_eq!(fallback["pinned"], false);
        assert_eq!(fallback["order_key"], row["order_key"]);
        let report = raw(
            &app,
            "GET",
            &format!("/api/final{p}/options/A/report"),
            String::new(),
            200,
        )
        .await
        .1;
        assert!(report.contains(row["order_key"].as_str().unwrap()));
    }
}

#[tokio::test]
async fn history_checks_calendar_and_clock_before_accepting_metadata() {
    let dir = Dir::new();
    let a = dir.app(BlockFresh::default());
    let p = start(&a, settings(&upload(&a).await, 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);
    let path = state_path(&dir, &p);
    std::fs::File::options()
        .write(true)
        .open(&path)
        .unwrap()
        .set_modified(std::time::UNIX_EPOCH + Duration::from_secs(951782400))
        .unwrap();
    let meta = path.with_extension("meta");
    let mut saved: Value = serde_json::from_slice(&std::fs::read(&meta).unwrap()).unwrap();
    saved["pinned"] = json!(true);
    for (stamp, valid) in [
        ("2024-02-29T00:00:00", true),
        ("2025-12-31T23:59:59", true),
        ("2024-13-01T00:00:00", false),
        ("2024-00-01T00:00:00", false),
        ("2024-01-00T00:00:00", false),
        ("2024-02-30T00:00:00", false),
        ("2100-02-29T00:00:00", false),
        ("2024-01-01T24:00:00", false),
        ("2024-01-01T00:60:00", false),
        ("2024-01-01T00:00:60", false),
        ("9999-99-99T99:99:99", false),
    ] {
        let created = format!("{stamp}.999999999Z");
        saved["created"] = json!(created);
        std::fs::write(&meta, saved.to_string()).unwrap();
        let row = history(&dir.app(BlockFresh::default()), &p).await;
        let expected = if valid {
            &created
        } else {
            "2000-02-29T00:00:00.000000000Z"
        };
        assert_eq!(row["created"], expected, "{stamp}");
        assert_eq!(row["pinned"], valid, "{stamp}");
        assert_eq!(row["best"], "A");
    }
}

#[tokio::test]
async fn history_ranks_ten_mm_by_time_but_excludes_ten_point_zero_one() {
    let dir = Dir::new();
    let a = dir.app(BlockFresh::default());
    let mut input = order();
    input["order"]["S"] = json!(1);
    let id = post(&a, "/orders", input).await["order_id"].clone();
    let p = start(&a, json!({"order_id":id,"mode":"one"})).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);

    let mut state = read_state(&dir, &p);
    // One 20 mm piece per plan. Recovery measures its right edge.
    for (id, mm, seconds) in [
        (&p[7..], 2001., 60),
        ("0000000000000001", 2011., 10),
        ("0000000000000002", 2011.01, 1),
    ] {
        state["elapsed_s"] = json!(seconds);
        for c in state["options"].as_array_mut().unwrap() {
            c["plan"][0]["placed"][0]["tx"] = json!(mm - 20.);
        }
        std::fs::write(dir.0.join(format!("{id}.json")), state.to_string()).unwrap();
    }
    let rows = get(&dir.app(BlockFresh::default()), "/plans").await;
    for (i, metres) in [2.011, 2.001, 2.01101].into_iter().enumerate() {
        assert_eq!(rows[i]["total_m"], metres);
        assert_eq!(rows[i]["rank"], i + 1);
    }
}

#[tokio::test]
async fn history_groups_by_anchor_then_elapsed_and_lists_200() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let p = start(&a, settings(&id, 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    let mut state = read_state(&dir, &p);
    let mut meta: Value = serde_json::from_slice(
        &std::fs::read(state_path(&dir, &p).with_extension("meta")).unwrap(),
    )
    .unwrap();
    let mut other = order();
    other["order"]["S"] = json!(4);
    let oid = post(&a, "/orders", other).await["order_id"].clone();
    let q = start(&a, settings(&oid, 0)).await;
    stop(&a, &q).await;
    drop(a);
    // Fabric totals 60, 69, 78 mm. A rolling window would wrongly promote 78.
    for i in 0..200 {
        let file = dir.0.join(format!("{i:016x}.json"));
        let mut s = state.clone();
        s["elapsed_s"] = json!(200 - i);
        if i == 199 {
            s["options"] = json!([]);
        } else {
            let tx = match i {
                0..=2 => 3 * i,
                3..=5 => 10,
                _ => 15,
            };
            if (3..=5).contains(&i) {
                s["elapsed_s"] = json!(1);
            }
            for c in s["options"].as_array_mut().unwrap() {
                c["plan"][0]["placed"][0]["tx"] = json!(tx);
            }
        }
        meta["created"] = json!("2000-01-01T00:00:00.000000000Z");
        meta["pinned"] = json!(i == 2);
        std::fs::write(&file, s.to_string()).unwrap();
        std::fs::write(file.with_extension("meta"), meta.to_string()).unwrap();
        state["raw"] = json!(format!(
            " {{ \"pieces\": {},\"order\":{{\"S\":3}},\"W\":100,\"L\":7 }}",
            order()["pieces"]
        ));
        state["settings"]["order_id"] = json!(format!("{:016x}", i + 1));
    }
    std::fs::remove_file(state_path(&dir, &p)).unwrap();
    let a = dir.app(Fake::default());
    let start = Instant::now();
    let rows = get(&a, "/plans").await;
    let elapsed = start.elapsed();
    eprintln!("201 plans via HTTP: {elapsed:?}");
    assert!(elapsed < Duration::from_millis(100));
    keys(&rows, &example("Trả về của `GET /plans`"));
    assert_eq!(rows.as_array().unwrap().len(), 201);
    assert_eq!(rows[0]["plan_id"], q[7..]);
    assert_eq!(rows[0]["rank"], 1);
    assert_ne!(rows[0]["order_key"], rows[1]["order_key"]);
    for (idx, id, rank) in [(1, 2, 3), (2, 1, 1), (3, 0, 2)] {
        assert_eq!(rows[idx]["plan_id"], format!("{id:016x}"));
        assert_eq!(rows[idx]["rank"], rank);
    }
    for field in [
        "rank",
        "best",
        "efficiency",
        "total_m",
        "markers",
        "spreads",
    ] {
        assert_eq!(rows[200].get(field), Some(&Value::Null));
    }
    assert_eq!(get(&a, "/plans?sort=rank").await, rows);
    for i in 3..=5 {
        assert_eq!(rows[i + 1]["plan_id"], format!("{i:016x}"));
    }
    let sorted = get(
        &a,
        &format!(
            "/plans?sort=new&order_key={}",
            rows[1]["order_key"].as_str().unwrap()
        ),
    )
    .await;
    assert_eq!(sorted.as_array().unwrap().len(), 200);
    assert_eq!(sorted[0]["plan_id"], format!("{:016x}", 0));
    assert_eq!(sorted[0]["rank"], 2);
}

fn state_path(dir: &Dir, p: &str) -> PathBuf {
    dir.0.join(format!("{}.json", &p[7..]))
}
fn read_state(dir: &Dir, p: &str) -> Value {
    serde_json::from_slice(&std::fs::read(state_path(dir, p)).unwrap()).unwrap()
}

async fn check_continued_export(a: &Router, path: &str, settings: &Value) {
    let (_, text) = raw(
        a,
        "GET",
        &format!("/api/final{path}/export"),
        String::new(),
        200,
    )
    .await;
    let mut o = parse_order(&order().to_string()).unwrap().0;
    o.pieces[0].angle = Some(match settings["angles"][0]["angle"].as_f64() {
        Some(0.) => Rot::R0,
        Some(180.) => Rot::R180,
        _ => panic!("expected a fixed angle in the continued plan"),
    });
    let mode = serde_json::from_value(settings["mode"].clone()).unwrap();
    let l = &settings["limits"];
    let limits = Limits {
        max_sets: serde_json::from_value(l["max_sets"].clone()).unwrap(),
        max_plies: serde_json::from_value(l["max_plies"].clone()).unwrap(),
        table_len: l["table_len"].as_f64(),
    };
    assert_eq!(
        check_export(&o, mode, &limits, &text).unwrap().produced,
        o.demand
    );
}

#[tokio::test]
async fn continue_joins_fifo_with_visible_options_and_preserves_settings() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let mut b = settings(&id, 180);
    b["angles"] = json!([b["angles"][0], b["angles"][0]]);
    api(&a, "POST", "/plans", b, 400).await;
    let p = start(&a, settings(&id, 180)).await;
    let v = running(&a, &p).await;
    assert_eq!(v["options"][2]["reference"], true);
    assert_eq!(get(&a, &format!("{p}/options/C")).await["reference"], true);
    assert!(state_path(&dir, &p).with_extension("library").exists());
    stop(&a, &p).await;
    let old = get(&a, &p).await;
    let mut expected = read_state(&dir, &p)["settings"].clone();
    let path = format!("{p}/continue");
    for n in [0, 61] {
        api(&a, "POST", &path, json!({"max_minutes":n}), 400).await;
    }
    let q = start(&a, settings(&id, 0)).await;
    running(&a, &q).await;
    let r = start(&a, settings(&id, 0)).await;
    let result = post(
        &a,
        &path,
        example("Gửi lên \x60POST /plans/{plan_id}/continue\x60"),
    )
    .await;
    assert_eq!(result["plan_id"], &p[7..]);
    let waiting = get(&a, &p).await;
    assert_eq!(waiting["queue_place"], 2);
    assert_eq!(waiting["options"], old["options"]);
    api(&a, "POST", &path, Value::Null, 409).await;
    expected["max_minutes"] = json!(60);
    assert_eq!(read_state(&dir, &p)["settings"], expected);
    stop(&a, &q).await;
    running(&a, &r).await;
    assert_eq!(get(&a, &p).await["queue_place"], 1);
    stop(&a, &r).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    assert_eq!(get(&a, &p).await["options"], old["options"]);
    check_continued_export(&a, &format!("{p}/options/A"), &expected).await;
    assert!(
        get(&a, &p).await["elapsed_s"].as_f64().unwrap() > waiting["elapsed_s"].as_f64().unwrap()
    );
    post(&a, &path, Value::Null).await;
    stop(&a, &p).await;
    assert_eq!(read_state(&dir, &p)["settings"]["max_minutes"], 15);
}

#[tokio::test]
async fn restart_uses_library_even_when_marker_is_not_in_saved_options() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let mut b = settings(&id, 0);
    b["limits"]["max_sets"] = json!(3);
    let p = start(&a, b).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);
    let file = state_path(&dir, &p);
    let mut state = read_state(&dir, &p);
    state["state"] = json!("done");
    state["elapsed_s"] = json!(10.);
    std::fs::write(&file, state.to_string()).unwrap();
    let lib = file.with_extension("library");
    let mut rows: Value = serde_json::from_slice(&std::fs::read(&lib).unwrap()).unwrap();
    let mut triple = rows[0].clone();
    triple["ratio"] = json!([3]);
    triple["placed"] = json!(
        (1..=3)
            .map(|i| {
                let mut x = rows[0]["placed"][0].clone();
                x["set"] = json!(i);
                x["ty"] = json!(10 * (i - 1));
                x
            })
            .collect::<Vec<_>>()
    );
    rows.as_array_mut().unwrap().push(triple);
    std::fs::write(&lib, rows.to_string()).unwrap();
    let a = dir.app(Fake::default());
    post(&a, &format!("{p}/continue"), json!({})).await;
    stop(&a, &p).await;
    let detail = get(&a, &format!("{p}/options/A")).await;
    assert_eq!(detail["metrics"]["total_m"], 0.02);
    let elapsed = get(&a, &p).await["elapsed_s"].as_f64().unwrap();
    assert!(elapsed >= 10.);
    assert_eq!(detail["metrics"]["minutes"], elapsed / 60.);
    check_continued_export(&a, &format!("{p}/options/A"), &state["settings"]).await;
    drop(a);
    for damaged in [false, true] {
        if damaged {
            std::fs::write(&lib, "[").unwrap()
        } else {
            std::fs::remove_file(&lib).unwrap()
        }
        let a = dir.app(Fake::default());
        post(&a, &format!("{p}/continue"), Value::Null).await;
        stop(&a, &p).await;
        assert_eq!(get(&a, &p).await["options"][0]["total_m"], 0.02);
        let rows: Value = serde_json::from_slice(&std::fs::read(&lib).unwrap()).unwrap();
        assert!(
            rows.as_array()
                .unwrap()
                .iter()
                .any(|m| m["ratio"] == json!([3]))
        );
    }
}

#[tokio::test]
async fn recovery_ranks_measured_ends_before_rounding_for_export() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut request = settings(&upload(&a).await, 0);
    request["limits"]["table_len"] = json!(150.);
    let p = start(&a, request).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);

    let mut state = read_state(&dir, &p);
    state["options"].as_array_mut().unwrap().truncate(2);
    // The piece is 20 mm long. Trusting either saved length would favor A.
    for (i, tx, length) in [(0, 104.0000006, 123.9999998), (1, 104., 124.)] {
        let marker = &mut state["options"][i]["plan"][0];
        marker["placed"][0]["tx"] = json!(tx);
        marker["length"] = json!(length);
    }
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
    let a = dir.app(Fake::default());
    let status = get(&a, &p).await;
    assert_eq!(status["best"], "B");
    for (i, key, end) in [(0, "A", 124.0000006), (1, "B", 124.)] {
        assert_eq!(status["options"][i]["valid"], true);
        let detail = get(&a, &format!("{p}/options/{key}")).await;
        let length = detail["markers"][0]["length_m"].as_f64().unwrap();
        assert!((length * 1000. - end).abs() < 1e-10);
    }
}

#[tokio::test]
async fn recovery_releases_a_damaged_edit_for_an_equal_length_replacement() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let request = settings(&upload(&a).await, 0);
    let p = start(&a, request.clone()).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    let path = format!("{p}/options/A");
    let edited = api(&a, "PUT", &format!("{path}/markers/1"), layout(), 200).await;
    assert_eq!(edited["edited"], true);
    drop(a);

    let mut state = read_state(&dir, &p);
    state["options"].as_array_mut().unwrap().truncate(1);
    state["options"][0]["plan"][0]["placed"][0]["ty"] = json!(-1.);
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();
    let a = dir.app(Fake::default());
    let recovered = get(&a, &p).await;
    assert_eq!(recovered["best"], Value::Null);
    assert_eq!(recovered["options"][0]["valid"], false);
    assert_eq!(
        get(&a, &path).await["markers"][0]["placements"][0]["ty"],
        -1.
    );
    post(&a, &format!("{p}/continue"), Value::Null).await;
    stop(&a, &p).await;
    let resumed = get(&a, &p).await;
    assert_eq!(resumed["best"], "A", "{resumed}");
    assert_eq!(
        resumed["options"][0]["total_m"],
        recovered["options"][0]["total_m"]
    );
    assert_eq!(resumed["options"][0]["valid"], true);
    assert_eq!(recovered["options"][0]["edited"], false);
    assert_eq!(resumed["options"][0]["edited"], false);
    check_continued_export(&a, &path, &request).await;
}

#[tokio::test]
async fn recovery_separates_a_damaged_edit_and_names_the_edited_marker() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let p = start(&a, settings(&upload(&a).await, 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);

    // B repeats A in two markers with the same total plies. Then A is damaged.
    let mut state = read_state(&dir, &p);
    state["options"].as_array_mut().unwrap().truncate(1);
    let mut b = state["options"][0].clone();
    b["key"] = json!("B");
    b["same_as"] = json!("A");
    let plies: u64 = b["plan"][0]["spreads"]
        .as_array()
        .unwrap()
        .iter()
        .map(|n| n.as_u64().unwrap())
        .sum();
    assert!(plies > 1);
    let mut second = b["plan"][0].clone();
    b["plan"][0]["spreads"] = json!([plies - 1]);
    second["spreads"] = json!([1]);
    b["plan"].as_array_mut().unwrap().push(second);
    state["options"].as_array_mut().unwrap().push(b);
    state["options"][0]["edited"] = json!(true);
    state["options"][0]["plan"][0]["placed"][0]["ty"] = json!(-1.);
    std::fs::write(state_path(&dir, &p), state.to_string()).unwrap();

    let a = dir.app(Fake::default());
    let v = get(&a, &p).await;
    assert_eq!(v["best"], "B");
    assert_eq!(v["options"][1]["same_as"], Value::Null);
    let mut bad = layout();
    bad["placements"][0]["ty"] = json!(-1.);
    let path = format!("{p}/options/B/markers/2");
    let error = api(&a, "PUT", &path, bad, 400).await;
    let message = error["error"].as_str().unwrap();
    assert!(message.starts_with("Sơ đồ 2: "), "{message}");
}

#[tokio::test]
async fn edited_slots_survive_ties_and_shorter_search_results() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let request = settings(&upload(&a).await, 0);
    let p = start(&a, request.clone()).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    for (key, shift) in [("B", 0), ("A", 10)] {
        let mut edit = layout();
        edit["placements"][0]["tx"] = json!(shift);
        let path = format!("{p}/options/{key}");
        let changed = api(&a, "PUT", &format!("{path}/markers/1"), edit, 200).await;
        post(&a, &format!("{p}/continue"), Value::Null).await;
        stop(&a, &p).await;
        let saved = get(&a, &path).await;
        assert_eq!(saved["edited"], true);
        assert_eq!(saved["markers"], changed["markers"]);
        check_continued_export(&a, &path, &request).await;
    }
    let v = get(&dir.app(Fake::default()), &p).await;
    assert_eq!(v["options"][0]["total_m"], 0.09);
    assert_eq!(v["options"][1]["edited"], true);
    assert_eq!(v["options"][2]["total_m"], 0.06);
    assert_ne!(v["best"], "A");
}

struct TooBig(bool, Arc<AtomicBool>);
impl Nester for TooBig {
    fn nest(&self, _: &Order, _: &NestRequest, cancel: &AtomicBool) -> Result<Marker, NestError> {
        self.1.store(true, SeqCst);
        while self.0 && !cancel.load(SeqCst) {
            std::thread::sleep(Duration::from_millis(1));
        }
        Err(NestError::PieceTooBig { piece: 0 })
    }
}
#[tokio::test]
async fn late_failure_keeps_publication_and_allows_continue() {
    for requested in [false, true] {
        let dir = Dir::new();
        let entered = Arc::new(AtomicBool::new(false));
        let a = dir.app(TooBig(requested, entered.clone()));
        let p = start(&a, settings(&upload(&a).await, 0)).await;
        if requested {
            wait(&a, &p, |_| entered.load(SeqCst)).await;
            stop(&a, &p).await;
        }
        let v = wait(&a, &p, |v| {
            v["state"] == if requested { "stopped" } else { "failed" }
        })
        .await;
        assert_eq!(v["options"][0]["total_m"], 0.06);
        drop(a);
        let a = dir.app(Fake::default());
        get(&a, &format!("{p}/options/A/export")).await;
        post(&a, &format!("{p}/continue"), Value::Null).await;
        stop(&a, &p).await;
        assert_eq!(get(&a, &p).await["options"][0]["total_m"], 0.06);
    }
}

#[tokio::test]
async fn failed_writes_allow_create_publish_stop_and_retry() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    std::fs::remove_dir(&dir.0).unwrap();
    let p = start(&a, settings(&id, 0)).await;
    let v = running(&a, &p).await;
    assert!(!v["warning"].as_str().unwrap().is_ascii());
    let q = start(&a, settings(&id, 0)).await;
    assert!(get(&a, &q).await["warning"].is_string());
    stop(&a, &q).await;
    assert!(get(&a, &q).await["warning"].is_string());
    stop(&a, &p).await;
    assert!(get(&a, &p).await["warning"].is_string());
    get(&a, &format!("{p}/options/A/export")).await;
    std::fs::create_dir(&dir.0).unwrap();
    post(&a, &format!("{p}/continue"), Value::Null).await;
    stop(&a, &p).await;
    assert!(get(&a, &p).await.get("warning").is_none());
    assert_eq!(get(&dir.app(Fake::default()), &p).await["best"], "A");
}

#[tokio::test]
async fn recovery_discards_only_bad_production() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let p = start(&a, settings(&upload(&a).await, 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);
    let mut s = read_state(&dir, &p);
    for spreads in [json!([]), json!([0, 2, 1]), json!([2]), json!([2, 2])] {
        s["options"][0]["plan"][0]["spreads"] = spreads;
        std::fs::write(state_path(&dir, &p), s.to_string()).unwrap();
        let a = dir.app(Fake::default());
        let v = get(&a, &p).await;
        assert_eq!(v["options"].as_array().unwrap().len(), 2);
        assert_eq!(v["options"][0]["key"], "B");
        assert!(v["options"][0].get("same_as").is_none());
        api(&a, "GET", &format!("{p}/options/A"), Value::Null, 404).await;
        get(&a, &format!("{p}/options/B/export")).await;
    }
}

#[tokio::test]
async fn check_bounds_coincident_placements_and_refuses_oversize() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let mut o = order();
    o["pieces"][0]["quantity"] = json!(1500);
    let mut b = layout();
    b["order_id"] = post(&a, "/orders", o).await["order_id"].clone();
    b["mode"] = json!("set");
    let pose = b["placements"][0].clone();
    b["placements"] = json!(
        (0..1500)
            .map(|i| {
                let mut p = pose.clone();
                p["copy"] = json!(i);
                p
            })
            .collect::<Vec<_>>()
    );
    let start = Instant::now();
    let v = post(&a, "/check", b.clone()).await;
    println!("1500 coincident placements {:?}", start.elapsed());
    assert!(start.elapsed() < Duration::from_secs(2));
    assert_eq!(v["problems"].as_array().unwrap().len(), 500);
    assert_eq!(v["more_problems"], true);
    assert!(v["incomplete_sets"].as_array().unwrap().is_empty());
    b["placements"].as_array_mut().unwrap().push(pose);
    let e = api(&a, "POST", "/check", b, 400).await;
    assert!(e["error"].as_str().unwrap().contains("1.500"));
}

fn variant_path(id: &Value) -> String {
    format!("/orders/{}/variant", id.as_str().unwrap())
}

#[tokio::test]
async fn documented_variant_nests_exports_reports_and_reopens_after_restart() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let source = example("Đơn gốc dùng cho ví dụ đổi cỡ");
    let old = post(&a, "/orders", source.clone()).await;
    let path = variant_path(&old["order_id"]);
    let request = example("Gửi lên `POST /orders/{order_id}/variant`");
    let (v, width_only) = tokio::join!(
        post(&a, &path, request),
        post(&a, &path, json!({"width":1400,"order":null}))
    );
    let mut expected = example("Trả về của `POST /orders/{order_id}/variant`");
    keys(&v, &example("Trả về của `POST /orders`"));
    expected["order_id"] = v["order_id"].clone();
    assert_eq!(v, expected);
    assert_ne!(v["order_id"], old["order_id"]);
    assert_ne!(v["order_id"], width_only["order_id"]);
    assert_eq!(width_only["width"], 1400.);
    assert_eq!(width_only["order"], old["order"]);
    assert_eq!(width_only["pieces"], old["pieces"]);
    let changed = post(
        &a,
        &path,
        json!({"width":null,"order":[{"size":"S","quantity":4}]}),
    )
    .await;
    assert_eq!(changed["width"], old["width"]);
    assert_eq!(changed["order"][0]["quantity"], 4);
    let marker = nested(
        &a,
        "/nest",
        json!({"order_id":v["order_id"],"mode":"one","ratio":[{"size":"XS","sets":1}],"seconds":5}),
    )
    .await;
    assert_eq!(marker["placements"][0]["size"], "XS");

    let p = start(
        &a,
        json!({"order_id":v["order_id"],"mode":"one","limits":{"max_sets":1},"max_minutes":1}),
    )
    .await;
    running(&a, &p).await;
    stop(&a, &p).await;
    drop(a);
    let a = dir.app(Fake::default());
    assert_eq!(get(&a, &format!("{p}/order")).await, v);
    api(&a, "POST", &path, json!({"width":1400}), 404).await;
    let restored = post(&a, &variant_path(&v["order_id"]), json!({"width":1300})).await;
    assert_eq!(restored["warnings"], v["warnings"]);
    let option = format!("/api/final{p}/options/A");
    let (_, html) = raw(&a, "GET", &format!("{option}/report"), String::new(), 200).await;
    for warning in v["warnings"].as_array().unwrap() {
        assert!(html.find(warning.as_str().unwrap()).unwrap() < html.find("<svg").unwrap());
    }
    let (_, text) = raw(&a, "GET", &format!("{option}/export"), String::new(), 200).await;
    let input = variant(
        &source.to_string(),
        Some(1450.),
        Some(&[("XL".into(), 2), ("XXXL".into(), 1), ("XS".into(), 1)]),
    )
    .unwrap();
    let (order, _) = parse_order(&input).unwrap();
    assert_eq!(
        check_export(&order, Mode::One, &Limits::default(), &text)
            .unwrap()
            .produced,
        [1, 2, 1]
    );
}

#[tokio::test]
async fn variant_rejects_bad_fields_without_changing_original_or_plain_report() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let id = upload(&a).await;
    let path = variant_path(&id);
    let original = async || {
        // Keeping the width or the counts shows what the stored order holds.
        let counts = post(&a, &path, json!({"width":1450})).await["order"].clone();
        let v = post(&a, &path, json!({"order":counts})).await;
        ["width", "order", "pieces", "table_len", "warnings"].map(|k| v[k].clone())
    };
    let before = original().await;
    for (body, field) in [
        (json!({"widht":1450}), "widht"),
        (json!({"order":[{"size":"S","qty":1}]}), "qty"),
        (json!({}), ""),
        (json!({"order":null,"width":null}), ""),
        (json!({"order":[]}), ""),
        (
            json!({"width":900,"order":[{"size":"S","quantity":0}]}),
            "S",
        ),
        (json!({"order":[{"size":"S","quantity":0}]}), "S"),
        (
            json!({"order":[{"size":"S","quantity":2},{"size":"S","quantity":1}]}),
            "S",
        ),
        (json!({"order":[{"size":"M","quantity":1}]}), "M"),
    ] {
        let e = api(&a, "POST", &path, body, 400).await;
        assert!(e["error"].as_str().unwrap().contains(field), "{e}");
    }
    assert_eq!(original().await, before);
    let p = start(&a, settings(&id, 0)).await;
    running(&a, &p).await;
    stop(&a, &p).await;
    let (_, html) = raw(
        &a,
        "GET",
        &format!("/api/final{p}/options/A/report"),
        String::new(),
        200,
    )
    .await;
    assert!(!html.contains("ước tính"));
}

#[tokio::test]
async fn grading_refusals_leave_each_source_usable() {
    let dir = Dir::new();
    let a = dir.app(Fake::default());
    let base = example("Đơn gốc dùng cho ví dụ đổi cỡ");
    for (size, field, value) in [
        ("ABC", "size", json!("M")),
        ("XXXL", "size", json!("M")),
        ("XS", "size", json!("28")),
        ("XXL", "size", json!("2XL")),
        ("XS", "id", json!("R2")),
        ("XS", "quantity", json!(2)),
        (
            "XS",
            "vertices",
            json!([[0, 0], [199.5, 0], [199.5, 60], [0, 60]]),
        ),
        (
            "XS",
            "vertices",
            json!([[0, 0], [110, 0], [110, 110], [0, 60]]),
        ),
        ("35", "size", json!("30")),
    ] {
        let mut input = base.clone();
        input["pieces"].as_array_mut().unwrap().truncate(2);
        input["pieces"][1][field] = value;
        if size == "35" {
            input["pieces"][0]["size"] = json!("28");
            input["order"] = json!({"28":1});
        } else {
            input["order"] = json!({"S":1});
        }
        let old = post(&a, "/orders", input).await;
        let path = variant_path(&old["order_id"]);
        let e = api(
            &a,
            "POST",
            &path,
            json!({"order":[{"size":size,"quantity":1}]}),
            400,
        )
        .await;
        assert!(e["error"].as_str().unwrap().contains(size), "{e}");
        let copy = post(&a, &path, json!({"width":1450})).await;
        assert_eq!(copy["order"], old["order"]);
        assert_eq!(copy["pieces"], old["pieces"]);
    }
}
