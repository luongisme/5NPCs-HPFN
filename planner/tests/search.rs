use hpfn_planner::*;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

fn pair() -> Order {
    parse_order(include_str!("fixtures/quantity.json"))
        .unwrap()
        .0
}

#[test]
fn mixes_longer_than_the_table_are_never_nested() {
    let mut o = pair();
    // Two 10 mm squares per set fill 20 mm of a 10 mm roll.
    o.width = 10.;
    o.demand = vec![6];
    for (table_len, longest) in [(Some(45.), 2), (Some(60.), 3), (None, 6)] {
        let seen = Mutex::new(std::collections::BTreeSet::new());
        let n = fake(|o, r, _| {
            seen.lock().unwrap().insert(r.ratio[0]);
            Ok(fallback::shelves(o, r.mode, &r.ratio))
        });
        let limits = Limits {
            table_len,
            ..Default::default()
        };
        let opts = SearchOptions {
            threads: 1,
            max_seconds: 1.,
            idle_seconds: 0.2,
            close_at_floor: false,
            ..quick()
        };
        let stop = AtomicBool::new(false);
        let plan = Search::run(&o, Mode::Set, &limits, opts, &n, &stop, |_| {}).unwrap();
        check(&o, &limits, &plan);
        let seen = seen.lock().unwrap();
        assert_eq!(seen.last(), Some(&longest), "table {table_len:?}: {seen:?}");
        assert!((1..=longest).all(|n| seen.contains(&n)), "{seen:?}");
    }
}

/// A marker with both sets on the same spot would halve the fabric.
#[test]
fn stacked_sets_never_enter_the_library() {
    let stacked = AtomicUsize::new(0);
    let mut o = pair();
    // A roll of one square: a second set needs its own length.
    o.width = 10.;
    o.demand = vec![6];
    let n = fake(|o, r, _| {
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        if r.ratio[0] == 2 {
            stacked.fetch_add(1, Ordering::Relaxed);
            let first = m.placed.iter().map(|p| p.key.set).min().unwrap();
            let base: Vec<_> = m
                .placed
                .iter()
                .filter(|p| p.key.set == first)
                .copied()
                .collect();
            for p in m.placed.iter_mut().filter(|p| p.key.set != first) {
                let same = |q: &&Placed| (q.key.piece, q.key.copy) == (p.key.piece, p.key.copy);
                let q = base.iter().find(same).unwrap();
                (p.tx, p.ty, p.rot) = (q.tx, q.ty, q.rot);
            }
            let one = fallback::shelves(o, r.mode, &[1]).length;
            assert!(one < m.length);
            m.length = one;
        }
        Ok(m)
    });
    let opts = SearchOptions {
        idle_seconds: 0.2,
        ..quick()
    };
    let l = Limits::default();
    let stop = AtomicBool::new(false);
    let (p, lib) = Search::resume(
        &o,
        Mode::Set,
        &l,
        opts,
        &n,
        &stop,
        Warm::default(),
        |_, _| {},
    );
    assert!(stacked.load(Ordering::Relaxed) > 0);
    assert!(lib.len() > 2);
    for m in &lib {
        assert!(check_marker(&o, m, &l).is_ok(), "{:?}", m.ratio);
    }
    check(&o, &l, &p.unwrap());
}

#[test]
fn compact_keeps_original_lineage_and_refuses_overlap() {
    struct Finisher {
        stop: AtomicBool,
        overlap: bool,
        starts: Mutex<Vec<Option<Vec<Placed>>>>,
        calls: Mutex<Vec<thread::ThreadId>>,
    }
    impl Nester for Finisher {
        fn nest(&self, o: &Order, r: &NestRequest, _: &AtomicBool) -> Reply {
            self.starts.lock().unwrap().push(r.start.clone());
            self.calls.lock().unwrap().push(thread::current().id());
            if r.start.is_some() {
                self.stop.store(true, Ordering::Release);
            }
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            for p in &mut m.placed {
                p.tx += 2.;
            }
            m.length += 2.;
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
            self.calls.lock().unwrap().push(thread::current().id());
            let mut short = m.clone();
            for p in &mut short.placed {
                p.tx -= 1.;
            }
            short.length -= 1.;
            if self.overlap {
                short.placed[1].ty = 0.;
            }
            (deadline > Instant::now() && deadline <= Instant::now() + Duration::from_secs(2))
                .then_some(short)
        }
    }
    let mut o = pair();
    o.width = 21.;
    o.pieces[0].quantity = 1;
    o.demand = vec![2];
    for overlap in [false, true] {
        let n = Finisher {
            stop: AtomicBool::new(false),
            overlap,
            starts: Mutex::default(),
            calls: Mutex::default(),
        };
        let mut log = String::new();
        let (plan, library) = Search::resume(
            &o,
            Mode::Set,
            &Limits::default(),
            SearchOptions {
                threads: 1,
                cold_share: 0.,
                idle_seconds: 1.,
                ..quick()
            },
            &n,
            &n.stop,
            Warm {
                library: vec![],
                best: None,
            },
            |u, _| {
                if let Update::Log(s) = u {
                    log = s;
                }
            },
        );
        let plan = plan.unwrap();
        let end = if overlap { 12. } else { 11. };
        let saved = library.iter().find(|m| m.ratio == [2]).unwrap();
        assert_eq!(saved.length, end);
        assert_eq!(
            plan.a.plan.lines[0].marker.length,
            if overlap { 12. } else { 11. }
        );
        assert!(
            log.contains(if overlap {
                "compact=0 reason=stop"
            } else {
                "compact=1 reason=stop"
            }),
            "{log}"
        );
        let calls = n.calls.into_inner().unwrap();
        assert_eq!(calls, [calls[0]; 3]);
        let starts = n.starts.into_inner().unwrap();
        assert_eq!(starts.len(), 2);
        assert!(starts[0].is_none());
        assert!(starts[1].as_ref().unwrap().iter().all(|p| p.tx == 2.));
    }
}

#[test]
fn plan_zero_angles_and_table() {
    let mut o = pair();
    o.pieces[0].angle = Some(Rot::R180);
    o.table_len = Some(1.);
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let plan = fallback::plan_zero(&o, mode, &Limits::default()).unwrap();
        let marker = &plan.lines[0].marker;
        assert!(marker.placed.iter().all(|p| p.rot
            == if mode == Mode::Free {
                Rot::R180
            } else {
                Rot::R0
            }));
        check_export(&o, mode, &Limits::default(), &export(&o, &plan)).unwrap();
        assert!(
            fallback::plan_zero(
                &o,
                mode,
                &Limits {
                    table_len: Some(15.),
                    ..Default::default()
                }
            )
            .is_none()
        );
    }
}

use std::{
    collections::HashSet,
    sync::Mutex,
    thread,
    time::{Duration, Instant},
};
type Reply = Result<Marker, NestError>;
struct Fake<F>(F);
impl<F: Fn(&Order, &NestRequest, &AtomicBool) -> Reply + Sync> Nester for Fake<F> {
    fn nest(&self, o: &Order, r: &NestRequest, s: &AtomicBool) -> Reply {
        self.0(o, r, s)
    }
}
fn fake(f: impl Fn(&Order, &NestRequest, &AtomicBool) -> Reply + Sync) -> impl Nester {
    Fake(f)
}
fn quick() -> SearchOptions {
    SearchOptions {
        threads: 2,
        max_seconds: 2.,
        idle_seconds: 0.025,
        round_seconds: 0.02,
        seconds_per_set: 0.015,
        min_job_seconds: 0.03,
        max_job_seconds: 0.12,
        ..Default::default()
    }
}
fn check(o: &Order, l: &Limits, p: &PlanOptions) {
    for x in [Some(&p.a), p.b.as_ref(), p.c.as_ref()]
        .into_iter()
        .flatten()
    {
        let s = check_export(o, Mode::Set, l, &export(o, &x.plan)).unwrap();
        assert_eq!(s.produced, o.demand);
    }
}
#[test]
fn two_workers_publish_only_improvements_and_use_fresh_seeds() {
    let mut o = pair();
    o.width = 30.1;
    o.demand = vec![8];
    let jobs = Mutex::new(vec![]);
    let n = fake(|o, r, _| {
        jobs.lock()
            .unwrap()
            .push((r.ratio[0], r.seconds, r.seed, r.start.is_some()));
        if r.ratio == [2] {
            thread::sleep(Duration::from_millis(4));
        }
        let mut marker = fallback::shelves(o, r.mode, &r.ratio);
        let efficiency = 0.88 + 0.01 * (r.seed % 5) as f64;
        let length = (200. * f64::from(r.ratio[0]) / (efficiency * o.width)).max(marker.length);
        for p in &mut marker.placed {
            p.tx += length - marker.length;
        }
        marker.length = length;
        Ok(marker)
    });
    let mut published = vec![];
    let l = Limits::default();
    let best = Search::run(
        &o,
        Mode::Set,
        &l,
        quick(),
        &n,
        &AtomicBool::new(false),
        |u| {
            if let Update::Plan(p) = u {
                check(&o, &l, p);
                published.push(p.a.fabric);
            }
        },
    )
    .unwrap();
    assert!(published.len() >= 2, "{published:?}");
    assert!(published.windows(2).all(|v| v[0] > v[1]));
    assert_eq!(published.last(), Some(&best.a.fabric));
    drop(n);
    let jobs = jobs.into_inner().unwrap();
    assert!(jobs.len() > 7);
    assert_eq!(
        jobs[..7].iter().map(|j| j.0).collect::<HashSet<_>>().len(),
        7
    );
    assert_eq!(
        jobs.iter().map(|j| j.2).collect::<HashSet<_>>().len(),
        jobs.len()
    );
    for (i, (sets, t, _, warm)) in jobs.into_iter().enumerate() {
        assert_eq!(
            t,
            if i < 7 {
                0.02
            } else {
                ((0.015 * f64::from(sets)).clamp(0.03, 0.12) * if warm { 2. } else { 1. }).min(0.12)
            }
        );
    }
}

