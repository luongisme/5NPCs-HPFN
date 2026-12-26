use Rot::{R0, R180};
use geo::{Area, BooleanOps, Polygon};
use hpfn::nest::SparrowNester;
use hpfn_planner::*;
use serde_json::{Value, json};
use std::{
    collections::{HashMap, HashSet},
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

#[test]
fn single_piece() {
    assert_eq!(nester().gap, 0.005);
    let marker = solve(&order(1), &request(Mode::One)).unwrap();
    assert_eq!(marker.length, 60.);
    assert_eq!(100. * 4800. / (100. * marker.length), 80.);
}

fn order(quantity: u32) -> Order {
    Order {
        width: 100.,
        table_len: Some(1.),
        sizes: vec!["S".into()],
        demand: vec![100],
        pieces: vec![Piece {
            id: "R1".into(),
            size: 0,
            quantity,
            angle: None,
            vertices: vec![[0., 0.], [60., 0.], [60., 80.], [0., 80.]],
        }],
    }
}

fn request(mode: Mode) -> NestRequest {
    NestRequest {
        ratio: vec![1],
        mode,
        seconds: 0.05,
        seed: 2,
        max_len: None,
        start: None,
        symmetric: false,
    }
}

fn solve(o: &Order, r: &NestRequest) -> Result<Marker, NestError> {
    nester().nest(o, r, &AtomicBool::new(false))
}

fn check(o: &Order, m: &Marker, limits: &Limits) -> Result<(), String> {
    assert_eq!(rayon::current_num_threads(), 1);
    if limits.table_len.is_some_and(|l| m.length > l + 1e-6) {
        return Err("too long".into());
    }
    let mut keys = HashSet::new();
    let mut set = 0;
    for (size, n) in m.ratio.iter().enumerate() {
        for _ in 0..*n {
            set += 1;
            for (piece, p) in o.pieces.iter().enumerate().filter(|(_, p)| p.size == size) {
                for copy in 0..p.quantity {
                    keys.insert(Key { piece, copy, set });
                }
            }
        }
    }
    let mut rotations = HashMap::new();
    let mut polys = Vec::<Polygon>::new();
    let mut length = 0f64;
    let mut left = f64::INFINITY;
    for p in &m.placed {
        if !keys.remove(&p.key) {
            return Err("bad key".into());
        }
        let item = &o.pieces[p.key.piece];
        match m.mode {
            Mode::One if p.rot != R0 => return Err("one".into()),
            Mode::Free if item.angle.is_some_and(|r| r != p.rot) => return Err("angle".into()),
            Mode::Set
                if rotations
                    .insert(p.key.set, p.rot)
                    .is_some_and(|r| r != p.rot) =>
            {
                return Err("set".into());
            }
            _ => {}
        }
        if !p.locked {
            for t in [p.tx, p.ty] {
                assert!((t * 1000. - (t * 1000.).round()).abs() < 1e-7);
            }
        }
        let mut v = vec![];
        for &[a, b] in &item.vertices {
            let (x, y) = if p.rot == R0 {
                (p.tx + a, p.ty + b)
            } else {
                (p.tx - a, p.ty - b)
            };
            if x < -1e-6 || !(-1e-6..=o.width + 1e-6).contains(&y) {
                return Err("border".into());
            }
            length = length.max(x);
            left = left.min(x);
            v.push((x, y));
        }
        let poly = Polygon::new(v.into(), vec![]);
        if polys
            .iter()
            .any(|q| q.intersection(&poly).unsigned_area() > 1e-7)
        {
            return Err("overlap".into());
        }
        polys.push(poly);
    }
    if !keys.is_empty()
        || length != m.length
        || (!m.placed.iter().any(|p| p.locked) && left.abs() > 1e-6)
    {
        return Err("incomplete or wrong extent".into());
    }
    Ok(())
}

fn nester() -> SparrowNester {
    SparrowNester {
        check,
        ..Default::default()
    }
}

fn pose(copy: u32, tx: f64) -> Placed {
    Placed {
        key: Key {
            set: 1,
            piece: 0,
            copy,
        },
        tx,
        ty: 0.,
        rot: R0,
        locked: true,
    }
}
fn turned(copy: u32, tx: f64) -> Placed {
    Placed {
        rot: R180,
        ty: 80.,
        tx: tx + 60.,
        ..pose(copy, tx)
    }
}

fn squares(gap: f64) -> (Order, Marker) {
    let mut o = order(2);
    o.width = 10.;
    o.pieces[0].vertices = vec![[0., 0.], [10., 0.], [10., 10.], [0., 10.]];
    let mut m = fallback::shelves(&o, Mode::One, &[1]);
    m.placed[1].tx = 10. + gap;
    measure_length(&o, &mut m);
    (o, m)
}

fn shorten(o: &Order, m: &Marker) -> Option<Marker> {
    let limits = Limits {
        table_len: Some(m.length),
        ..Default::default()
    };
    check_marker(o, m, &limits).unwrap();
    let result = nester().compact(
        o,
        m,
        &limits,
        Instant::now() + Duration::from_secs(2),
        &AtomicBool::new(false),
    );
    if let Some(short) = &result {
        assert!(short.length < m.length);
        assert_eq!(short.mode, m.mode);
        assert_eq!(short.ratio, m.ratio);
        check_marker(o, short, &limits).unwrap();
        export::check_layout(o, short, &limits).unwrap();
    }
    result
}

#[test]
fn compact_squares_and_contact() {
    let (o, m) = squares(3.);
    let short = shorten(&o, &m).unwrap();
    assert!((short.length - 20.002).abs() < 0.00001);
    let (o, m) = squares(0.);
    assert!(shorten(&o, &m).is_none());
}

#[test]
fn compact_keeps_exact_lock_and_entered_angle() {
    let (mut o, mut m) = squares(3.);
    m.mode = Mode::Free;
    o.pieces[0].angle = Some(R180);
    for p in &mut m.placed {
        p.tx += 10.;
        p.ty = 10.;
        p.rot = R180;
    }
    m.placed[0].locked = true;
    m.placed[0].tx += 0.00031;
    let short = shorten(&o, &m).unwrap();
    assert_eq!(short.placed[0], m.placed[0]);
    assert_eq!(short.placed[0].tx.to_bits(), m.placed[0].tx.to_bits());
    assert_eq!(short.placed[1].rot, R180);
    assert_eq!(short.length, 20.002);
}

#[test]
fn compact_square_in_notch() {
    let (mut o, mut m) = squares(1.);
    o.width = 15.;
    o.pieces[0].quantity = 1;
    o.pieces.push(Piece {
        id: "L".into(),
        vertices: vec![
            [0., 0.],
            [0., 15.],
            [5., 15.],
            [5., 5.],
            [15., 5.],
            [15., 0.],
        ],
        ..o.pieces[0].clone()
    });
    m.placed[0].key.piece = 1;
    m.placed[1].key.copy = 0;
    m.placed[1].tx = 6.;
    m.placed[1].ty = 5.;
    measure_length(&o, &mut m);
    let short = shorten(&o, &m).unwrap();
    assert!((short.length - 15.002).abs() <= 0.002);
}

#[test]
fn compact_recovers_previous_round_when_rounding_crosses_border() {
    let (mut o, _) = squares(0.);
    o.pieces[0].quantity = 1;
    for v in &mut o.pieces[0].vertices {
        v[0] -= 0.0004;
    }
    let mut m = fallback::shelves(&o, Mode::Set, &[1]);
    // The optimum tx=0.0004 rounds to zero, outside the fabric.
    // From 3 mm the first 2 mm step survives. From 1 mm none does.
    for (tx, expected) in [(3., Some(1.)), (1., None)] {
        m.placed[0].tx = tx;
        measure_length(&o, &mut m);
        assert_eq!(shorten(&o, &m).map(|s| s.placed[0].tx), expected);
    }
}

#[test]
fn compact_skips_expired_and_zero_budgets() {
    let (o, m) = squares(3.);
    let start = Instant::now();
    let zero = hpfn::compact::NestBudget::new(start, 0.).unwrap();
    assert_eq!(zero.nest_seconds, 0.);
    assert_eq!(zero.deadline(), start);
    assert!(
        nester()
            .compact(
                &o,
                &m,
                &Limits::default(),
                zero.deadline(),
                &AtomicBool::new(false)
            )
            .is_none()
    );
    let late = hpfn::compact::NestBudget::new(start - Duration::from_secs(10), 10.).unwrap();
    assert_eq!(late.nest_seconds, 9.);
    assert_eq!(late.deadline(), start);
}

#[test]
fn compact_stop_during_work() {
    let (mut o, _) = squares(0.);
    o.pieces[0].quantity = 500;
    let m = fallback::shelves(&o, Mode::One, &[1]);
    let run = |stop: &AtomicBool| {
        let end = Instant::now() + Duration::from_secs(5);
        nester().compact(&o, &m, &Limits::default(), end, stop)
    };
    // Time one full run, so the stops below fall inside a later one.
    let start = Instant::now();
    assert!(run(&AtomicBool::new(false)).is_some());
    let full = start.elapsed();
    // Run times vary, so a late stop may come after the end. Every stop must
    // return in time, and most of them must hit a run at work.
    let mut hits = 0;
    for share in [0.1, 0.2, 0.3, 0.4, 0.5, 0.6] {
        let stop = AtomicBool::new(false);
        let begun = AtomicBool::new(false);
        std::thread::scope(|scope| {
            let job = scope.spawn(|| {
                begun.store(true, Ordering::Release);
                run(&stop)
            });
            while !begun.load(Ordering::Acquire) {
                std::thread::yield_now();
            }
            std::thread::sleep(full.mul_f64(share));
            let busy = !job.is_finished();
            let now = Instant::now();
            stop.store(true, Ordering::Release);
            let result = job.join().unwrap();
            assert!(now.elapsed() < Duration::from_millis(200));
            hits += usize::from(busy && result.is_none());
        });
    }
    assert!(hits >= 3, "{hits} of 6 stops, full run {full:?}");
}

#[test]
fn compact_228() {
    let (mut o, _) = parse_order(include_str!("fixtures/228.json")).unwrap();
    let limits = Limits::default();
    let n = SparrowNester::default();
    for sets in [2, 4] {
        if sets == 4 && cfg!(debug_assertions) {
            continue;
        }
        let mut ratio = vec![0; o.sizes.len()];
        ratio[o.sizes.iter().position(|s| s == "M").unwrap()] = sets;
        let req = NestRequest {
            ratio,
            seconds: 3.,
            ..request(Mode::Free)
        };
        let stop = AtomicBool::new(false);
        let m = n.nest(&o, &req, &stop).unwrap();
        assert_eq!(m.placed.len(), 22 * sets as usize);
        let now = Instant::now();
        let short = n.compact(&o, &m, &limits, now + Duration::from_secs(40), &stop);
        let elapsed = now.elapsed();
        eprintln!(
            "228 M:{sets} pieces={} compact={elapsed:?} {:.3} -> {:.3} mm",
            m.placed.len(),
            m.length,
            short.as_ref().map_or(m.length, |best| best.length)
        );
        let best = short.expect("228 compaction returned no marker");
        assert!(best.length < m.length);
        let plan = Plan {
            lines: vec![Line {
                marker: best,
                spreads: vec![1],
            }],
        };
        let demand = std::mem::replace(&mut o.demand, req.ratio);
        check_export(&o, Mode::Free, &limits, &export(&o, &plan)).unwrap();
        o.demand = demand;
    }
}

#[test]
fn lock_refusals() {
    let a = pose(0, 0.);
    let b = pose(1, 60.);
    for (cause, mode, angle, start) in [
        ("missing", Mode::Free, None, vec![a]),
        ("duplicate", Mode::One, None, vec![a, a]),
        ("unknown", Mode::Set, None, vec![a, pose(2, 60.)]),
        ("overlap", Mode::Free, None, vec![a, pose(1, 59.)]),
        ("coincident", Mode::Free, None, vec![a, pose(1, 0.)]),
        ("left", Mode::Free, None, vec![pose(0, -1.), b]),
        ("above", Mode::Free, None, vec![Placed { ty: 21., ..a }, b]),
        (
            "nonfinite",
            Mode::Free,
            None,
            vec![Placed { ty: f64::NAN, ..a }, b],
        ),
        ("one", Mode::One, Some(R180), vec![turned(0, 0.), b]),
        ("set", Mode::Set, None, vec![a, turned(1, 60.)]),
        ("angle", Mode::Free, Some(R0), vec![a, turned(1, 60.)]),
    ] {
        let mut o = order(2);
        o.pieces[0].angle = angle;
        let result = solve(
            &o,
            &NestRequest {
                start: Some(start),
                ..request(mode)
            },
        );
        assert!(
            matches!(&result, Err(NestError::Locked(s)) if !s.is_empty()),
            "{cause} {result:?}"
        );
    }
}

#[test]
fn legal_touch_and_limits() {
    let mut o = order(2);
    o.pieces[0].angle = Some(R180);
    let start = vec![pose(0, 5.), pose(1, 65.)];
    for mode in [Mode::One, Mode::Set] {
        let mut r = NestRequest {
            start: Some(start.clone()),
            ..request(mode)
        };
        let m = solve(&o, &r).unwrap();
        assert_eq!(m.length, 125.);
        assert_eq!(m.placed, start);
        r.max_len = Some(124.);
        assert_eq!(
            solve(&o, &r).unwrap_err(),
            NestError::TooLong { best: Some(125.) }
        );
    }
}

#[test]
fn rotations_and_copies() {
    let mut o = order(2);
    o.pieces[0].angle = Some(R180);
    for (mode, seed, expected) in [
        (Mode::Set, 2, [R0, R180, R0]),
        (Mode::Set, 3, [R180, R0, R180]),
        (Mode::Free, 2, [R180; 3]),
        (Mode::One, 3, [R0; 3]),
    ] {
        let m = solve(
            &o,
            &NestRequest {
                ratio: vec![3],
                seed,
                ..request(mode)
            },
        )
        .unwrap();
        assert_eq!(m.placed.len(), 6);
        for p in m.placed {
            assert_eq!(p.rot, expected[p.key.set as usize - 1]);
        }
    }
}

#[test]
fn lock_decides_its_set_and_other_sets_keep_the_start() {
    let mut start = vec![];
    for set in 1..=3 {
        for copy in 0..2 {
            let mut p = pose(copy, f64::from((set - 1) * 2 + copy) * 70.);
            p.locked = false;
            p.key.set = set;
            start.push(p);
        }
    }
    start[1] = turned(1, 70.123456);
    let lock = start[1];
    let m = solve(
        &order(2),
        &NestRequest {
            start: Some(start),
            ratio: vec![3],
            seconds: 1.,
            ..request(Mode::Set)
        },
    )
    .unwrap();
    assert_locked(&m, lock);
    for p in m.placed {
        assert_eq!(p.rot, if p.key.set == 1 { R180 } else { R0 });
    }
}

#[test]
fn lock_preserves_both_start_directions_across_seeds() {
    for locked in [1, 2] {
        for seed in [1, 2] {
            let mut start = vec![pose(0, 0.), turned(0, 60.)];
            start[1].key.set = 2;
            for p in &mut start {
                p.locked = p.key.set == locked;
            }
            let lock = start[locked as usize - 1];
            let r = NestRequest {
                start: Some(start),
                ratio: vec![2],
                seed,
                seconds: 0.,
                ..request(Mode::Set)
            };
            let m = solve(&order(1), &r)
                .unwrap_or_else(|e| panic!("locked={locked} seed={seed} {e:?}"));
            assert_locked(&m, lock);
            assert!(m.length <= 120., "locked={locked} seed={seed} {m:?}");
            for p in m.placed {
                assert_eq!(
                    p.rot,
                    if p.key.set == 1 { R0 } else { R180 },
                    "locked={locked} seed={seed}"
                );
            }
        }
    }
}

#[test]
fn locked_warm_start_keeps_the_exact_bound_across_seeds() {
    let mut o = order(1);
    o.width = 60.;
    o.pieces[0].vertices = vec![[0., 0.], [60., 0.], [60., 60.], [0., 60.]];
    let lock = pose(0, 0.);
    let mut other = pose(0, 120.0006);
    other.key.set = 2;
    other.rot = R180;
    other.ty = 60.;
    other.locked = false;
    for seed in [1, 2] {
        let r = NestRequest {
            start: Some(vec![lock, other]),
            ratio: vec![2],
            seconds: 0.,
            seed,
            ..request(Mode::Set)
        };
        let m = SparrowNester::default()
            .nest(&o, &r, &AtomicBool::new(false))
            .unwrap();
        assert_locked(&m, lock);
        assert!(
            m.length <= 120.0006 + 1e-9,
            "seed={seed} length={}",
            m.length
        );
    }
}

#[test]
fn locked_zero_overrides_turned_copies() {
    let lock = pose(1, 60.);
    let r = NestRequest {
        start: Some(vec![
            Placed {
                locked: false,
                ..turned(0, 0.)
            },
            lock,
        ]),
        seed: 1,
        seconds: 0.,
        ..request(Mode::Set)
    };
    let m = solve(&order(2), &r).unwrap();
    assert_locked(&m, lock);
    assert!(m.placed.iter().all(|p| p.rot == R0));
}

fn assert_locked(m: &Marker, lock: Placed) {
    let p = m.placed.iter().find(|p| p.key == lock.key).unwrap();
    assert!(p.locked);
    assert_eq!(
        (p.rot, p.tx.to_bits(), p.ty.to_bits()),
        (lock.rot, lock.tx.to_bits(), lock.ty.to_bits())
    );
}

#[test]
fn renest_equal_copies_repairs_overlap_and_shortens() {
    let lock = Placed {
        ty: -0.,
        ..pose(1, 0.123456)
    };
    let start = vec![
        Placed {
            locked: false,
            ..pose(2, 300.)
        },
        lock,
        Placed {
            locked: false,
            ..pose(0, 0.)
        },
    ];
    let m = solve(
        &order(3),
        &NestRequest {
            start: Some(start),
            seconds: 1.5,
            ..request(Mode::One)
        },
    )
    .unwrap();
    assert_locked(&m, lock);
    assert!(m.length < 360., "{}", m.length);
}

#[test]
fn reject_invalid_start_and_checker_veto() {
    let start = vec![
        Placed {
            locked: false,
            ..pose(0, 0.)
        },
        Placed {
            locked: false,
            ..pose(1, 0.)
        },
    ];
    let r = NestRequest {
        start: Some(start),
        ..request(Mode::One)
    };
    if let Ok(m) = SparrowNester::default().nest(&order(2), &r, &AtomicBool::new(false)) {
        check_marker(&order(2), &m, &Limits::default()).unwrap();
        assert!(m.length >= 120.);
    }
    for start in [None, Some(vec![pose(0, 0.)])] {
        let denied = SparrowNester {
            check: |_, _, _| Err("veto".into()),
            ..Default::default()
        };
        let result = denied.nest(
            &order(1),
            &NestRequest {
                start,
                ..request(Mode::One)
            },
            &AtomicBool::new(false),
        );
        assert!(matches!(result, Err(NestError::Internal(_))));
    }
}

#[test]
fn piece_vs_marker_limits() {
    let mut o = order(1);
    let mut r = request(Mode::One);
    r.max_len = Some(59.);
    assert_eq!(
        solve(&o, &r).unwrap_err(),
        NestError::PieceTooBig { piece: 0 }
    );
    r.max_len = Some(110.);
    r.ratio = vec![2];
    assert!(matches!(solve(&o, &r), Err(NestError::TooLong { best: Some(x) }) if x >= 120.));
    o.width = 79.;
    assert_eq!(
        solve(&o, &r).unwrap_err(),
        NestError::PieceTooBig { piece: 0 }
    );
}

fn cancel(o: Order, mut r: NestRequest) -> Result<Marker, NestError> {
    let stop = AtomicBool::new(false);
    r.seconds = 3.;
    let (tx, rx) = std::sync::mpsc::sync_channel(0);
    let polls = std::sync::atomic::AtomicUsize::new(0);
    std::thread::scope(|s| {
        let handle = s.spawn(|| {
            nester().nest_with_poll(&o, &r, &stop, &|| {
                if polls.fetch_add(1, Ordering::Relaxed) == 4 {
                    tx.send(()).unwrap();
                }
            })
        });
        rx.recv_timeout(Duration::from_secs(4))
            .expect("Sparrow must be polling inside the solver");
        assert!(!handle.is_finished());
        let at = Instant::now();
        stop.store(true, Ordering::Release);
        let m = handle.join().unwrap();
        eprintln!("stop after solver polls, returned in {:?}", at.elapsed());
        assert!(at.elapsed() < Duration::from_secs(1));
        m
    })
}
#[test]
fn cancellation() {
    let r = request(Mode::One);
    assert_eq!(
        nester()
            .nest(&order(1), &r, &AtomicBool::new(true))
            .unwrap_err(),
        NestError::Cancelled
    );
    assert_eq!(
        cancel(order(500), r.clone()).unwrap_err(),
        NestError::Cancelled
    );
    let o = order(5);
    let start = fallback::shelves(&o, r.mode, &r.ratio).placed;
    let m = cancel(
        o,
        NestRequest {
            start: Some(start),
            ..r
        },
    )
    .unwrap();
    assert_eq!(m.placed.len(), 5);
}

#[test]
fn stop_during_pinned_separation_keeps_checked_start() {
    let start = (0..8)
        .map(|i| Placed {
            locked: i == 0,
            ..pose(i, 60. * f64::from(i))
        })
        .collect::<Vec<_>>();
    let m = cancel(
        order(8),
        NestRequest {
            start: Some(start.clone()),
            ..request(Mode::One)
        },
    )
    .unwrap();
    assert_eq!(m.placed, start);
}

#[test]
fn mixed_228() {
    let (o, _) = parse_order(include_str!("fixtures/228.json")).unwrap();
    for mode in [Mode::Free, Mode::Set, Mode::One] {
        let now = Instant::now();
        let m = solve(
            &o,
            &NestRequest {
                ratio: vec![1, 1, 0, 0],
                seconds: 0.1,
                ..request(mode)
            },
        )
        .unwrap();
        eprintln!("228 {mode:?} in {:?}", now.elapsed());
        check_marker(&o, &m, &Limits::default()).unwrap();
        assert_eq!(m.placed.len(), 44);
        assert_eq!(m.mode, mode);
        if mode == Mode::Set {
            for p in m.placed {
                assert_eq!(p.rot, if p.key.set == 1 { R0 } else { R180 });
            }
        }
    }
}

#[test]
fn cli_efficiency_and_official_output() {
    let input = std::env::temp_dir().join(format!("nest-{}-in.json", std::process::id()));
    let out = input.with_extension("out.json");
    let data = json!({"W":100,"order":{"S":2},"pieces":[{"id":"R1","size":"S","quantity":1,"vertices":order(1).pieces[0].vertices}]});
    std::fs::write(&input, data.to_string()).unwrap();
    let run = std::process::Command::new(env!("CARGO_BIN_EXE_hpfn-final"))
        .arg("nest")
        .arg(&input)
        .args([
            "--ratio",
            "S:1",
            "--mode",
            "set",
            "--seconds",
            "0.05",
            "--seed",
            "1",
            "--max-len",
            "60",
            "--gap",
            "0.005",
            "--out",
        ])
        .arg(&out)
        .output()
        .unwrap();
    std::fs::remove_file(&input).unwrap();
    assert!(
        run.status.success(),
        "{}",
        String::from_utf8_lossy(&run.stderr)
    );
    let info: Value = serde_json::from_slice(&run.stdout).unwrap();
    assert_eq!(
        info,
        json!({"file":input.file_name().unwrap().to_str(),"ratio":"S:1","mode":"set","symmetric":false,"seed":1,"seconds":0.05,"length":60.,"efficiency":80.,"pieces":1})
    );
    let export: Value = serde_json::from_slice(&std::fs::read(&out).unwrap()).unwrap();
    std::fs::remove_file(out).unwrap();
    assert_eq!(export["markers"], json!([{"marker_id":1,"spreads":[1]}]));
    let p = &export["placements"][0];
    assert_eq!(p["size"], "S");
    assert_eq!(p["set_id"], 1);
    assert_eq!(p["marker_id"], 1);
    assert_eq!(p["piece_id"], "R1");
    let v: Vec<[f64; 2]> = serde_json::from_value(p["vertices"].clone()).unwrap();
    assert_eq!([v[0][0], v[1][0]], [60., 0.]);
    assert!((v[0][1] - v[2][1] - 80.).abs() < 1e-6);
}

#[test]
fn exact_non_rectangular_locks_can_share_a_diagonal() {
    let mut o = order(2);
    o.pieces[0].vertices = vec![[0., 0.], [60., 0.], [0., 80.]];
    let start = vec![pose(0, 0.), turned(1, 0.)];
    let r = NestRequest {
        start: Some(start.clone()),
        ..request(Mode::Free)
    };
    assert_eq!(solve(&o, &r).unwrap().placed, start);
    let mut shifted = start;
    shifted[0].tx = 1.;
    assert!(matches!(
        solve(
            &o,
            &NestRequest {
                start: Some(shifted),
                ..r
            }
        ),
        Err(NestError::Locked(_))
    ));
}

#[test]
fn rounding_cannot_push_a_movable_piece_through_the_border() {
    let mut o = order(2);
    o.pieces[0].vertices[2][1] = 80.0004;
    const START_Y: f64 = 19.9996;
    let p = Placed {
        ty: START_Y,
        locked: false,
        ..pose(1, 65.)
    };
    let r = NestRequest {
        start: Some(vec![pose(0, 0.), p]),
        seconds: 0.,
        ..request(Mode::One)
    };
    let stop = AtomicBool::new(false);
    let exact = SparrowNester::default().nest(&o, &r, &stop).unwrap();
    assert_eq!(exact.placed, *r.start.as_ref().unwrap());

    // The exact pose fits. Veto it to exercise rounding to y = 20,
    // where the top vertex would exceed the 100 mm border by 0.0004 mm.
    let rounded_only = SparrowNester {
        check: |o, m, limits| {
            if m.placed[1].ty == START_Y {
                return Err("veto exact start".into());
            }
            check(o, m, limits)
        },
        ..Default::default()
    };
    let result = rounded_only.nest(&o, &r, &stop);
    assert!(matches!(result, Err(NestError::Internal(_))));
    assert_eq!(
        result.unwrap_err(),
        NestError::Internal("rounded layout outside fabric or off origin".into())
    );
}

#[test]
fn exact_warm_start_survives_rounding_up_and_export() {
    check_exact_warm_start(10.0006, 20.0012);
}

#[test]
fn exact_warm_start_survives_rounding_into_overlap() {
    check_exact_warm_start(10.0004, 20.0008);
}

#[test]
fn warm_triangles_need_the_rounded_bound_to_survive_export() {
    let mut o = order(2);
    o.demand = vec![1];
    o.pieces[0].vertices = vec![[0., 0.], [3., 0.], [0., 2.]];
    let start = vec![
        Placed {
            ty: 0.0000016,
            locked: false,
            ..pose(0, 0.0000006)
        },
        Placed {
            ty: 2.0000004,
            rot: R180,
            locked: false,
            ..pose(1, 3.0000024)
        },
    ];
    let r = NestRequest {
        start: Some(start.clone()),
        seconds: 0.,
        ..request(Mode::Free)
    };
    let plan = |marker| Plan {
        lines: vec![Line {
            marker,
            spreads: vec![1],
        }],
    };
    let original = Marker {
        ratio: r.ratio.clone(),
        mode: r.mode,
        length: 3.0000024,
        placed: start,
    };
    let limits = Limits::default();
    check_marker(&o, &original, &limits).unwrap();
    assert!(check_export(&o, r.mode, &limits, &export(&o, &plan(original))).is_err());
    for cancel_on_first_poll in [true, false] {
        let stop = AtomicBool::new(false);
        let m = SparrowNester::default()
            .nest_with_poll(&o, &r, &stop, &|| {
                stop.store(cancel_on_first_poll, Ordering::Release);
            })
            .unwrap();
        check_marker(&o, &m, &limits).unwrap();
        check_export(&o, r.mode, &limits, &export(&o, &plan(m))).unwrap();
    }
}

#[test]
fn locked_warm_triangles_require_an_exportable_bound() {
    let mut o = order(2);
    o.pieces[0].vertices = vec![[0., 0.], [3., 0.], [0., 2.]];
    let lock = Placed {
        ty: 2.0000004,
        rot: R180,
        ..pose(1, 3.0000024)
    };
    let mut first = Placed {
        ty: 0.0000016,
        ..pose(0, 0.0000006)
    };
    let nest = |p| {
        let r = NestRequest {
            start: Some(vec![p, lock]),
            seconds: 0.,
            ..request(Mode::Free)
        };
        SparrowNester::default().nest(&o, &r, &AtomicBool::new(false))
    };
    // The exact triangles pass geometry but overlap after six-decimal export.
    assert!(nest(first).is_err());
    first.locked = false;
    let m = nest(first).unwrap();
    assert_locked(&m, lock);
    assert_eq!(
        m.placed[0],
        Placed {
            tx: 0.,
            ty: 0.,
            ..first
        }
    );
    export::check_layout(&o, &m, &Limits::default()).unwrap();
}

#[test]
fn warm_length_can_use_both_border_margins() {
    let mut o = order(1);
    let length = 10.0000015;
    o.pieces[0].vertices = vec![[0., 0.], [length, 0.], [length, 80.], [0., 80.]];
    let p = Placed {
        locked: false,
        ..pose(0, -0.00000075)
    };
    let limits = Limits {
        table_len: Some(10.),
        ..Default::default()
    };
    let r = NestRequest {
        start: Some(vec![p]),
        seconds: 0.,
        max_len: limits.table_len,
        ..request(Mode::One)
    };
    let marker = Marker {
        ratio: r.ratio.clone(),
        mode: r.mode,
        length: p.tx + length,
        placed: vec![p],
    };
    check_marker(&o, &marker, &limits).unwrap();
    let nest = |o: &Order| SparrowNester::default().nest(o, &r, &AtomicBool::new(false));
    assert_eq!(nest(&o).unwrap().placed, marker.placed);
    o.pieces[0].vertices[2][0] = 10.1;
    assert_eq!(nest(&o).unwrap_err(), NestError::PieceTooBig { piece: 0 });
}

#[test]
fn warm_height_can_use_both_border_margins() {
    let mut o = order(1);
    o.width = 10.;
    let height = 10.0000015;
    o.pieces[0].vertices = vec![[0., 0.], [60., 0.], [60., height], [0., height]];
    let start = vec![Placed {
        ty: -0.00000075,
        locked: false,
        ..pose(0, 0.)
    }];
    let r = NestRequest {
        start: Some(start.clone()),
        seconds: 0.,
        ..request(Mode::One)
    };
    let marker = Marker {
        ratio: r.ratio.clone(),
        mode: r.mode,
        length: 60.,
        placed: start,
    };
    check_marker(&o, &marker, &Limits::default()).unwrap();
    let nest = |o: &Order| SparrowNester::default().nest(o, &r, &AtomicBool::new(false));
    assert_eq!(nest(&o).unwrap().placed, marker.placed);
    o.pieces[0].vertices[2][1] = 10.1;
    assert_eq!(nest(&o).unwrap_err(), NestError::PieceTooBig { piece: 0 });
}

#[test]
fn symmetric_warm_matches_exchanged_copies_and_snaps_before_search() {
    let o = order(2);
    for mode in [Mode::Set, Mode::Free] {
        // Odd set faces R0 despite the odd seed. Copies match in reverse order.
        let mut start = vec![pose(0, 0.), pose(1, 70.), turned(0, 170.), turned(1, 240.)];
        for (i, p) in start.iter_mut().enumerate() {
            p.locked = false;
            if i >= 2 {
                p.key.set = 2;
                p.ty = 100.;
            }
        }
        start[2].tx += 0.009;
        let r = NestRequest {
            ratio: vec![2],
            seed: 1,
            symmetric: true,
            start: Some(start),
            seconds: 0.2,
            ..request(mode)
        };
        assert!(r.use_symmetry(&o));
        let m = solve(&o, &r).unwrap();
        assert!(m.length < 300., "loose symmetric start did not move");
        check_marker(&o, &m, &Limits::default()).unwrap();
        for a in m.placed.iter().filter(|p| p.key.set == 1) {
            if mode == Mode::Set {
                assert_eq!(a.rot, R0);
            }
            assert!(m.placed.iter().any(|b| b.key.set == 2
                && b.rot != a.rot
                && (a.tx + b.tx - m.length).abs() < 0.002
                && (a.ty + b.ty - o.width).abs() < 0.002));
        }
        for cause in [
            "locked", "x", "y", "rotation", "angle", "mode", "odd", "reused",
        ] {
            let mut r = r.clone();
            let mut o = o.clone();
            let p = r.start.as_mut().unwrap();
            match cause {
                "locked" => p[0].locked = true,
                "x" => p[2].tx += 0.002,
                "y" => p[2].ty -= 0.011,
                "rotation" => p[2].rot = R0,
                "angle" => o.pieces[0].angle = Some(R0),
                "mode" => r.mode = Mode::One,
                "odd" => r.ratio[0] = 3,
                "reused" => p[1].tx = 0.,
                _ => unreachable!(),
            }
            assert!(!r.use_symmetry(&o), "{cause}");
        }
    }
}

fn check_exact_warm_start(side: f64, length: f64) {
    let mut o = order(2);
    o.width = side;
    o.demand = vec![1];
    o.pieces[0].vertices = vec![[0., 0.], [side, 0.], [side, side], [0., side]];
    let mut start = vec![pose(0, 0.), pose(1, side)];
    for p in &mut start {
        p.locked = false;
    }
    let r = NestRequest {
        start: Some(start.clone()),
        ..request(Mode::One)
    };
    let marker = SparrowNester::default()
        .nest(&o, &r, &AtomicBool::new(false))
        .unwrap();
    assert_eq!(marker.length, length);
    assert_eq!(marker.placed, start);
    let plan = Plan {
        lines: vec![Line {
            marker,
            spreads: vec![1],
        }],
    };
    let checked = check_export(&o, r.mode, &Limits::default(), &export(&o, &plan)).unwrap();
    assert_eq!(checked.produced, o.demand);
    assert_eq!(checked.plan.lines[0].marker.length, length);
}

#[test]
fn checked_shorter_start_beats_a_gapped_search() {
    let start = vec![
        Placed {
            locked: false,
            ..pose(0, 0.)
        },
        Placed {
            locked: false,
            ..pose(1, 60.)
        },
    ];
    let r = NestRequest {
        start: Some(start.clone()),
        max_len: Some(120.),
        ..request(Mode::One)
    };
    let m = solve(&order(2), &r).unwrap();
    assert_eq!(m.placed, start);
    assert_eq!(m.length, 120.);
}

#[test]
fn default_checker_rejects_missing_keys_and_incorrect_lengths() {
    let o = order(2);
    let mut m = Marker {
        mode: Mode::One,
        ratio: vec![1],
        length: 60.,
        placed: vec![pose(0, 0.)],
    };
    let validate = SparrowNester::default().check;
    assert!(validate(&o, &m, &Limits::default()).is_err());
    m.placed.push(pose(1, 60.));
    assert!(validate(&o, &m, &Limits::default()).is_err());
    m.length = 120.;
    validate(&o, &m, &Limits::default()).unwrap();
}

#[test]
fn rejected_first_rounded_repair_does_not_close_the_interval() {
    use std::sync::atomic::AtomicUsize;
    static CALLS: AtomicUsize = AtomicUsize::new(0);
    let lock = pose(0, 100.);
    // The rightmost lock fixes the lower bound at 160. The movable start
    // faces the wrong way, so only the separator can supply a candidate.
    let r = NestRequest {
        start: Some(vec![
            lock,
            Placed {
                locked: false,
                ty: 90.,
                ..turned(1, 5.1234)
            },
        ]),
        seconds: 0.5,
        ..request(Mode::One)
    };
    let nester = SparrowNester {
        check: |o, m, l| {
            check(o, m, l)?;
            if CALLS.fetch_add(1, Ordering::Relaxed) == 0 {
                return Err("reject first rounded candidate".into());
            }
            Ok(())
        },
        ..Default::default()
    };
    let m = nester.nest(&order(2), &r, &AtomicBool::new(false)).unwrap();
    assert!(CALLS.load(Ordering::Relaxed) >= 2);
    assert_locked(&m, lock);
    assert_eq!(m.length, 160.);
}

#[test]
fn impossible_start_length_can_grow_around_a_lock() {
    let lock = pose(0, 0.);
    let start = vec![
        lock,
        Placed {
            locked: false,
            ..pose(1, 0.)
        },
    ];
    let r = NestRequest {
        start: Some(start),
        seconds: 1.5,
        max_len: Some(130.),
        ..request(Mode::One)
    };
    let m = solve(&order(2), &r).unwrap();
    assert_locked(&m, lock);
    assert!((120. ..=130.).contains(&m.length));
}

#[test]
fn warm_start_keeps_touching_sets_against_seed_and_entered_angles() {
    for (mode, angle, rot) in [
        (Mode::Set, Some(R0), R180),
        (Mode::One, Some(R180), R0),
        (Mode::Free, Some(R180), R180),
    ] {
        let mut o = order(2);
        o.pieces[0].angle = angle;
        let mut start = vec![];
        for i in 0..4 {
            let x = 60. * f64::from(i);
            let mut p = if rot == R180 {
                turned(i % 2, x)
            } else {
                pose(i % 2, x)
            };
            p.key.set = i / 2 + 1;
            p.locked = false;
            start.push(p);
        }
        let m = solve(
            &o,
            &NestRequest {
                start: Some(start.clone()),
                ratio: vec![2],
                max_len: Some(240.),
                symmetric: true,
                ..request(mode)
            },
        )
        .unwrap();
        assert_eq!(m.length, 240.);
        assert_eq!(m.placed, start);
    }
}

#[test]
fn zero_budget_imports_the_loose_start_instead_of_reconstructing_it() {
    let mut start = vec![pose(0, 0.), pose(1, 160.)];
    for p in &mut start {
        p.locked = false;
    }
    let m = solve(
        &order(2),
        &NestRequest {
            seconds: 0.,
            start: Some(start.clone()),
            ..request(Mode::One)
        },
    )
    .unwrap();
    assert_eq!(m.placed, start);
    assert_eq!(m.length, 220.);
}

#[test]
fn symmetric_copies_pair_by_key_across_sizes_and_moves() {
    let mut o = order(2);
    o.sizes.push("M".into());
    o.demand.push(2);
    o.pieces.push(Piece {
        size: 1,
        quantity: 1,
        vertices: vec![[3., 2.], [24., 2.], [3., 36.]],
        ..o.pieces[0].clone()
    });
    for mode in [Mode::Free, Mode::Set] {
        let m = solve(
            &o,
            &NestRequest {
                ratio: vec![4, 2],
                symmetric: true,
                seed: 3,
                seconds: 0.2,
                ..request(mode)
            },
        )
        .unwrap();
        check_marker(&o, &m, &Limits::default()).unwrap();
        for a in m.placed.iter().filter(|p| p.key.set % 2 == 1) {
            let mate = Key {
                set: a.key.set + 1,
                ..a.key
            };
            let b = m.placed.iter().find(|p| p.key == mate).unwrap();
            assert_ne!(a.rot, b.rot);
            assert!((a.tx + b.tx - m.length).abs() <= 0.002);
            assert!((a.ty + b.ty - o.width).abs() <= 0.002);
        }
    }
}

#[test]
fn serde_default_and_ineligible_symmetric_requests() {
    let mut r: NestRequest =
        serde_json::from_value(json!({"ratio":[2],"mode":"set","seconds":0.,"seed":2})).unwrap();
    assert!(!r.symmetric);
    for (mode, n, angle) in [
        (Mode::One, 2, None),
        (Mode::Free, 3, None),
        (Mode::Set, 2, Some(R180)),
        (Mode::Free, 2, Some(R0)),
    ] {
        let mut o = order(1);
        o.pieces[0].angle = angle;
        r.mode = mode;
        r.ratio = vec![n];
        r.symmetric = false;
        let normal = solve(&o, &r).unwrap();
        r.symmetric = true;
        assert!(!r.use_symmetry(&o));
        assert_eq!(solve(&o, &r).unwrap().placed, normal.placed);
    }
}
