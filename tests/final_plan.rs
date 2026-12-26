use hpfn_planner::{
    Limits, Mode, Search, SearchOptions, Update, check_export, export, parse_order,
};
use serde_json::{Value, json};
use std::{
    fs,
    path::PathBuf,
    process::{Command, Output},
    sync::atomic::AtomicBool,
};

const ORDER: &str = r#"{"W":100,"L":59,"note":"warn","order":{"S":5},"pieces":[
    {"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}
]}"#;

#[test]
fn planner_sample() {
    let (order, warnings) = parse_order(ORDER).unwrap();
    assert_eq!(warnings[0].to_string(), "Bỏ qua trường không xác định note");
    let limits = Limits {
        max_plies: Some(2),
        max_sets: Some(1),
        table_len: Some(60.),
    };
    let mut published = 0;
    let result = Search::run(
        &order,
        Mode::One,
        &limits,
        SearchOptions {
            max_seconds: 0.,
            threads: 1,
            ..Default::default()
        },
        &hpfn::nest::SparrowNester::default(),
        &AtomicBool::new(false),
        |update| {
            if let Update::Plan(_) = update {
                published += 1
            }
        },
    )
    .unwrap();
    assert_eq!(published, 1);
    let text = export(&order, &result.a.plan);
    eprintln!("{text}");
    assert_eq!(
        check_export(&order, Mode::One, &limits, &text)
            .unwrap()
            .produced,
        [5]
    );
    assert_eq!(
        serde_json::from_str::<Value>(&text).unwrap(),
        json!({
            "markers":[{"marker_id":1,"spreads":[2,2,1]}],
            "placements":[{"marker_id":1,"set_id":1,"size":"S","piece_id":"R1",
                "vertices":[[0,0],[60,0],[60,80],[0,80]]}]
        })
    );
}

struct Fixture(PathBuf);
impl Fixture {
    fn new(name: &str, data: &str) -> Self {
        let dir = std::env::temp_dir().join(format!("hpfn-{name}-{}", std::process::id()));
        fs::create_dir(&dir).unwrap();
        fs::write(dir.join("order.json"), data).unwrap();
        Self(dir)
    }
    fn run(&self, args: &[&str]) -> Output {
        Command::new(env!("CARGO_BIN_EXE_hpfn-final"))
            .current_dir(&self.0)
            .args(args)
            .output()
            .unwrap()
    }
}
impl Drop for Fixture {
    fn drop(&mut self) {
        fs::remove_dir_all(&self.0).unwrap();
    }
}

#[test]
fn default_plan_stops_at_floor() {
    let fixture = Fixture::new(
        "floor",
        r#"{"W":100,"order":{"S":1},"pieces":[
            {"size":"S","id":"R1","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}
        ]}"#,
    );
    let start = std::time::Instant::now();
    let run = fixture.run(&[
        "plan",
        "order.json",
        "--mode",
        "set",
        "--seconds",
        "20",
        "--out",
        "out",
    ]);
    let elapsed = start.elapsed();
    let log = String::from_utf8(run.stderr).unwrap();
    assert!(run.status.success(), "{log}");
    assert!(elapsed.as_secs_f64() < 5., "{elapsed:?} {log}");
    assert!(log.trim_end().ends_with("reason=floor"), "{log}");
}