#[test]
fn parallel_pricing_counts_running_retries_before_dispatch() {
    let mut o = pair();
    o.width = 20.;
    o.sizes.push("M".into());
    o.demand = vec![1, 1];
    o.pieces.push(Piece {
        size: 1,
        ..o.pieces[0].clone()
    });
    let limits = Limits {
        max_sets: Some(1),
        ..Default::default()
    };
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let jobs = Mutex::new(vec![]);
        let stop = AtomicBool::new(false);
        let n = fake(|o, r, cancelled| {
            jobs.lock().unwrap().push((r.seed, r.ratio.clone()));
            // Hold the first retry in flight until the second has been assigned.
            // Stop only once both retries have started.
            if r.seed == 4 {
                while !jobs.lock().unwrap().iter().any(|(seed, _)| *seed == 3) {
                    thread::yield_now();
                }
                stop.store(true, Ordering::Release);
            }
            if r.seed == 3 {
                while !cancelled.load(Ordering::Acquire) {
                    thread::yield_now();
                }
            }
            Ok(fallback::shelves(o, r.mode, &r.ratio))
        });
        let mut logs = vec![];
        let plan = Search::run(
            &o,
            mode,
            &limits,
            SearchOptions {
                idle_seconds: 1.,
                ..quick()
            },
            &n,
            &stop,
            |u| {
                if let Update::Log(s) = u {
                    logs.push(s)
                }
            },
        )
        .unwrap();
        check_export(&o, mode, &limits, &export(&o, &plan.a.plan)).unwrap();
        let mut jobs = jobs.lock().unwrap();
        jobs.sort();
        assert_eq!(
            *jobs,
            [
                (1, vec![1, 0]),
                (2, vec![0, 1]),
                (3, vec![0, 1]),
                (4, vec![1, 0])
            ]
        );
        assert_eq!(
            logs.last().unwrap(),
            "jobs=4 mixes=2 sets={1: 4} cold=2 warm=2 sym=0 compact=0 reason=stop"
        );
    }
}

#[test]
fn stop_during_round_one() {
    let o = pair();
    let stop = AtomicBool::new(false);
    let start = Instant::now();
    let n = fake(|_, _, s| {
        stop.store(true, Ordering::Release);
        while !s.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        thread::sleep(Duration::from_millis(30));
        Err(NestError::Cancelled)
    });
    let p = Search::run(
        &o,
        Mode::Set,
        &Limits::default(),
        quick(),
        &n,
        &stop,
        |_| {},
    )
    .unwrap();
    assert!(start.elapsed() < Duration::from_secs(2));
    assert!(stop.load(Ordering::Acquire));
    check(&o, &Limits::default(), &p);
}

