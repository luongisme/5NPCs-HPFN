use clap::{Args, Parser};
use hpfn::{
    nest::SparrowNester,
    pack::{DuoNester, PackNester},
};
use hpfn_planner::{
    Limits, Line, Mode, NestRequest, Nester, Order, Plan, PlanOption, Search, SearchError,
    SearchOptions, Summary, Update, check_export, export, metrics, parse_order,
};
use serde_json::{Value, json};
use std::{
    error::Error,
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    process::ExitCode,
    sync::atomic::AtomicBool,
    time::Instant,
};

type CliResult<T> = Result<T, Box<dyn Error>>;

fn parse_mode(text: &str) -> Result<Mode, String> {
    serde_json::from_value(Value::String(text.into())).map_err(|e| e.to_string())
}

fn share(text: &str) -> Result<f64, String> {
    let n = text.parse::<f64>().map_err(|e| e.to_string())?;
    if !(0.0..=1.0).contains(&n) {
        return Err("expected a share between 0 and 1".into());
    }
    Ok(n)
}

fn seconds(text: &str) -> Result<f64, String> {
    let n = text.parse::<f64>().map_err(|e| e.to_string())?;
    if !n.is_finite() || n < 0. {
        return Err("expected finite, non-negative seconds".into());
    }
    Ok(n)
}

#[derive(Args)]
struct Constraints {
    #[arg(long, value_parser = parse_mode)]
    mode: Mode,
    #[arg(long)]
    max_plies: Option<u32>,
    #[arg(long)]
    max_sets: Option<u32>,
    #[arg(long, value_name = "MM")]
    table: Option<f64>,
}

impl Constraints {
    fn limits(&self, order: &Order) -> Limits {
        Limits {
            max_plies: self.max_plies,
            max_sets: self.max_sets,
            table_len: self.table.or(order.table_len),
        }
    }
}

#[derive(Parser)]
enum Cli {
    /// Create a new order with a different width or size mix.
    Variant {
        input: PathBuf,
        #[arg(long, value_name = "MM", required_unless_present = "order")]
        width: Option<f64>,
        #[arg(long, value_name = "SIZE:COUNT,...")]
        order: Option<String>,
        #[arg(long)]
        out: PathBuf,
    },
    /// Nest one marker for a specified mix.
    Nest {
        order: PathBuf,
        #[arg(long)]
        ratio: String,
        #[arg(long, value_parser = parse_mode)]
        mode: Mode,
        #[arg(long, default_value_t = 60.)]
        seconds: f64,
        #[arg(long, default_value_t = 1)]
        seed: u64,
        #[arg(long)]
        max_len: Option<f64>,
        #[arg(long, default_value_t = SparrowNester::default().gap)]
        gap: f64,
        #[arg(long, hide = true)]
        start: Option<PathBuf>,
        #[arg(long, hide = true)]
        symmetric: bool,
        #[arg(long, hide = true, value_parser = ["sparrow", "pack"])]
        engine: Option<String>,
        #[arg(long, hide = true, default_value_t = 1)]
        threads: usize,
        #[arg(long, hide = true, default_value_t = 0.25, value_parser = share)]
        big_first: f64,
        #[arg(long)]
        out: PathBuf,
    },
    /// Solve the whole order and write the available options.
    Plan {
        order: PathBuf,
        #[command(flatten)]
        constraints: Constraints,
        #[arg(long, default_value_t = SearchOptions::default().max_seconds, value_parser = seconds)]
        seconds: f64,
        #[arg(long, default_value_t = SearchOptions::default().idle_seconds, value_parser = seconds)]
        idle: f64,
        // Tuning only; the server always uses the defaults.
        #[arg(long, hide = true, default_value_t = SearchOptions::default().round_seconds, value_parser = seconds)]
        round: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().min_job_seconds, value_parser = seconds)]
        job_min: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().max_job_seconds, value_parser = seconds)]
        job_max: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().seconds_per_set, value_parser = seconds)]
        job_per_set: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().bonus, value_parser = seconds)]
        bonus: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().cold_share, value_parser = share)]
        cold_share: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().symmetric_share, value_parser = share)]
        symmetric_share: f64,
        #[arg(long, hide = true, default_value_t = SearchOptions::default().symmetric_runs)]
        symmetric_runs: usize,
        #[arg(long, hide = true, value_delimiter = ',', value_parser = share)]
        pack_shares: Option<Vec<f64>>,
        #[arg(long, default_value_t = SearchOptions::default().threads)]
        threads: usize,
        #[arg(long, default_value_t = SearchOptions::default().seed)]
        seed: u64,
        #[arg(long)]
        out: PathBuf,
    },
    /// Check an official result against the order and limits.
    Check {
        order: PathBuf,
        result: PathBuf,
        #[command(flatten)]
        constraints: Constraints,
    },
}