#[test]
fn table_override_publications_metrics_and_export_checks() {
    for mode in ["free", "set", "one"] {
        let fixture = Fixture::new(mode, ORDER);
        let failed = fixture.run(&[
            "plan",
            "order.json",
            "--mode",
            mode,
            "--seconds",
            "0",
            "--threads",
            "1",
            "--out",
            "out",
        ]);
        assert_eq!(failed.status.code(), Some(2));
        assert!(
            String::from_utf8_lossy(&failed.stderr)
                .contains("Chi tiết S/R1 vượt khổ vải hoặc chiều dài bàn")
        );
        assert!(!fixture.0.join("out/A.json").exists());
        let run = fixture.run(&[
            "plan",
            "order.json",
            "--mode",
            mode,
            "--max-plies",
            "2",
            "--max-sets",
            "1",
            "--table",
            "60",
            "--seconds",
            "0",
            "--cold-share",
            "0.25",
            "--symmetric-share",
            "1",
            "--symmetric-runs",
            "0",
            "--idle",
            "1",
            "--threads",
            "1",
            "--seed",
            "7",
            "--out",
            "out",
        ]);
        assert!(
            run.status.success(),
            "{}",
            String::from_utf8_lossy(&run.stderr)
        );
        let stderr = String::from_utf8(run.stderr).unwrap();
        let mut lines = stderr.lines();
        assert_eq!(lines.next(), Some("Bỏ qua trường không xác định note"));
        let progress: Value = serde_json::from_str(lines.next().unwrap()).unwrap();
        // The search ends with one summary line.
        let end = lines.next().unwrap();
        assert_eq!(
            end,
            "jobs=0 mixes=0 sets={} cold=0 warm=0 sym=0 compact=0 reason=time"
        );
        assert!(lines.next().is_none());
        assert_eq!(progress["efficiency"], 80.);
        assert_eq!(progress["total_m"], 0.3);
        assert_eq!(progress["markers"], 1);
        let stdout = String::from_utf8(run.stdout).unwrap();
        assert_eq!(stdout.lines().count(), 1);
        let report: Value = serde_json::from_str(&stdout).unwrap();
        assert_eq!(report["file"], "order.json");
        assert_eq!(report["mode"], mode);
        assert!(report["elapsed"].as_f64().unwrap() >= progress["elapsed"].as_f64().unwrap());
        assert_eq!(
            report["limits"],
            json!({"max_plies":2,"max_sets":1,"table_len":60.})
        );
        assert_eq!(
            report["A"],
            json!({"efficiency":80.,"total_m":0.3,"markers":1,"spreads":3,"lines":[[[1],60.,5]]})
        );
        assert_eq!(report["B"], json!({"same_as":"A"}));
        assert_eq!(report["C"], json!({"same_as":"A"}));
        for file in ["out/A.json", "out/B.json", "out/C.json"] {
            let ok = fixture.run(&[
                "check",
                "order.json",
                file,
                "--mode",
                mode,
                "--table",
                "60",
                "--max-plies",
                "2",
                "--max-sets",
                "1",
            ]);
            assert!(
                ok.status.success(),
                "{}",
                String::from_utf8_lossy(&ok.stderr)
            );
            let summary = String::from_utf8(ok.stdout).unwrap();
            let checked: Value =
                serde_json::from_str(summary.trim().strip_prefix("OK ").unwrap()).unwrap();
            assert_eq!(checked["produced"], json!([5]));
            assert_eq!(checked["total_m"], 0.3);
        }
        for (args, problem) in [
            (&[][..], "vượt giới hạn bàn"),
            (
                &["--table", "60", "--max-plies", "1"][..],
                "số lớp không hợp lệ",
            ),
            (
                &["--table", "60", "--max-sets", "0"][..],
                "bộ vượt giới hạn",
            ),
        ] {
            let mut command = vec!["check", "order.json", "out/A.json", "--mode", mode];
            command.extend(args);
            let invalid = fixture.run(&command);
            assert_eq!(invalid.status.code(), Some(1));
            assert!(String::from_utf8_lossy(&invalid.stderr).contains(problem));
        }
    }
}

#[test]
fn mixed_sizes_weight_efficiency_by_fabric_and_omit_unavailable_chain() {
    let f = Fixture::new(
        "mixed",
        r#"{"W":100,"order":{"M":2,"S":5},"pieces":[
        {"size":"M","id":"R","quantity":1,"vertices":[[0,0],[30,0],[30,50],[0,50]]},
        {"size":"S","id":"R","quantity":1,"vertices":[[0,0],[60,0],[60,80],[0,80]]}
    ]}"#,
    );
    let run = f.run(&[
        "plan",
        "order.json",
        "--mode",
        "one",
        // Too short for the shelved chain, so option C stays away.
        "--table",
        "60",
        "--seconds",
        "0",
        "--threads",
        "1",
        "--out",
        "out",
    ]);
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let report: Value = serde_json::from_slice(&run.stdout).unwrap();
    // (4800 * 5 + 1500 * 2) / (100 * 360) = 75%, not the unweighted 65%.
    assert_eq!(
        report["A"],
        json!({"efficiency":75.,"total_m":0.36,"markers":2,"spreads":2,
        "lines":[[[1,0],60.,5],[[0,1],30.,2]]})
    );
    assert_eq!(report.get("C"), Some(&Value::Null));
    assert!(!f.0.join("out/C.json").exists());
    let mut text: Value =
        serde_json::from_slice(&fs::read(f.0.join("out/A.json")).unwrap()).unwrap();
    text["markers"][0]["spreads"] = json!([4]);
    fs::write(f.0.join("wrong.json"), text.to_string()).unwrap();
    let invalid = f.run(&["check", "order.json", "wrong.json", "--mode", "one"]);
    assert_eq!(invalid.status.code(), Some(1));
    assert!(String::from_utf8_lossy(&invalid.stderr).contains("Cỡ S: cần 5, đã cắt 4"));
}

#[test]
fn not_found_preserves_existing_output() {
    let f = Fixture::new(
        "not-found",
        &ORDER.replace("\"quantity\":1", "\"quantity\":2"),
    );
    fs::write(f.0.join("A.json"), "previous").unwrap();
    let run = f.run(&[
        "plan",
        "order.json",
        "--mode",
        "free",
        "--table",
        "100",
        "--seconds",
        "0",
        "--threads",
        "1",
        "--out",
        ".",
    ]);
    assert_eq!(run.status.code(), Some(2));
    assert!(
        String::from_utf8_lossy(&run.stderr)
            .contains("Không tìm thấy sơ đồ trong giới hạn chiều dài bàn")
    );
    assert_eq!(fs::read_to_string(f.0.join("A.json")).unwrap(), "previous");
}