#[test]
fn deadline_signals_workers() {
    let o = pair();
    let n = fake(|_, _, s| {
        while !s.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        Err(NestError::Cancelled)
    });
    let now = Instant::now();
    Search::run(
        &o,
        Mode::Set,
        &Limits::default(),
        SearchOptions {
            max_seconds: 0.03,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    assert!(now.elapsed() < Duration::from_secs(2));
}

#[test]
fn failures_and_overlap_leave_plan_zero() {
    let mut o = pair();
    o.demand[0] = 4;
    let n = fake(|o, r, _| match r.ratio[0] {
        1 => panic!("broken job"),
        2 => Err(NestError::Internal("failed".into())),
        _ => {
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            m.placed[1].tx = 0.;
            Ok(m)
        }
    });
    let l = Limits {
        table_len: Some(100.),
        ..Default::default()
    };
    let mut logs = vec![];
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |u| {
            if let Update::Log(s) = u {
                logs.push(s)
            }
        },
    )
    .unwrap();
    assert_eq!(p.a.plan.lines[0].marker.ratio, [1]);
    assert!(logs.len() >= 4, "{logs:?}");
    check(&o, &l, &p);
}

#[test]
fn no_layout_and_proven_impossible() {
    let o = pair();
    let n = fake(|_, _, _| Err(NestError::TooLong { best: Some(19.) }));
    for (len, impossible) in [(9., true), (15., false)] {
        let l = Limits {
            table_len: Some(len),
            ..Default::default()
        };
        let err = Search::run(
            &o,
            Mode::Set,
            &l,
            quick(),
            &n,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap_err();
        assert!(!err.to_string().is_ascii());
        if impossible {
            assert!(matches!(err, SearchError::Impossible { piece: 0, .. }));
        } else {
            assert!(matches!(err,SearchError::NotFound{shortest,..} if shortest==[Some(19.)]));
        }
    }
}

#[test]
fn retry_failed_single_and_recover_inside_table() {
    let mut o = pair();
    o.width = 20.;
    o.demand[0] = 3;
    let l = Limits {
        table_len: Some(11.),
        max_sets: Some(2),
        max_plies: Some(2),
    };
    let seeds = Mutex::new(vec![]);
    let n = fake(|o, r, _| {
        assert_eq!(r.max_len, l.table_len);
        if r.ratio != [1] {
            return Err(NestError::TooLong { best: Some(20.) });
        }
        let mut seen = seeds.lock().unwrap();
        seen.push(r.seed);
        if seen.len() == 1 {
            return Err(NestError::Cancelled);
        }
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        m.placed[1].tx = 0.;
        m.placed[1].ty = 10.;
        m.length = 10.;
        Ok(m)
    });
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        quick(),
        &n,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    drop(n);
    let seeds = seeds.into_inner().unwrap();
    assert_ne!(seeds[0], seeds[1]);
    assert_eq!(p.a.fabric, 30.);
    check(&o, &l, &p);
}

#[test]
fn failed_export_is_logged_and_previous_survives() {
    let mut o = pair();
    o.pieces[0].vertices[1][0] = 10.00000039;
    o.pieces[0].vertices[2][0] = 10.00000039;
    let l = Limits::default();
    let old = fallback::plan_zero(&o, Mode::Set, &l).unwrap().lines[0]
        .marker
        .length;
    let n = fake(|o, r, _| {
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        m.placed[0].tx = -0.0000009;
        m.placed[1].tx = 10.000001;
        m.length = 20.00000139;
        check_marker(o, &m, &l).unwrap();
        Ok(m)
    });
    let mut logs = vec![];
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |u| {
            if let Update::Log(s) = u {
                logs.push(s)
            }
        },
    )
    .unwrap();
    assert_eq!(p.a.fabric, old);
    assert!(logs.iter().any(|s| s.contains("vượt biên")), "{logs:?}");
}

#[test]
#[ignore = "requires the local data/final data"]
fn supplied_plan_zero() {
    let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../data/final");
    let mut total = 0;
    let mut pieces = 0;
    for entry in std::fs::read_dir(dir).unwrap() {
        let path = entry.unwrap().path();
        if path.extension().is_none_or(|s| s != "json") {
            continue;
        }
        let o = parse_order(&std::fs::read_to_string(&path).unwrap())
            .unwrap()
            .0;
        let l = Limits::default();
        let n = fake(|_, _, _| panic!("stopped before dispatch"));
        let start = Instant::now();
        let p = Search::run(
            &o,
            Mode::Set,
            &l,
            quick(),
            &n,
            &AtomicBool::new(true),
            |_| {},
        )
        .unwrap();
        println!(
            "{:?}: {:?}, {} mixes",
            path.file_name().unwrap(),
            start.elapsed(),
            mixes::start_mixes(&o, &l).len()
        );
        check(&o, &l, &p);
        total += 1;
        pieces += o.pieces.len();
    }
    assert_eq!((total, pieces), (11, 704));
}

#[test]
fn failed_export_does_not_block_a_later_valid_layout() {
    let mut o = pair();
    o.pieces[0].vertices[1][0] = 10.00000039;
    o.pieces[0].vertices[2][0] = 10.00000039;
    let l = Limits::default();
    let n = fake(|o, r, _| {
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        if r.seed == 1 {
            m.placed[0].tx = -0.0000009;
            m.placed[1].tx = 10.000001;
        } else {
            m.placed[1].tx = 10.002;
        }
        m.length = m.placed[1].tx + 10.00000039;
        Ok(m)
    });
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            threads: 1,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    assert!((p.a.fabric - 20.00200039).abs() < 1e-8, "{}", p.a.fabric);
}

#[test]
fn a_nest_closer_than_a_shelf_keeps_its_lineage() {
    let mut o = pair();
    o.width = 11.;
    // The shelf leaves 0.005 mm between the squares, this nest 0.002 mm.
    let mut saved = fallback::shelves(&o, Mode::Set, &[1]);
    saved.placed[1].tx = 10.002;
    saved.length = 20.002;
    let first = Mutex::new(None);
    let stop = AtomicBool::new(false);
    let n = fake(|_, r, _| {
        first.lock().unwrap().get_or_insert(r.start.clone());
        stop.store(true, Ordering::Release);
        Err(NestError::Cancelled)
    });
    let warm = Warm {
        library: vec![saved.clone()],
        best: None,
    };
    let opts = SearchOptions {
        threads: 1,
        cold_share: 0.,
        ..quick()
    };
    let l = Limits::default();
    let _ = Search::resume(&o, Mode::Set, &l, opts, &n, &stop, warm, |_, _| {});
    assert_eq!(*first.lock().unwrap(), Some(Some(saved.placed)));
}

#[test]
fn compacted_layout_that_only_fails_the_export_is_never_published() {
    struct Finisher(AtomicBool);
    fn place(m: &mut Marker, first: f64, second: f64) {
        (m.placed[0].tx, m.placed[1].tx) = (first, second);
        m.length = second + 10.00000039;
    }
    impl Nester for Finisher {
        fn nest(&self, o: &Order, r: &NestRequest, _: &AtomicBool) -> Reply {
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            place(&mut m, 0., 10.002);
            Ok(m)
        }
        fn compact(
            &self,
            o: &Order,
            m: &Marker,
            l: &Limits,
            _: Instant,
            _: &AtomicBool,
        ) -> Option<Marker> {
            let mut short = m.clone();
            place(&mut short, -0.0000009, 10.000001);
            // Fine in memory. Only the six decimals of the file break it.
            check_marker(o, &short, l).unwrap();
            assert!(export::check_layout(o, &short, l).is_err());
            self.0.store(true, Ordering::Release);
            Some(short)
        }
    }
    let mut o = pair();
    o.pieces[0].vertices[1][0] = 10.00000039;
    o.pieces[0].vertices[2][0] = 10.00000039;
    let l = Limits::default();
    let n = Finisher(AtomicBool::new(false));
    let opts = SearchOptions {
        threads: 1,
        ..quick()
    };
    let stop = AtomicBool::new(false);
    let (plan, lib) = Search::resume(
        &o,
        Mode::Set,
        &l,
        opts,
        &n,
        &stop,
        Warm::default(),
        |u, _| {
            if let Update::Plan(p) = u {
                check(&o, &l, p);
            }
        },
    );
    assert!(n.0.load(Ordering::Acquire));
    assert!((plan.unwrap().a.fabric - 20.00200039).abs() < 1e-8);
    assert!(lib.iter().all(|m| export::check_layout(&o, m, &l).is_ok()));
}

#[test]
fn resume_keeps_a_checked_marker_using_both_width_margins() {
    let mut o = pair();
    o.pieces[0].quantity = 1;
    let mut marker = fallback::shelves(&o, Mode::Set, &[1]);
    for v in &mut o.pieces[0].vertices {
        if v[1] == 10. {
            v[1] = 10.0000015;
        }
    }
    marker.placed[0].ty = -0.00000075;
    let limits = Limits::default();
    check_marker(&o, &marker, &limits).unwrap();
    let (plan, _) = Search::resume(
        &o,
        Mode::Set,
        &limits,
        quick(),
        &fake(|_, _, _| unreachable!()),
        &AtomicBool::new(true),
        Warm {
            library: vec![marker],
            best: None,
        },
        |_, _| {},
    );
    check(&o, &limits, &plan.unwrap());
}

#[test]
fn width_is_impossible_in_every_mode() {
    let mut o = pair();
    o.width = 9.;
    let n = fake(|_, _, _| Err(NestError::Cancelled));
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let err = Search::run(
            &o,
            mode,
            &Limits::default(),
            quick(),
            &n,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap_err();
        assert!(matches!(err, SearchError::Impossible { piece: 0, .. }));
        assert!(err.to_string().contains("S/A"));
    }
}
#[test]
fn every_two_set_layout_over_table_is_excluded() {
    let mut o = pair();
    o.demand[0] = 6;
    let n = fake(|o, r, _| Ok(fallback::shelves(o, r.mode, &r.ratio)));
    let l = Limits {
        table_len: Some(21.),
        ..Default::default()
    };
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |_| {},
    )
    .unwrap();
    assert_eq!(p.a.plan.lines[0].marker.ratio, [1]);
    assert_eq!(p.a.plan.lines[0].spreads, [6]);
    check(&o, &l, &p);
}

#[test]
fn missing_size_is_dispatched_first_in_round_one() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.width = 84.;
    o.pieces[1].quantity = 2;
    let l = Limits {
        table_len: Some(70.),
        ..Default::default()
    };
    let first = Mutex::new(None);
    let stop = AtomicBool::new(false);
    let n = fake(|_, req, _| {
        *first.lock().unwrap() = Some(req.ratio.clone());
        stop.store(true, Ordering::Release);
        Err(NestError::Cancelled)
    });
    let error = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            threads: 1,
            ..quick()
        },
        &n,
        &stop,
        |_| {},
    )
    .unwrap_err();
    assert!(
        matches!(error,SearchError::NotFound{shortest,..} if shortest[0]==Some(60.) && shortest[1].unwrap()>128.)
    );
    assert_eq!(*first.lock().unwrap(), Some(vec![0, 1]));
}

#[test]
fn round_one_covers_the_chain_and_keeps_all_options_exact() {
    let mut o = parse_order(include_str!("fixtures/order2.json")).unwrap().0;
    o.demand = vec![3, 5, 2, 4];
    let l = Limits {
        max_sets: Some(3),
        max_plies: Some(2),
        table_len: Some(80.),
    };
    // A shelf that attains the longest piece extent cannot get shorter. That
    // holds for the singletons and here for the chain, so neither is nested.
    let chain: Vec<_> = mixes::tru_lui(&o, &l).into_iter().map(|c| c.0).collect();
    for mix in &chain {
        let longest = o.pieces.iter().filter(|p| mix[p.size] > 0);
        let longest = longest.flat_map(|p| &p.vertices).map(|v| v[0]);
        let shelf = fallback::shelves(&o, Mode::Set, mix);
        assert_eq!(shelf.length, longest.fold(0., f64::max));
    }
    let expected: Vec<_> = mixes::start_mixes(&o, &l)
        .into_iter()
        .filter(|m| m.iter().sum::<u32>() > 1 && !chain.contains(m))
        .collect();
    assert_eq!(expected.len(), 14);
    let jobs = Mutex::new(vec![]);
    let n = fake(|o, r, _| {
        jobs.lock().unwrap().push(r.ratio.clone());
        Ok(fallback::shelves(o, r.mode, &r.ratio))
    });
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |u| {
            if let Update::Plan(p) = u {
                check(&o, &l, p)
            }
        },
    )
    .unwrap();
    let jobs = jobs.lock().unwrap();
    assert_eq!(jobs.len(), expected.len());
    assert!(expected.iter().all(|m| jobs.contains(m)));
    assert!(p.c.is_some());
    assert!(p.b.is_some());
    assert_eq!(p.proposed, l);
    check(&o, &l, &p);
}

#[test]
fn search_defaults() {
    let opts = SearchOptions::default();
    assert_eq!(opts.symmetric_runs, 1);
    assert_eq!((opts.max_seconds, opts.idle_seconds), (900., 900.));
    assert_eq!((opts.cold_share, opts.symmetric_share), (0.34, 0.5));
    assert_eq!(opts.bonus, 0.015);
    assert_eq!(opts.round_seconds, 20.);
    assert_eq!(
        (
            opts.seconds_per_set,
            opts.min_job_seconds,
            opts.max_job_seconds
        ),
        (15., 30., 120.)
    );
}