fn parse_ratio(o: &Order, text: &str) -> Result<Vec<u32>, String> {
    let mut ratio = vec![0; o.sizes.len()];
    for entry in text.split(',') {
        let (size, n) = entry.split_once(':').ok_or("expected size:count")?;
        let i = o
            .sizes
            .iter()
            .position(|s| s == size)
            .ok_or_else(|| format!("unknown size {size}"))?;
        if ratio[i] != 0 {
            return Err(format!("duplicate size {size}"));
        }
        ratio[i] = n.parse().map_err(|_| format!("invalid count {n}"))?;
        if ratio[i] == 0 {
            return Err("expected positive count".into());
        }
    }
    Ok(ratio)
}

fn checked(order: &Order, mode: Mode, limits: &Limits, text: &str) -> CliResult<Summary> {
    check_export(order, mode, limits, text).map_err(|problems| {
        problems
            .iter()
            .map(ToString::to_string)
            .collect::<Vec<_>>()
            .join("\n")
            .into()
    })
}

const OUTPUT_EXISTS: &str = "File kết quả đã tồn tại. Hãy chọn tên file mới.";

fn write_new(path: &Path, text: &str) -> CliResult<()> {
    match fs::File::create_new(path) {
        Ok(mut file) => file.write_all(text.as_bytes())?,
        Err(e) if e.kind() == ErrorKind::AlreadyExists => return Err(OUTPUT_EXISTS.into()),
        Err(e) => return Err(e.into()),
    }
    Ok(())
}

// Validate the exact decimal text that goes to disk.
fn write_checked(
    order: &Order,
    mode: Mode,
    limits: &Limits,
    plan: &Plan,
    path: &Path,
    save_poses: bool,
) -> CliResult<()> {
    let mut text = export(order, plan);
    if save_poses {
        let mut file: Value = serde_json::from_str(&text)?;
        file["poses"] = json!(plan.lines[0].marker.placed);
        text = serde_json::to_string(&file)?;
    }
    checked(order, mode, limits, &text)?;
    if save_poses {
        // The path may have appeared while the nest was running.
        write_new(path, &text)?;
    } else {
        // Replace the entry only after a full write. The old file may be a
        // good result, or a hard link to the order file.
        let part = path.with_extension(format!("{}.part", std::process::id()));
        let mut file = fs::File::create_new(&part)?;
        let written = file
            .write_all(text.as_bytes())
            .and_then(|()| file.sync_all());
        drop(file);
        if let Err(e) = written.and_then(|()| fs::rename(&part, path)) {
            let _ = fs::remove_file(&part);
            return Err(e.into());
        }
    }
    Ok(())
}

fn summary(order: &Order, plan: &Plan) -> Value {
    let m = metrics(order, plan, 0.);
    let lines: Vec<_> = plan
        .lines
        .iter()
        .map(|line| {
            let plies: u64 = line.spreads.iter().copied().map(u64::from).sum();
            (&line.marker.ratio, line.marker.length, plies)
        })
        .collect();
    json!({"efficiency":m.overall_efficiency_pct, "total_m":m.fabric_m,
        "markers":m.marker_count, "spreads":m.spread_count, "lines":lines})
}

fn parse_counts(text: &str) -> CliResult<Vec<(String, u32)>> {
    text.split(',')
        .map(|item| {
            let (size, n) = item.split_once(':').ok_or("Cần ghi cỡ:số lượng.")?;
            let n = n
                .trim()
                .parse()
                .map_err(|_| format!("Số lượng cỡ {size} không hợp lệ."))?;
            // Names stay exact: "XL" and " XL" can be two sizes of one file.
            Ok((size.to_owned(), n))
        })
        .collect()
}