#[test]
fn plan_output_never_writes_through_a_link_to_the_order() {
    let f = Fixture::new("plan-link", ORDER);
    let order = f.0.join("order.json");
    let before = fs::read_to_string(&order).unwrap();
    fs::create_dir_all(f.0.join("out")).unwrap();
    fs::hard_link(&order, f.0.join("out/A.json")).unwrap();
    let run = f.run(&[
        "plan",
        "order.json",
        "--mode",
        "one",
        "--table",
        "100",
        "--seconds",
        "0",
        "--threads",
        "1",
        "--out",
        "out",
    ]);
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    assert_eq!(fs::read_to_string(&order).unwrap(), before);
    assert_ne!(fs::read_to_string(f.0.join("out/A.json")).unwrap(), before);
}

#[test]
fn nest_refuses_to_overwrite_order_or_start() {
    let f = Fixture::new("nest-inputs", ORDER);
    let args = [
        "nest",
        "order.json",
        "--ratio",
        "S:1",
        "--mode",
        "one",
        "--seconds",
        "0",
    ];
    let saved = f.run(&[&args[..], &["--out", "start.json"]].concat());
    assert!(saved.status.success(), "{saved:?}");
    let order = f.0.join("order.json");
    let start = f.0.join("start.json");
    // Preserve even insignificant bytes that re-exporting the same poses would lose.
    let mut poses = fs::read(&start).unwrap();
    poses.push(b'\n');
    fs::hard_link(&order, f.0.join("linked-order.json")).unwrap();
    fs::hard_link(&start, f.0.join("linked-start.json")).unwrap();
    let other = f.0.join("other.json");
    fs::write(&other, b"keep me").unwrap();
    let mut failures = vec![];
    for out in [
        "order.json",
        "./order.json",
        "start.json",
        "./start.json",
        "linked-order.json",
        "linked-start.json",
        "other.json",
    ] {
        fs::write(&order, ORDER).unwrap();
        fs::write(&start, &poses).unwrap();
        let result = f.run(&[&args[..], &["--start", "start.json", "--out", out]].concat());
        if result.status.success()
            || !String::from_utf8_lossy(&result.stderr).contains("File kết quả")
            || fs::read(&order).unwrap() != ORDER.as_bytes()
            || fs::read(&start).unwrap() != poses
            || fs::read(&other).unwrap() != b"keep me"
        {
            failures.push(out);
        }
    }
    assert!(failures.is_empty(), "unprotected inputs: {failures:?}");
    // Refuse before even loading the search seed.
    let result = f.run(
        &[
            &args[..],
            &["--start", "missing.json", "--out", "other.json"],
        ]
        .concat(),
    );
    assert!(!result.status.success());
    assert!(String::from_utf8_lossy(&result.stderr).contains("File kết quả"));
}

#[test]
fn hidden_nest_flags_roundtrip_exact_poses() {
    let f = Fixture::new("poses", &ORDER.replace(r#""S":5"#, r#""S":2"#));
    let nest = |args: &[&str]| {
        let mut cmd = vec![
            "nest",
            "order.json",
            "--ratio",
            "S:2",
            "--mode",
            "set",
            "--seconds",
            "0",
        ];
        cmd.extend(args);
        let result = f.run(&cmd);
        assert!(
            result.status.success(),
            "{}",
            String::from_utf8_lossy(&result.stderr)
        );
        serde_json::from_slice::<Value>(&result.stdout).unwrap()["symmetric"].clone()
    };
    assert_eq!(nest(&["--symmetric", "--out", "a.json"]), true);
    assert_eq!(
        nest(&[
            "--start",
            "a.json",
            "--symmetric",
            "--seed",
            "2",
            "--out",
            "b.json"
        ]),
        true
    );
    let read =
        |name: &str| serde_json::from_slice::<Value>(&fs::read(f.0.join(name)).unwrap()).unwrap();
    let a = read("a.json");
    assert_eq!(a["poses"].as_array().unwrap().len(), 2);
    assert_eq!(a["poses"], read("b.json")["poses"]);
    // A lock disables paired search. The movable set keeps its start direction.
    let mut locked = a.clone();
    for p in locked["poses"].as_array_mut().unwrap() {
        p["locked"] = json!(p["key"]["set"] == 2);
    }
    fs::write(f.0.join("locked.json"), locked.to_string()).unwrap();
    assert_eq!(
        nest(&["--start", "locked.json", "--symmetric", "--out", "c.json"]),
        false
    );
    assert!(
        f.run(&[
            "check",
            "order.json",
            "a.json",
            "--mode",
            "set",
            "--table",
            "200"
        ])
        .status
        .success()
    );
    for (cmd, flags) in [
        ("nest", &["--symmetric", "--start"][..]),
        (
            "plan",
            &["--cold-share", "--symmetric-share", "--symmetric-runs"][..],
        ),
    ] {
        let help = f.run(&[cmd, "--help"]);
        assert!(help.status.success());
        for flag in flags {
            assert!(!String::from_utf8_lossy(&help.stdout).contains(flag));
        }
    }
}