#[test]
fn summary_counts_only_this_runs_jobs_and_preserves_end_reason() {
    let mut o = pair();
    o.width = 20.;
    o.demand[0] = 2;
    for (time, idle, stop, cap, expected) in [
        (
            0.,
            0.,
            true,
            None,
            "jobs=0 mixes=0 sets={} cold=0 warm=0 sym=0 compact=0 reason=stop",
        ),
        (
            0.,
            0.,
            false,
            None,
            "jobs=0 mixes=0 sets={} cold=0 warm=0 sym=0 compact=0 reason=time",
        ),
        (
            5.,
            0.,
            false,
            Some(0),
            "jobs=0 mixes=0 sets={} cold=0 warm=0 sym=0 compact=0 reason=nothing left",
        ),
        (
            5.,
            0.,
            false,
            None,
            "jobs=1 mixes=1 sets={2: 1} cold=1 warm=0 sym=1 compact=0 reason=idle",
        ),
        (
            5.,
            5.,
            false,
            None,
            "jobs=3 mixes=2 sets={1: 1, 2: 2} cold=1 warm=2 sym=2 compact=0 reason=stop",
        ),
    ] {
        let stop = AtomicBool::new(stop);
        let mut logs = vec![];
        let n = fake(|o, r, _| {
            if r.seed == 3 {
                stop.store(true, Ordering::Release);
            }
            let mut marker = fallback::shelves(o, r.mode, &r.ratio);
            // Keep the symmetric continuation eligible by pairing the two sets.
            if r.symmetric {
                for p in marker.placed.iter_mut().filter(|p| p.key.set == 2) {
                    p.rot = Rot::R180;
                    p.tx += 10.;
                    p.ty = o.width;
                }
            }
            Ok(marker)
        });
        // Shift the saved layout: a plain shelf does not count as a nest.
        let mut saved = fallback::shelves(&o, Mode::Set, &[1]);
        for p in &mut saved.placed {
            p.tx += 0.1;
        }
        saved.length += 0.1;
        let (result, _) = Search::resume(
            &o,
            Mode::Set,
            &Limits {
                max_plies: cap,
                ..Default::default()
            },
            SearchOptions {
                threads: 1,
                max_seconds: time,
                idle_seconds: idle,
                ..quick()
            },
            &n,
            &stop,
            Warm {
                library: vec![saved],
                best: None,
            },
            |u, _| {
                if let Update::Log(s) = u {
                    logs.push(s)
                }
            },
        );
        assert_eq!(result.is_ok(), cap.is_none());
        assert_eq!(logs.iter().filter(|s| s.starts_with("jobs=")).count(), 1);
        assert_eq!(logs.last().unwrap(), expected);
    }
}

#[test]
fn unpaired_continuation_is_ordinary_in_the_summary() {
    let mut o = pair();
    o.pieces[0].quantity = 1;
    o.demand[0] = 2;
    let stop = AtomicBool::new(false);
    let seen = Mutex::new(vec![]);
    let mut logs = vec![];
    let n = fake(|o, r, _| {
        seen.lock().unwrap().push((r.start.is_some(), r.symmetric));
        if r.seed == 2 {
            stop.store(true, Ordering::Release);
        }
        // Both squares face R0, so the continuation cannot run paired.
        Ok(fallback::shelves(o, r.mode, &r.ratio))
    });
    Search::run(
        &o,
        Mode::Set,
        &Limits::default(),
        SearchOptions {
            threads: 1,
            idle_seconds: 1.,
            cold_share: 0.,
            ..quick()
        },
        &n,
        &stop,
        |u| {
            if let Update::Log(s) = u {
                logs.push(s)
            }
        },
    )
    .unwrap();
    assert_eq!(
        logs.last().unwrap(),
        "jobs=2 mixes=1 sets={2: 2} cold=1 warm=1 sym=1 compact=0 reason=stop"
    );
    assert_eq!(*seen.lock().unwrap(), [(false, true), (true, false)]);
}

#[test]
fn search_checks_both_table_edges_for_clean_and_raw_extents() {
    let limits = Limits {
        table_len: Some(10.),
        ..Default::default()
    };
    for spike in [false, true] {
        for length in [10.1, 10.0000015] {
            let mut o = pair();
            o.pieces[0].quantity = 1;
            let v = &mut o.pieces[0].vertices;
            if spike {
                v.splice(2..2, [[10., 5.], [length, 5.], [10., 5.]]);
            } else {
                v[1][0] = length;
                v[2][0] = length;
            }
            let mut m = fallback::shelves(&o, Mode::Set, &[1]);
            m.placed[0].tx = -0.00000075;
            measure_length(&o, &mut m);
            assert_eq!(check_marker(&o, &m, &limits).is_ok(), length < 10.1);
            let (result, _) = Search::resume(
                &o,
                Mode::Set,
                &limits,
                quick(),
                &fake(|_, _, _| unreachable!()),
                &AtomicBool::new(true),
                Warm {
                    library: vec![m],
                    best: None,
                },
                |_, _| {},
            );
            if length == 10.1 {
                let err = result.unwrap_err();
                assert!(matches!(err, SearchError::Impossible { piece: 0, .. }));
                assert_eq!(err.to_string().contains("gai"), spike);
            } else {
                check(&o, &limits, &result.unwrap());
            }
        }
    }
}

#[test]
fn shelf_uses_both_width_margins_only_when_needed() {
    let normal = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    let poses = fallback::shelves(&normal, Mode::Set, &[1, 1]).placed;
    // Snapshot of order1 before margin handling, including signed zero.
    assert_eq!(
        serde_json::to_string(&poses).unwrap(),
        concat!(
            r#"[{"key":{"set":1,"piece":0,"copy":0},"rot":"0","tx":-0.0,"ty":-0.0,"locked":false},"#,
            r#"{"key":{"set":2,"piece":1,"copy":0},"rot":"0","tx":-0.0,"ty":80.005,"locked":false}]"#
        )
    );
    let mut o = pair();
    o.pieces[0].angle = Some(Rot::R180);
    let limits = Limits::default();
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        for height in [10.1, 10.0000015] {
            for v in &mut o.pieces[0].vertices[2..] {
                v[1] = height;
            }
            let plan = fallback::plan_zero(&o, mode, &limits);
            if height == 10.1 {
                assert!(plan.is_none());
            } else {
                let plan = plan.expect("both margins should fit");
                check_marker(&o, &plan.lines[0].marker, &limits).unwrap();
                check_export(&o, mode, &limits, &export(&o, &plan)).unwrap();
            }
        }
    }
}

#[test]
fn exact_width_uses_unrounded_translation() {
    let mut o = pair();
    o.pieces[0].angle = Some(Rot::R180);
    for p in &mut o.pieces[0].vertices {
        p[1] += 0.0004;
    }
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let plan = fallback::plan_zero(&o, mode, &Limits::default()).unwrap();
        check_export(&o, mode, &Limits::default(), &export(&o, &plan)).unwrap();
    }
}

#[test]
fn spike_inside_width_uses_clean_shelves_and_original_borders() {
    let mut o = pair();
    o.width = 20.;
    o.pieces[0]
        .vertices
        .splice(3..3, [[5., 10.], [5., 12.], [5., 10.]]);
    let mut second = o.pieces[0].clone();
    o.pieces[0].quantity = 1;
    second.id = "B".into();
    second.quantity = 1;
    second.vertices = vec![[0., 0.], [10., 0.], [10., 9.], [0., 9.]];
    o.pieces.push(second);
    let l = Limits::default();
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        quick(),
        &fake(|_, _, _| unreachable!()),
        &AtomicBool::new(true),
        |_| {},
    )
    .unwrap();
    check(&o, &l, &p);
    assert_eq!(p.a.fabric, 10.);
    let mut m = p.a.plan.lines[0].marker.clone();
    m.placed.pop();
    o.pieces.pop();
    m.placed[0].ty = 9.;
    let errors = check_marker(&o, &m, &l).unwrap_err();
    assert!(errors.iter().any(|e| e.to_string().contains("gai")));
    o.pieces[0].vertices.iter_mut().for_each(|p| p.swap(0, 1));
    let l = Limits {
        table_len: Some(11.),
        ..l
    };
    let err = Search::run(
        &o,
        Mode::Set,
        &l,
        quick(),
        &fake(|_, _, _| unreachable!()),
        &AtomicBool::new(true),
        |_| {},
    )
    .unwrap_err();
    assert!(err.to_string().contains("gai"), "{err}");
}