fn run(cli: Cli) -> CliResult<()> {
    let path = match &cli {
        Cli::Variant { input, .. } => input,
        Cli::Nest { order, .. } | Cli::Plan { order, .. } | Cli::Check { order, .. } => order,
    };
    let input = fs::canonicalize(path)?;
    let mut text = fs::read_to_string(path)?;
    if let Cli::Variant { width, order, .. } = &cli {
        let counts = order.as_deref().map(parse_counts).transpose()?;
        text = hpfn_planner::variant(&text, *width, counts.as_deref())?;
    }
    let (mut order, warnings) = parse_order(&text)?;
    for warning in &warnings {
        eprintln!("{warning}");
    }
    let file = path.file_name().and_then(|s| s.to_str()).map(str::to_owned);
    let stop = AtomicBool::new(false);
    match cli {
        Cli::Variant { out, .. } => {
            let estimated: Vec<_> = warnings
                .iter()
                .filter_map(|w| match w {
                    hpfn_planner::Warning::Estimated(size) => Some(size),
                    _ => None,
                })
                .collect();
            write_new(&out, &text)?;
            println!(
                "{}",
                json!({"sizes":order.sizes,"counts":order.demand,"width":order.width,"estimated":estimated})
            );
        }
        Cli::Nest {
            ratio,
            mode,
            seconds,
            seed,
            max_len,
            gap,
            start,
            symmetric,
            engine,
            threads,
            big_first,
            out,
            ..
        } => {
            match fs::symlink_metadata(&out) {
                Ok(_) => return Err(OUTPUT_EXISTS.into()),
                Err(e) if e.kind() == ErrorKind::NotFound => {}
                Err(e) => return Err(e.into()),
            }
            let budget = hpfn::compact::NestBudget::new(Instant::now(), seconds)
                .ok_or("invalid time budget")?;
            let mut req = NestRequest {
                ratio: parse_ratio(&order, &ratio)?,
                mode,
                seconds: budget.nest_seconds,
                seed,
                max_len,
                symmetric,
                start: if let Some(path) = start {
                    #[derive(serde::Deserialize)]
                    struct Saved {
                        poses: Vec<hpfn_planner::Placed>,
                    }
                    Some(serde_json::from_slice::<Saved>(&fs::read(path)?)?.poses)
                } else {
                    None
                },
            };
            if engine.as_deref() == Some("pack") && gap != SparrowNester::default().gap {
                return Err("--gap needs --engine sparrow".into());
            }
            let nester: &dyn Nester = if engine.as_deref() == Some("pack") {
                &PackNester { threads, big_first }
            } else {
                &SparrowNester {
                    gap,
                    ..Default::default()
                }
            };
            let symmetric = req.use_symmetry(&order);
            // The translation LP moves partners independently. Spend its time
            // inside the paired search instead.
            let paired_pack = symmetric && engine.as_deref() == Some("pack");
            if paired_pack {
                req.seconds = seconds;
            }
            let marker = nester
                .nest(&order, &req, &stop)
                .map_err(|e| format!("{e:?}"))?;
            // A single-marker export covers one ply of the requested mix.
            order.demand = req.ratio;
            let limits = Limits {
                table_len: max_len,
                ..Default::default()
            };
            let marker = if paired_pack {
                marker
            } else {
                hpfn_planner::search::checked_compaction(
                    nester,
                    &order,
                    &marker,
                    &limits,
                    budget.deadline(),
                    &stop,
                )
                .unwrap_or(marker)
            };
            let plan = Plan {
                lines: vec![Line {
                    marker,
                    spreads: vec![1],
                }],
            };
            write_checked(&order, mode, &limits, &plan, &out, true)?;
            let marker = &plan.lines[0].marker;
            let mut info = json!({"file":file, "ratio":ratio, "mode":mode, "seed":seed,
                "seconds":seconds, "length":marker.length, "pieces":marker.placed.len(), "symmetric":symmetric,
                "efficiency":metrics(&order, &plan, 0.).overall_efficiency_pct});
            // Keep the original JSON contract for callers that omit --engine.
            if let Some(engine) = engine {
                info["engine"] = json!(engine);
            }
            println!("{info}");
        }
        Cli::Check {
            result,
            constraints,
            ..
        } => {
            let limits = constraints.limits(&order);
            let result = checked(
                &order,
                constraints.mode,
                &limits,
                &fs::read_to_string(result)?,
            )?;
            let mut info = summary(&order, &result.plan);
            info["produced"] = json!(result.produced);
            println!("OK {info}");
        }
        Cli::Plan {
            constraints,
            seconds,
            idle,
            round,
            job_min,
            job_max,
            job_per_set,
            bonus,
            cold_share,
            symmetric_share,
            symmetric_runs,
            pack_shares,
            threads,
            seed,
            out,
            ..
        } => {
            let mode = constraints.mode;
            let limits = constraints.limits(&order);
            if job_min > job_max {
                return Err("--job-min exceeds --job-max".into());
            }
            let options = SearchOptions {
                max_seconds: seconds,
                idle_seconds: idle,
                round_seconds: round,
                min_job_seconds: job_min,
                max_job_seconds: job_max,
                seconds_per_set: job_per_set,
                bonus,
                cold_share,
                symmetric_share,
                symmetric_runs,
                threads,
                seed,
                ..Default::default()
            };
            for name in ["A", "B", "C"] {
                if fs::canonicalize(out.join(format!("{name}.json"))).is_ok_and(|p| p == input) {
                    return Err("Thư mục kết quả chứa chính file đơn hàng".into());
                }
            }
            let mut nester = DuoNester::default();
            if let Some(shares) = pack_shares {
                nester.shares = shares.try_into().map_err(|_| "expected three shares")?;
            }
            let start = Instant::now();
            let elapsed = || start.elapsed().as_secs_f64();
            let plans =
                Search::run(
                    &order,
                    mode,
                    &limits,
                    options,
                    &nester,
                    &stop,
                    |update| match update {
                        Update::Log(message) => eprintln!("{message}"),
                        Update::Plan(p) => {
                            let m = metrics(&order, &p.a.plan, 0.);
                            eprintln!(
                                "{}",
                                json!({"elapsed":elapsed(), "efficiency":m.overall_efficiency_pct,
                            "total_m":m.fabric_m, "markers":m.marker_count})
                            );
                        }
                    },
                )?;
            let mut report = json!({"file":file, "mode":mode, "elapsed":elapsed(),
                "limits":{"max_plies":limits.max_plies, "max_sets":limits.max_sets, "table_len":limits.table_len}});
            fs::create_dir_all(&out)?;
            for (name, option) in [
                ("A", Some(&plans.a)),
                ("B", plans.b.as_ref()),
                ("C", plans.c.as_ref()),
            ] {
                let target = out.join(format!("{name}.json"));
                report[name] = match option {
                    None => {
                        // An earlier run may have left this option behind.
                        if target.exists() {
                            fs::remove_file(&target)?;
                        }
                        Value::Null
                    }
                    Some(PlanOption { plan, same_as, .. }) => {
                        write_checked(&order, mode, &limits, plan, &target, false)?;
                        match same_as {
                            Some(id) => json!({"same_as":format!("{id:?}")}),
                            None => summary(&order, plan),
                        }
                    }
                };
            }
            println!("{report}");
        }
    }
    Ok(())
}