#[test]
fn a_keeps_shorter_fabric_even_when_fewer_markers_win_an_internal_tie() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![1, 1];
    // Both pieces fit side by side only without a gap, so a shelf cannot.
    o.width = 164.;
    let l = Limits::default();
    let stop = AtomicBool::new(false);
    let n = fake(|o, r, _| {
        if r.ratio != [1, 1] {
            return Err(NestError::Cancelled);
        }
        let length = 124.0000005;
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        for p in &mut m.placed {
            (p.tx, p.ty) = (length - 64., 80. * p.key.piece as f64);
        }
        m.length = length;
        Ok(m)
    });
    let mut published = vec![];
    let best = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            threads: 1,
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &stop,
        |u| {
            if let Update::Plan(p) = u {
                check(&o, &l, p);
                published.push(p.a.fabric);
            }
        },
    )
    .unwrap();
    assert_eq!(published, [124.]);
    assert_eq!(best.a.plan.lines.len(), 2);
    assert_eq!(best.a.fabric, 124.);
    assert_eq!(best.b.unwrap().fabric, 124.0000005);
}

#[test]
fn thirty_two_sizes_stop_promptly() {
    let mut o = pair();
    o.sizes = (0..32).map(|i| format!("S{i}")).collect();
    o.pieces = (0..32)
        .map(|size| Piece {
            size,
            ..o.pieces[0].clone()
        })
        .collect();
    o.demand = vec![8; 32];
    let stop = AtomicBool::new(false);
    let now = Instant::now();
    thread::scope(|scope| {
        scope.spawn(|| {
            thread::sleep(Duration::from_millis(100));
            stop.store(true, Ordering::Release);
        });
        let n = fake(|_, _, _| {
            thread::sleep(Duration::from_millis(1));
            Err(NestError::Cancelled)
        });
        let l = Limits::default();
        let p = Search::run(
            &o,
            Mode::Set,
            &l,
            SearchOptions {
                max_seconds: 10.,
                ..quick()
            },
            &n,
            &stop,
            |_| {},
        )
        .unwrap();
        check(&o, &l, &p);
    });
    assert!(now.elapsed() < Duration::from_secs(2));
}

fn late_result(flag: bool, idle: bool, invalid: bool) {
    let mut o = pair();
    o.width = 20.;
    let stop = AtomicBool::new(false);
    let n = fake(|o, r, s| {
        if idle && r.seed == 1 {
            return Err(NestError::Cancelled);
        }
        if flag {
            stop.store(true, Ordering::Release);
        }
        while !s.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        m.placed[1].tx = 0.;
        m.placed[1].ty = if invalid { 9. } else { 10. };
        m.length = 10.;
        Ok(m)
    });
    let now = Instant::now();
    let l = Limits::default();
    let mut published = vec![];
    let mut logs = vec![];
    let p = Search::run(
        &o,
        Mode::Set,
        &l,
        SearchOptions {
            threads: 1,
            max_seconds: if idle || flag { 5. } else { 0.1 },
            ..quick()
        },
        &n,
        &stop,
        |u| match u {
            Update::Plan(p) => {
                check(&o, &l, p);
                published.push(p.a.fabric);
            }
            Update::Log(s) => logs.push(s),
        },
    )
    .unwrap();
    assert!(now.elapsed() < Duration::from_secs(2));
    if invalid {
        assert_eq!(published.len(), 1);
        assert!(logs.iter().any(|s| s.contains("chồng lấn")));
    } else {
        assert_eq!(&published[1..], &[10.]);
    }
    assert!((published[0] - 20.005).abs() < 1e-9);
    assert_eq!(published.last(), Some(&p.a.fabric));
    check(&o, &l, &p);
}

#[test]
fn late_after_flag() {
    late_result(true, false, false);
}
#[test]
fn late_after_timeout() {
    late_result(false, false, false);
}
#[test]
fn late_after_idle() {
    late_result(false, true, false);
}
#[test]
fn invalid_late_marker_leaves_plan_zero() {
    late_result(true, false, true);
}

#[test]
fn late_jobs_are_combined_before_the_final_selection() {
    let mut o = pair();
    o.width = 20.;
    o.demand[0] = 3;
    let l = Limits {
        max_sets: Some(2),
        ..Default::default()
    };
    let stop = AtomicBool::new(false);
    let started = std::sync::atomic::AtomicUsize::new(0);
    let n = fake(|o, r, flag| {
        if started.fetch_add(1, Ordering::AcqRel) == 1 {
            stop.store(true, Ordering::Release);
        }
        while !flag.load(Ordering::Acquire) {
            thread::sleep(Duration::from_millis(1));
        }
        // The singleton costs 11 mm and the double costs 20 mm.
        // The optimum needs both late arrivals, once each.
        let mut m = fallback::shelves(o, r.mode, &r.ratio);
        let extra = if r.ratio == [1] { 1. } else { 0. };
        for p in &mut m.placed {
            p.tx = extra + f64::from(p.key.set - 1) * 10.;
            p.ty = f64::from(p.key.copy) * 10.;
        }
        m.length = extra + 10. * f64::from(r.ratio[0]);
        Ok(m)
    });
    let mut published = vec![];
    let now = Instant::now();
    let best = Search::run(&o, Mode::Set, &l, quick(), &n, &stop, |u| {
        if let Update::Plan(p) = u {
            check(&o, &l, p);
            published.push(p.a.fabric);
        }
    })
    .unwrap();
    assert!(now.elapsed() < Duration::from_secs(2));
    assert_eq!(started.load(Ordering::Acquire), 2);
    assert_eq!(published.len(), 2);
    assert_eq!(published[1], 31.);
    assert_eq!(best.a.fabric, 31.);
}

#[test]
fn final_selection_runs_without_arrivals_when_incremental_solves_have_no_time() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![2, 2];
    let limits = Limits {
        max_sets: Some(2),
        ..Default::default()
    };
    let n = fake(|o, r, _| {
        if r.ratio == [1, 1] {
            return Err(NestError::Cancelled);
        }
        Ok(fallback::shelves(o, r.mode, &r.ratio))
    });
    // Neither double alone plus singles reaches 60 + 64. Both have
    // arrived by the end of round one, before idle cancellation.
    let p = Search::run(
        &o,
        Mode::Set,
        &limits,
        SearchOptions {
            threads: 1,
            stop_solver_seconds: 0.,
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        |u| {
            if let Update::Plan(p) = u {
                check(&o, &limits, p);
            }
        },
    )
    .unwrap();
    assert_eq!(p.a.fabric, 124.);
    check(&o, &limits, &p);
}

#[test]
fn stop_collects_then_selects_before_joining_the_slowest_worker() {
    for slow in [false, true] {
        let mut o = pair();
        o.width = 20.;
        o.demand[0] = if slow { 4 } else { 2 };
        let workers = o.demand[0] as usize;
        let start = std::sync::Barrier::new(workers);
        let stop = AtomicBool::new(false);
        let flagged = std::sync::OnceLock::new();
        let n = fake(|o, r, flag| {
            start.wait();
            flagged.get_or_init(Instant::now);
            stop.store(true, Ordering::Release);
            while !flag.load(Ordering::Acquire) {
                thread::yield_now();
            }
            let sets = r.ratio[0];
            thread::sleep(Duration::from_millis(match sets {
                1 => 0,
                2 => 300,
                3 => 1100,
                _ => 3000,
            }));
            // The double costs 21. A triple or quadruple would beat it,
            // but both arrive outside the collection window.
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            let extra = if sets <= 2 { 1. } else { 0. };
            for p in &mut m.placed {
                p.tx = extra + f64::from(p.key.set - 1) * 10.;
                p.ty = f64::from(p.key.copy) * 10.;
            }
            m.length = extra + 10. * f64::from(sets);
            Ok(m)
        });
        let l = Limits::default();
        let mut updates = vec![];
        let p = Search::run(
            &o,
            Mode::Set,
            &l,
            SearchOptions {
                threads: workers,
                max_seconds: 10.,
                ..quick()
            },
            &n,
            &stop,
            |u| {
                if let Update::Plan(p) = u {
                    check(&o, &l, p);
                    updates.push((p.a.fabric, flagged.get().map(Instant::elapsed)));
                }
            },
        )
        .unwrap();
        let elapsed = flagged.get().unwrap().elapsed().as_secs_f64();
        eprintln!("stop to return {elapsed:.3}s, updates {updates:?}");
        assert!(if slow {
            (2.5..4.).contains(&elapsed)
        } else {
            elapsed < 2.
        });
        assert_eq!(updates.len(), 2);
        assert!(updates[1].1.unwrap().as_secs_f64() < 2.);
        assert_eq!(updates[1].0, if slow { 42. } else { 21. });
        assert_eq!(p.a.fabric, updates[1].0);
    }
}

#[test]
fn publication_uses_world_end_and_a_full_thousandth_of_improvement() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![1, 1];
    // As above: only a touching pair fits side by side.
    o.width = 164.;
    for (end, reported, expected) in [
        (124.0000006, 123.9999998, vec![124.]),
        (123.9995, 123.9995, vec![124.]),
        (123.999, 123.999, vec![124., 123.999]),
    ] {
        let stop = AtomicBool::new(false);
        let n = fake(|o, r, _| {
            if r.ratio != [1, 1] {
                return Err(NestError::Cancelled);
            }
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            for p in &mut m.placed {
                (p.tx, p.ty) = (end - 64., 80. * p.key.piece as f64);
            }
            m.length = reported;
            stop.store(true, Ordering::Release);
            Ok(m)
        });
        let mut published = vec![];
        let best = Search::run(&o, Mode::Set, &Limits::default(), quick(), &n, &stop, |u| {
            if let Update::Plan(p) = u {
                published.push(p.a.fabric);
            }
        })
        .unwrap();
        assert_eq!(published, expected);
        assert_eq!(best.a.fabric, end.min(124.));
    }
}

#[test]
fn saved_cold_search_resumes_without_publishing_the_singleton_fallback() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![2, 2];
    let limits = Limits {
        max_sets: Some(2),
        ..Default::default()
    };
    let n = fake(|o, r, _| Ok(fallback::shelves(o, r.mode, &r.ratio)));
    let mut saved = vec![];
    let first = Search::resume(
        &o,
        Mode::Set,
        &limits,
        SearchOptions {
            threads: 1,
            idle_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        Warm::default(),
        |u, lib| {
            if let Update::Plan(p) = u {
                check(&o, &limits, p);
                saved = lib.to_vec();
            }
        },
    )
    .0
    .unwrap();
    assert_eq!(first.a.fabric, 124.);
    let mut seen = vec![];
    let resumed = Search::resume(
        &o,
        Mode::Set,
        &limits,
        quick(),
        &n,
        &AtomicBool::new(true),
        Warm {
            library: saved,
            best: None,
        },
        |u, _| {
            if let Update::Plan(p) = u {
                check(&o, &limits, p);
                seen.push(p.a.fabric);
            }
        },
    )
    .0
    .unwrap();
    assert_eq!(seen, [first.a.fabric]);
    assert_eq!(resumed.a.fabric, first.a.fabric);
}

#[test]
fn resume_validates_before_publishing_and_skips_only_accepted_warm_mixes() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![2, 1];
    let l = Limits {
        max_sets: Some(3),
        table_len: Some(100.),
        ..Default::default()
    };
    for mode in [Mode::Set, Mode::One, Mode::Free] {
        let good = fallback::shelves(&o, mode, &[2, 1]);
        let wrong = fallback::shelves(
            &o,
            if mode == Mode::One {
                Mode::Set
            } else {
                Mode::One
            },
            &[1, 1],
        );
        let mut broken = fallback::shelves(&o, mode, &[2, 0]);
        broken.placed.pop();
        let over = fallback::shelves(&o, mode, &[3, 1]);
        let mut long = fallback::shelves(&o, mode, &[1, 0]);
        long.placed[0].tx += 50.;
        long.length += 50.;
        let jobs = Mutex::new(vec![]);
        let n = fake(|_, r, _| {
            jobs.lock().unwrap().push(r.ratio.clone());
            Err(NestError::Cancelled)
        });
        let mut logs = vec![];
        let mut saved = vec![];
        let mut published = vec![];
        let first = Search::resume(
            &o,
            mode,
            &l,
            SearchOptions {
                threads: 1,
                idle_seconds: 0.,
                ..quick()
            },
            &n,
            &AtomicBool::new(false),
            Warm {
                library: vec![wrong, broken, over, long, good],
                best: None,
            },
            |u, lib| match u {
                Update::Log(s) if published.is_empty() => logs.push(s),
                Update::Plan(p) => {
                    // The accepted layout, two singletons and the shelved chain mix.
                    assert_eq!(lib.len(), 4);
                    saved = lib.to_vec();
                    check_export(&o, mode, &l, &export(&o, &p.a.plan)).unwrap();
                    published.push(p.a.fabric);
                }
                _ => {}
            },
        )
        .0
        .unwrap();
        assert_eq!(logs.len(), 4, "{logs:?}");
        assert_eq!(published, [64.]);
        // The refused [2, 0] is nested again. The shelf of [1, 1] already ends
        // at the longest piece (64 mm), so that mix needs no job.
        assert_eq!(*jobs.lock().unwrap(), [vec![2, 0]]);
        let resumed = Search::resume(
            &o,
            mode,
            &l,
            quick(),
            &n,
            &AtomicBool::new(true),
            Warm {
                library: saved,
                best: None,
            },
            |u, _| {
                if let Update::Plan(p) = u {
                    assert_eq!(p.a.fabric, first.a.fabric);
                }
            },
        )
        .0
        .unwrap();
        assert_eq!(resumed.a.fabric, first.a.fabric);
    }
}

#[test]
fn exact_table_uses_unrounded_translation() {
    let mut o = pair();
    o.pieces[0].quantity = 1;
    for p in &mut o.pieces[0].vertices {
        p[0] += 0.0004;
    }
    let l = Limits {
        table_len: Some(10.),
        ..Default::default()
    };
    let plan = fallback::plan_zero(&o, Mode::Set, &l).unwrap();
    check_export(&o, Mode::Set, &l, &export(&o, &plan)).unwrap();
}

#[test]
fn immediate_stop_retains_checked_double_cover_without_solver_time() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![2, 2];
    let limits = Limits {
        max_sets: Some(2),
        ..Default::default()
    };
    for mode in [Mode::One, Mode::Set, Mode::Free] {
        let library: Vec<_> = [[2, 0], [0, 2]]
            .iter()
            .map(|r| fallback::shelves(&o, mode, r))
            .collect();
        let mut best = options::choose(&o, mode, &limits, &library).unwrap();
        assert_eq!(best.a.fabric, 124.);
        best.a.fabric = 999.;
        let mut invalid = best.a.clone();
        invalid.plan.lines[0].spreads = vec![0];
        invalid.fabric = 0.;
        best.b = Some(invalid);
        best.c = None;
        let mut opts = quick();
        opts.solver.seconds = 0.;
        let mut logs = vec![];
        let mut seen = vec![];
        let (result, lib) = Search::resume(
            &o,
            mode,
            &limits,
            opts,
            &fake(|_, _, _| panic!()),
            &AtomicBool::new(true),
            Warm {
                library,
                best: Some(best),
            },
            |u, _| match u {
                Update::Plan(p) => seen.push(p.a.fabric),
                Update::Log(s) => logs.push(s),
            },
        );
        assert_eq!(seen, [124.]);
        assert_eq!(result.unwrap().a.fabric, 124.);
        assert!(logs.iter().any(|s| s.contains("B")), "{logs:?}");
        // Two saved layouts, two singletons and the shelved chain mix.
        assert_eq!(lib.len(), 5);
    }
}

#[test]
fn impossible_piece_preserves_only_checked_warm_markers() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.width = 80.; // S fits exactly, M needs 84 mm.
    let good = fallback::shelves(&o, Mode::Set, &[1, 0]);
    let too_wide = fallback::shelves(&o, Mode::Set, &[0, 1]);
    let (result, lib) = Search::resume(
        &o,
        Mode::Set,
        &Limits::default(),
        quick(),
        &fake(|_, _, _| unreachable!()),
        &AtomicBool::new(false),
        Warm {
            library: vec![too_wide, good.clone()],
            best: None,
        },
        |u, _| assert!(matches!(u, Update::Log(_))),
    );
    assert!(matches!(
        result,
        Err(SearchError::Impossible { piece: 1, .. })
    ));
    assert_eq!(lib.len(), 1);
    assert_eq!(lib[0].ratio, good.ratio);
    assert_eq!(lib[0].placed, good.placed);
}