fn main() -> ExitCode {
    match run(Cli::parse()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(e) => {
            eprintln!("{e}");
            if e.is::<SearchError>() {
                ExitCode::from(2)
            } else {
                ExitCode::FAILURE
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn counts_keep_size_names_exact() {
        let counts = parse_counts(" XL :2,S: 1").unwrap();
        assert_eq!(counts, [(" XL ".to_owned(), 2), ("S".to_owned(), 1)]);
    }

    #[test]
    fn variant_cli_validates_before_create_and_preserves_existing_output() {
        let input = Path::new(env!("CARGO_MANIFEST_DIR")).join("data/final/228.json");
        let out = std::env::temp_dir().join(format!("hpfn-variant-{}.json", rand::random::<u64>()));
        let invoke_on = |input: &Path, counts: &str| {
            run(Cli::try_parse_from([
                "hpfn-final",
                "variant",
                input.to_str().unwrap(),
                "--width",
                "1450",
                "--order",
                counts,
                "--out",
                out.to_str().unwrap(),
            ])?)
        };
        let invoke = |counts: &str| invoke_on(&input, counts);
        for bad in ["XL", "XL:two", "XL:0", "S:1,S:1", "ABC:1"] {
            assert!(invoke(bad).is_err());
            assert!(!out.exists());
        }
        // XS would be 0.5 mm long. Only the check of the finished order sees it.
        let thin = out.with_extension("in");
        let piece = |s, w: f64| json!({"size":s,"id":"a","quantity":1,"vertices":[[0.,0.],[w,0.],[w,60.],[0.,60.]]});
        let text = json!({"W":1500,"order":{"S":1},"pieces":[piece("S", 100.), piece("M", 199.5)]});
        fs::write(&thin, text.to_string()).unwrap();
        let e = invoke_on(&thin, "XS:1").unwrap_err().to_string();
        fs::remove_file(thin).unwrap();
        assert!(e.contains("1 mm") && !out.exists(), "{e}");
        invoke("XL:2,XXXL:1,XS:1").unwrap();
        let text = fs::read_to_string(&out).unwrap();
        let (o, w) = parse_order(&text).unwrap();
        assert_eq!(o.width, 1450.);
        assert_eq!(o.sizes, ["XS", "XL", "XXXL"]);
        assert_eq!(o.demand, [1, 2, 1]);
        assert_eq!(
            w.iter()
                .filter(|w| matches!(w, hpfn_planner::Warning::Estimated(_)))
                .count(),
            2
        );
        assert_eq!(invoke("M:3").unwrap_err().to_string(), OUTPUT_EXISTS);
        assert_eq!(fs::read_to_string(&out).unwrap(), text);
        fs::remove_file(out).unwrap();
    }

    #[test]
    fn nest_write_refuses_a_file_created_after_preflight() {
        let (order, _) =
            parse_order(include_str!("../../planner/tests/fixtures/quantity.json")).unwrap();
        let plan =
            hpfn_planner::fallback::plan_zero(&order, Mode::One, &Limits::default()).unwrap();
        let path = std::env::temp_dir().join(format!("hpfn-race-{}.json", std::process::id()));
        assert!(!path.exists());
        fs::write(&path, "other writer").unwrap();
        let result = write_checked(&order, Mode::One, &Limits::default(), &plan, &path, true);
        let bytes = fs::read(&path).unwrap();
        fs::remove_file(&path).unwrap();
        assert!(result.unwrap_err().to_string().contains("File kết quả"));
        assert_eq!(bytes, b"other writer");
    }

    #[test]
    fn bypassed_nester_check_cannot_write_overlapping_pieces() {
        let (order, _) = parse_order(
            r#"{"W":100,"order":{"S":1},"pieces":[
            {"id":"R","size":"S","quantity":2,"vertices":[[0,0],[60,0],[60,80],[0,80]]}
        ]}"#,
        )
        .unwrap();
        let mut start = hpfn_planner::fallback::shelves(&order, Mode::One, &[1]).placed;
        start[0].locked = true;
        start[1].tx = start[0].tx;
        let nester = SparrowNester {
            check: |_, _, _| Ok(()),
            ..Default::default()
        };
        let request = NestRequest {
            ratio: vec![1],
            mode: Mode::One,
            seconds: 0.,
            seed: 1,
            max_len: None,
            start: Some(start.clone()),
            symmetric: false,
        };
        // The export check inside the nester still refuses this start.
        assert!(
            nester
                .nest(&order, &request, &AtomicBool::new(false))
                .is_err()
        );
        // So build the overlap by hand: writing must refuse it on its own.
        let marker = hpfn_planner::Marker {
            ratio: vec![1],
            mode: Mode::One,
            length: start[0].tx + 60.,
            placed: start,
        };
        let plan = Plan {
            lines: vec![Line {
                marker,
                spreads: vec![1],
            }],
        };
        let file = std::env::temp_dir().join(format!("rejected-{}.json", std::process::id()));
        assert!(!file.exists());
        let error =
            write_checked(&order, Mode::One, &Limits::default(), &plan, &file, false).unwrap_err();
        assert!(error.to_string().contains("chồng lấn"));
        assert!(!file.exists());
    }
}