#[test]
fn error_returns_library_including_unpublished_arrivals() {
    let mut o = parse_order(include_str!("fixtures/order1.json")).unwrap().0;
    o.demand = vec![2, 2];
    let n = fake(|o, r, _| {
        if r.ratio.iter().sum::<u32>() <= 2 {
            Ok(fallback::shelves(o, r.mode, &r.ratio))
        } else {
            Err(NestError::PieceTooBig { piece: 0 })
        }
    });
    let (result, lib) = Search::resume(
        &o,
        Mode::Set,
        &Limits::default(),
        SearchOptions {
            threads: 1,
            stop_solver_seconds: 0.,
            ..quick()
        },
        &n,
        &AtomicBool::new(false),
        Warm::default(),
        |_, _| {},
    );
    assert!(matches!(result, Err(SearchError::Impossible { .. })));
    // A shelf of [1, 1] is there from the start, so look for a nested mix.
    assert!(lib.iter().any(|m| m.ratio == [2, 0]));
}

#[test]
fn saving_below_one_thousandth_is_not_published_live_or_on_stop() {
    let mut o = pair();
    o.width = 20.;
    let layout = |end: f64| {
        let mut m = fallback::shelves(&o, Mode::Set, &[1]);
        m.placed[1].ty = 10.;
        m.placed[1].tx = end - 10.;
        m.length = end;
        m
    };
    for late in [false, true] {
        let stop = AtomicBool::new(false);
        let n = fake(|_, r, _| {
            if late || r.seed > 1 {
                stop.store(true, Ordering::Release);
            }
            Ok(layout(14.999))
        });
        let mut seen = vec![];
        let p = Search::resume(
            &o,
            Mode::Set,
            &Limits::default(),
            SearchOptions {
                threads: 1,
                ..quick()
            },
            &n,
            &stop,
            Warm {
                library: vec![layout(15.)],
                best: None,
            },
            |u, _| {
                if let Update::Plan(p) = u {
                    seen.push(p.a.fabric)
                }
            },
        )
        .0
        .unwrap();
        assert_eq!(p.a.fabric, 14.999);
        assert!(15. - p.a.fabric < 0.001);
        assert_eq!(seen, [15.]);
    }
}

#[test]
fn reserved_chain_survives_large_start_round() {
    let mut o = pair();
    o.demand = vec![1; 50];
    let limits = Limits::default();
    let starts = mixes::start_mixes(&o, &limits);
    assert_eq!(starts.len(), 20_000);
    for (m, _) in mixes::tru_lui(&o, &limits) {
        assert_eq!(starts.iter().filter(|s| **s == m).count(), 1);
    }
}

#[test]
fn saved_lineage_beyond_enumeration_gets_a_warm_request() {
    let mut o = pair();
    o.width = 100.;
    o.sizes = (0..50).map(|i| format!("S{i}")).collect();
    o.demand = vec![1; 50];
    o.pieces = (0..50)
        .map(|size| Piece {
            size,
            quantity: 1,
            ..o.pieces[0].clone()
        })
        .collect();
    // Singles, pairs and triples alone exceed the enumeration budget.
    // The last eight sizes also straddle two start-round chain groups.
    let mut mix = vec![0; 50];
    mix[42..].fill(1);
    // Keep all three markers above the 10 mm extent floor. Either
    // ineligible layout would outscore the valid one if admitted.
    let layout = |ratio: &[u32], offset: f64| {
        let mut m = fallback::shelves(&o, Mode::Set, ratio);
        m.placed.last_mut().unwrap().tx = offset;
        m.length += offset;
        m
    };
    let saved = layout(&mix, 1.);
    let mut too_many = mix.clone();
    too_many[41] = 1;
    let mut excess = mix.clone();
    excess[42] = 0;
    excess[43] = 2;
    let warm = Warm {
        library: vec![saved.clone(), layout(&too_many, 0.5), layout(&excess, 0.5)],
        best: None,
    };
    let opts = SearchOptions {
        threads: 1,
        max_seconds: 30.,
        idle_seconds: 5.,
        // With zero duals the eight stacked squares beat the singleton estimate.
        stop_solver_seconds: 0.,
        ..quick()
    };
    let stop = AtomicBool::new(false);
    let first = Mutex::new(None);
    let n = fake(|_, r, _| {
        if r.seconds != opts.round_seconds {
            *first.lock().unwrap() = Some(r.clone());
            stop.store(true, Ordering::Release);
        }
        Err(NestError::Cancelled)
    });
    let (result, library) = Search::resume(
        &o,
        Mode::Set,
        &Limits {
            max_sets: Some(8),
            ..Default::default()
        },
        opts,
        &n,
        &stop,
        warm,
        |_, _| {},
    );
    result.unwrap();
    assert!(!library.iter().any(|m| m.ratio == too_many));
    let r = first.lock().unwrap().take().expect("first priced request");
    assert_ne!(r.ratio, excess);
    assert_eq!(r.ratio, mix);
    assert_eq!(r.start, Some(saved.placed));
}

#[test]
fn symmetric_guide_matches_copies_independently_of_input_order() {
    let o = pair();
    let mut poses = fallback::shelves(&o, Mode::Free, &[2]).placed;
    // The overlapping guide is repairable. At length 30, x=0.008
    // can use either mate, but x=0 needs the mate at x=30.
    for (p, x) in poses.iter_mut().zip([0.008, 0., 30., 29.984]) {
        p.tx = x;
        if p.key.set == 2 {
            p.rot = Rot::R180;
            p.ty = 10.;
        }
    }
    let mut req = NestRequest {
        ratio: vec![2],
        mode: Mode::Free,
        symmetric: true,
        start: Some(poses),
        seed: 1,
        seconds: 0.,
        max_len: None,
    };
    assert!(req.use_symmetry(&o));
    req.start.as_mut().unwrap().reverse();
    assert!(req.use_symmetry(&o));
    req.start.as_mut().unwrap()[0].tx = 29.98;
    assert!(!req.use_symmetry(&o));
}

#[test]
fn symmetric_budget_counts_only_continuations_of_a_symmetric_cold_job() {
    let mut o = pair();
    o.pieces[0].quantity = 1;
    o.demand[0] = 2;
    // The singleton is at its floor. The only open mix has two 10 mm
    // squares facing each other with 5 mm between them.
    let mut paired = fallback::shelves(&o, Mode::Set, &[2]);
    paired.length = 25.;
    paired.placed[1].rot = Rot::R180;
    paired.placed[1].tx = 25.;
    paired.placed[1].ty = 10.;
    for (runs, saved, share, expected) in [
        (0, false, 1., [true, false, false, false]),
        (1, false, 1., [true, true, false, false]),
        (2, false, 1., [true, true, true, false]),
        (2, false, 0., [false; 4]),
        (2, true, 1., [false; 4]),
    ] {
        let stop = AtomicBool::new(false);
        let seen = Mutex::new(vec![]);
        let mut logs = vec![];
        let n = fake(|_, r, _| {
            seen.lock().unwrap().push((r.start.is_some(), r.symmetric));
            if r.seed == 4 {
                stop.store(true, Ordering::Release);
            }
            Ok(paired.clone())
        });
        Search::resume(
            &o,
            Mode::Set,
            &Limits::default(),
            SearchOptions {
                threads: 1,
                idle_seconds: 1.,
                cold_share: 0.,
                symmetric_share: share,
                symmetric_runs: runs,
                ..quick()
            },
            &n,
            &stop,
            Warm {
                library: if saved { vec![paired.clone()] } else { vec![] },
                best: None,
            },
            |u, _| {
                if let Update::Log(s) = u {
                    logs.push(s)
                }
            },
        )
        .0
        .unwrap();
        assert_eq!(
            *seen.lock().unwrap(),
            expected
                .into_iter()
                .enumerate()
                .map(|(i, sym)| (saved || i > 0, sym))
                .collect::<Vec<_>>()
        );
        let warm = if saved { 4 } else { 3 };
        let sym = expected.into_iter().filter(|s| *s).count();
        assert!(
            logs.last()
                .unwrap()
                .contains(&format!("warm={warm} sym={sym} ")),
            "{logs:?}"
        );
    }
}

#[test]
fn warm_library_reserves_unlocked_lineages_and_releases_failures() {
    let mut o = pair();
    o.width = 20.;
    let mut saved = fallback::shelves(&o, Mode::Set, &[1]);
    saved.placed[0].locked = true;
    let seen = Mutex::new(vec![]);
    let stop = AtomicBool::new(false);
    let n = fake(|_, r, _| {
        seen.lock().unwrap().push(r.clone());
        if r.seed == 4 {
            stop.store(true, Ordering::Release);
        }
        Err(NestError::Cancelled)
    });
    Search::resume(
        &o,
        Mode::Set,
        &Limits::default(),
        SearchOptions {
            threads: 1,
            idle_seconds: 1.,
            ..quick()
        },
        &n,
        &stop,
        Warm {
            library: vec![saved.clone()],
            best: None,
        },
        |_, _| {},
    )
    .0
    .unwrap();
    saved.placed[0].locked = false;
    let jobs = seen.lock().unwrap();
    assert_eq!(jobs.len(), 4);
    for (j, warm) in jobs.iter().zip([true, true, false, true]) {
        assert_eq!(j.start.as_ref(), warm.then_some(&saved.placed));
        assert_eq!(j.seconds, if warm { 0.06 } else { 0.03 });
        assert!(!j.symmetric);
    }
}

#[test]
fn a_busy_lineage_cannot_be_dispatched_twice() {
    let o = pair();
    let seen = Mutex::new(vec![]);
    let stop = AtomicBool::new(false);
    let n = fake(|o, r, flag| {
        seen.lock().unwrap().push((r.seed, r.start.is_some()));
        if r.seed > 1 {
            if seen.lock().unwrap().len() == 3 {
                stop.store(true, Ordering::Release);
            }
            while !flag.load(Ordering::Acquire) {
                thread::yield_now();
            }
        }
        Ok(fallback::shelves(o, r.mode, &r.ratio))
    });
    Search::run(
        &o,
        Mode::One,
        &Limits::default(),
        quick(),
        &n,
        &stop,
        |_| {},
    )
    .unwrap();
    let mut jobs = seen.lock().unwrap();
    jobs.sort();
    assert_eq!(*jobs, [(1, false), (2, true), (3, false)]);
}

#[test]
fn zero_idle_distinguishes_floor_open_mix_and_user_stop() {
    for (closed, stopped, expected) in [
        (false, false, "idle"),
        (true, true, "stop"),
        (true, false, "floor"),
    ] {
        let mut o = pair();
        o.pieces[0].quantity = 1;
        o.demand[0] = 2;
        // The singleton is always closed. Removing the shelf gap closes the pair.
        let mut saved = fallback::shelves(&o, Mode::Set, &[2]);
        if closed {
            saved.placed[1].tx = 10.;
            saved.length = 20.;
        } else {
            // A nest of its own, because a plain shelf would leave the mix open.
            saved.placed[1].tx += 0.1;
            saved.length += 0.1;
        }
        let mut summary = String::new();
        Search::resume(
            &o,
            Mode::Set,
            &Limits::default(),
            SearchOptions {
                idle_seconds: 0.,
                ..quick()
            },
            &fake(|_, _, _| panic!("unexpected dispatch")),
            &AtomicBool::new(stopped),
            Warm {
                library: vec![saved],
                best: None,
            },
            |u, _| {
                if let Update::Log(s) = u {
                    summary = s;
                }
            },
        )
        .0
        .unwrap();
        assert!(summary.starts_with("jobs=0 "), "{summary}");
        assert!(
            summary.ends_with(&format!("reason={expected}")),
            "{summary}"
        );
    }
}

#[test]
fn floor_stops_dispatch_for_extent_or_area() {
    let defaults = quick();
    let open = SearchOptions {
        close_at_floor: false,
        ..defaults
    };
    for (options, width, quantity, end, expected) in [
        (defaults, 20., 1, 10., 0),
        (defaults, 10., 2, 20.002, 1),
        (defaults, 10., 2, 20.003, 2),
        (open, 20., 1, 10., 2),
        (open, 10., 2, 20.002, 2),
    ] {
        let mut o = pair();
        o.width = width;
        o.pieces[0].quantity = quantity;
        let stop = AtomicBool::new(false);
        let calls = std::sync::atomic::AtomicUsize::new(0);
        let n = fake(|o, r, _| {
            calls.fetch_add(1, Ordering::Relaxed);
            if r.seed == 2 {
                stop.store(true, Ordering::Release);
            }
            let mut m = fallback::shelves(o, r.mode, &r.ratio);
            m.placed.last_mut().unwrap().tx = end - 10.;
            m.length = end;
            Ok(m)
        });
        let mut logs = vec![];
        Search::run(
            &o,
            Mode::Set,
            &Limits::default(),
            SearchOptions {
                threads: 1,
                ..options
            },
            &n,
            &stop,
            |u| {
                if let Update::Log(s) = u {
                    logs.push(s)
                }
            },
        )
        .unwrap();
        assert_eq!(calls.load(Ordering::Relaxed), expected);
        assert_eq!(logs.last().unwrap().ends_with("reason=floor"), expected < 2);
    }
}

#[test]
fn random_demands_export_exactly_in_every_mode() {
    let mut seed = 98273u64;
    let mut draw = || {
        seed = seed.wrapping_mul(6364136223846793005).wrapping_add(1);
        ((seed >> 32) % 401) as u32
    };
    for i in 0..20 {
        let mut o = parse_order(include_str!("fixtures/order2.json")).unwrap().0;
        o.demand = (0..4).map(|_| draw()).collect();
        if i == 0 {
            o.demand[0] = 0;
            o.demand[1] = 400;
        }
        let limits = if i % 2 == 0 {
            Limits {
                max_plies: Some(17),
                max_sets: Some(3),
                table_len: Some(160.),
            }
        } else {
            Limits::default()
        };
        for mode in [Mode::Free, Mode::Set, Mode::One] {
            let stop = AtomicBool::new(false);
            let n = fake(|o, r, _| {
                if r.seed == 6 {
                    stop.store(true, Ordering::Release);
                }
                Ok(fallback::shelves(o, r.mode, &r.ratio))
            });
            let verify = |p: &PlanOptions| {
                for x in [Some(&p.a), p.b.as_ref(), p.c.as_ref()]
                    .into_iter()
                    .flatten()
                {
                    assert_eq!(
                        check_export(&o, mode, &limits, &export(&o, &x.plan))
                            .unwrap()
                            .produced,
                        o.demand
                    );
                }
            };
            let p = Search::run(
                &o,
                mode,
                &limits,
                SearchOptions {
                    threads: 1,
                    ..quick()
                },
                &n,
                &stop,
                |u| {
                    if let Update::Plan(p) = u {
                        verify(p)
                    }
                },
            )
            .unwrap();
            verify(&p);
        }
    }
}

#[test]
fn an_immediate_stop_still_offers_three_plans() {
    let square = |size: &str, w: f64| {
        format!(
            r#"{{"id":"P","size":"{size}","quantity":1,"vertices":[[0,0],[{w},0],[{w},10],[0,10]]}}"#
        )
    };
    let text = format!(
        r#"{{"W":25,"order":{{"S":3,"M":7,"L":12}},"pieces":[{},{},{}]}}"#,
        square("S", 10.),
        square("M", 12.),
        square("L", 14.)
    );
    let o = parse_order(&text).unwrap().0;
    let n = fake(|_, _, _| panic!("stopped before dispatch"));
    let run = |l: &Limits| {
        let stop = AtomicBool::new(true);
        let p = Search::run(&o, Mode::Set, l, quick(), &n, &stop, |_| {}).unwrap();
        check(&o, l, &p);
        p
    };
    let p = run(&Limits::default());
    assert!(p.b.is_some() && p.c.is_some());
    let options = [&p.a, p.b.as_ref().unwrap(), p.c.as_ref().unwrap()];
    let chain = |x: &PlanOption| options::is_chain(&o, &Limits::default(), &x.plan);
    assert!(options.iter().any(|x| chain(x)));
    let cuts = |x: &PlanOption| {
        let mut v: Vec<(Vec<u32>, u32)> = vec![];
        for l in &x.plan.lines {
            v.push((l.marker.ratio.clone(), l.spreads.iter().sum()));
        }
        v.sort();
        v
    };
    for (i, x) in options.iter().enumerate() {
        assert!(options[..i].iter().all(|y| cuts(x) != cuts(y)));
    }
    assert_eq!(p.c.as_ref().unwrap().reference, chain(options[2]));

    // Continuing must nest the shelved mixes from scratch, not from a shelf.
    let seen = Mutex::new(vec![]);
    let n = fake(|_, r, _| {
        seen.lock()
            .unwrap()
            .push((r.ratio.clone(), r.start.is_some()));
        Err(NestError::Cancelled)
    });
    let warm = Warm {
        library: options
            .iter()
            .flat_map(|x| x.plan.lines.iter().map(|l| l.marker.clone()))
            .collect(),
        best: Some(p.clone()),
    };
    let stop = AtomicBool::new(false);
    let l = Limits::default();
    let _ = Search::resume(&o, Mode::Set, &l, quick(), &n, &stop, warm, |_, _| {});
    let seen = seen.lock().unwrap();
    assert!(seen.iter().any(|(mix, _)| mix == &[1, 1, 1]), "{seen:?}");
    assert!(seen.iter().all(|(_, warm)| !warm), "{seen:?}");
    // A table too short for the shelved chain must not get an invalid option.
    let l = Limits {
        table_len: Some(15.),
        ..Default::default()
    };
    run(&l);
}
