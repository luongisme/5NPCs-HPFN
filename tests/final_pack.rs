use hpfn::pack::PackNester;
use hpfn_planner::*;
use std::{
    sync::atomic::{AtomicBool, Ordering},
    time::{Duration, Instant},
};

fn pack() -> PackNester {
    PackNester {
        threads: 1,
        big_first: 0.25,
    }
}

fn request(mode: Mode) -> NestRequest {
    NestRequest {
        ratio: vec![1],
        mode,
        seconds: 0.1,
        seed: 1,
        max_len: None,
        start: None,
        symmetric: false,
    }
}

fn reference() -> Order {
    let input = std::fs::read_to_string("data/final/Z80252.json").unwrap();
    parse_order(&input).unwrap().0
}

fn check_reference(mode: Mode) {
    let order = reference();
    let req = NestRequest {
        ratio: vec![1; order.sizes.len()],
        seconds: 3.,
        ..request(mode)
    };
    let begin = Instant::now();
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    assert!(begin.elapsed() < Duration::from_secs(4));
    assert_eq!(marker.mode, mode);
    assert_eq!(marker.ratio, req.ratio);
    check_marker(&order, &marker, &Limits::default()).unwrap();
    for p in marker.placed {
        for t in [p.tx, p.ty] {
            assert!((t * 1000. - (t * 1000.).round()).abs() < 1e-7);
        }
    }
}

#[test]
fn free() {
    check_reference(Mode::Free);
}
#[test]
fn set() {
    check_reference(Mode::Set);
}
#[test]
fn one() {
    check_reference(Mode::One);
}

/// The planner stops every job when its time ends. A cold job may have nothing
/// yet, but a job that has a settled layout must hand it over.
#[test]
fn stop_returns_the_best_layout_in_time() {
    let order = reference();
    let cold = NestRequest {
        ratio: vec![1; order.sizes.len()],
        seconds: 3.,
        ..request(Mode::Free)
    };
    let start = fallback::shelves(&order, Mode::Free, &cold.ratio);
    let warm = NestRequest {
        start: Some(start.placed),
        ..cold.clone()
    };
    for (req, wait) in [(&cold, 0), (&cold, 100), (&cold, 1500), (&warm, 1500)] {
        let stop = AtomicBool::new(false);
        std::thread::scope(|s| {
            let worker = s.spawn(|| pack().nest(&order, req, &stop));
            std::thread::sleep(Duration::from_millis(wait));
            let begin = Instant::now();
            stop.store(true, Ordering::Release);
            let result = worker.join().unwrap();
            assert!(begin.elapsed() < Duration::from_secs(1));
            match result {
                Ok(m) => {
                    check_marker(&order, &m, &Limits::default()).unwrap();
                    assert!(req.start.is_none() || m.length <= start.length + 1e-9);
                }
                Err(e) => assert!(e == NestError::Cancelled && req.start.is_none(), "{e:?}"),
            }
        });
    }
}

fn rectangles() -> Order {
    Order {
        width: 100.,
        table_len: None,
        sizes: vec!["M".into()],
        demand: vec![1],
        pieces: vec![Piece {
            id: "R".into(),
            size: 0,
            quantity: 2,
            angle: None,
            vertices: vec![[0., 0.], [60., 0.], [60., 80.], [0., 80.]],
        }],
    }
}

#[test]
fn touching_start_survives_search_and_timeout_exactly() {
    let order = rectangles();
    let mut start = fallback::shelves(&order, Mode::One, &[1]).placed;
    for (i, p) in start.iter_mut().enumerate() {
        p.tx = 60. * i as f64;
        p.ty = 0.123456;
    }
    start.reverse();
    for seconds in [0., 0.1] {
        let req = NestRequest {
            start: Some(start.clone()),
            seconds,
            ..request(Mode::One)
        };
        let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
        assert_eq!(marker.length, 120.);
        assert_eq!(marker.placed, start);
    }
}

#[test]
fn length_limit_distinguishes_piece_from_marker() {
    let order = rectangles();
    let mut req = request(Mode::One);
    let stop = AtomicBool::new(false);
    req.max_len = Some(59.);
    assert_eq!(
        pack().nest(&order, &req, &stop).unwrap_err(),
        NestError::PieceTooBig { piece: 0 }
    );
    req.max_len = Some(100.);
    assert!(
        matches!(pack().nest(&order, &req, &stop), Err(NestError::TooLong { best: Some(x) }) if x >= 120.)
    );
}

#[test]
fn exact_half_turn_on_shifted_input() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    order.pieces[0].angle = Some(Rot::R180);
    for v in &mut order.pieces[0].vertices {
        v[1] += 1e13;
    }
    let marker = pack()
        .nest(&order, &request(Mode::Free), &AtomicBool::new(false))
        .unwrap();
    assert_eq!(marker.placed[0].rot, Rot::R180);
    assert_eq!(marker.placed[0].tx, 60.);
    assert_eq!(marker.length, 60.);
}

/// Moving x = 0.0006 to zero rounds the translation down to -0.001, outside the
/// sheet. The search must see that and leave room instead of returning it.
#[test]
fn outlines_finer_than_the_grid_stay_on_the_sheet() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    for (x, y) in [(0.0006, 0.), (0.0004, 0.0004), (-0.0006, 0.0006)] {
        for v in &mut order.pieces[0].vertices {
            v[0] += x;
            v[1] += y;
        }
        for symmetric in [false, true] {
            let req = NestRequest {
                ratio: vec![2],
                symmetric,
                ..request(Mode::Free)
            };
            let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
            check_marker(&order, &marker, &Limits::default()).unwrap();
            assert!(marker.length < 122., "{}", marker.length);
        }
    }
}

#[test]
fn locked_start_keeps_the_locked_pose() {
    let order = rectangles();
    let mut start = fallback::shelves(&order, Mode::One, &[1]).placed;
    start[0].locked = true;
    start[0].ty = 0.123456;
    let req = NestRequest {
        start: Some(start.clone()),
        ..request(Mode::One)
    };
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    assert!(marker.placed.contains(&start[0]));
}

#[test]
fn symmetric_request_keeps_sparrow_pairs() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    let req = NestRequest {
        ratio: vec![2],
        symmetric: true,
        ..request(Mode::Set)
    };
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    let a = marker.placed[0];
    let b = marker.placed[1];
    assert_ne!(a.rot, b.rot);
    assert!((a.tx + b.tx - marker.length).abs() < 0.001);
    assert!((a.ty + b.ty - order.width).abs() < 0.001);
}

fn check_symmetric(mode: Mode) {
    let order = reference();
    let mut req = NestRequest {
        ratio: order
            .sizes
            .iter()
            .map(|s| match s.as_str() {
                "S" | "L" => 2,
                _ => 0,
            })
            .collect(),
        symmetric: true,
        seconds: 3.,
        ..request(mode)
    };
    let stop = AtomicBool::new(false);
    let mut length = f64::INFINITY;
    for _ in 0..2 {
        assert!(req.use_symmetry(&order));
        let marker = pack().nest(&order, &req, &stop).unwrap();
        check_marker(&order, &marker, &Limits::default()).unwrap();
        assert!(marker.length <= length);
        length = marker.length;
        let mm = |t: f64| {
            let units = (t * 1000.).round();
            assert!((t * 1000. - units).abs() < 1e-7);
            units as i64
        };
        for p in marker.placed.iter().filter(|p| p.key.set % 2 == 1) {
            let key = Key {
                set: p.key.set + 1,
                ..p.key
            };
            let q = marker.placed.iter().find(|q| q.key == key).unwrap();
            assert_ne!(q.rot, p.rot);
            assert_eq!(mm(p.tx) + mm(q.tx), mm(length));
            assert_eq!(mm(p.ty) + mm(q.ty), mm(order.width));
            if mode == Mode::Set {
                assert_eq!(p.rot, Rot::R180);
            }
        }
        req.start = Some(marker.placed);
        req.seed = 2; // A warm set keeps its direction even with the opposite seed.
        req.seconds = 0.5;
    }
}

#[test]
fn symmetric_free() {
    check_symmetric(Mode::Free);
}

#[test]
fn symmetric_set() {
    check_symmetric(Mode::Set);
}

#[test]
fn symmetric_timeout_rebuilds_exchanged_even_copies_from_odd_poses() {
    let order = rectangles();
    let pose = |set, copy, tx| Placed {
        key: Key {
            set,
            piece: 0,
            copy,
        },
        rot: if set == 1 { Rot::R0 } else { Rot::R180 },
        tx,
        ty: if set == 1 { 0. } else { order.width },
        locked: false,
    };
    let req = NestRequest {
        ratio: vec![2],
        symmetric: true,
        seconds: 0.,
        start: Some(vec![
            pose(1, 0, 0.),
            pose(1, 1, 70.),
            pose(2, 0, 190.009),
            pose(2, 1, 260.),
        ]),
        ..request(Mode::Set)
    };
    assert!(req.use_symmetry(&order));
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    check_marker(&order, &marker, &Limits::default()).unwrap();
    assert_eq!(marker.length, 260.);
    assert!(marker.placed.contains(&pose(2, 0, 260.)));
    assert!(marker.placed.contains(&pose(2, 1, 190.)));
}

#[test]
fn symmetric_timeout_does_not_round_up_the_length() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    let odd = Placed {
        key: Key {
            set: 1,
            copy: 0,
            piece: 0,
        },
        rot: Rot::R0,
        tx: 0.,
        ty: 0.,
        locked: false,
    };
    let even = Placed {
        key: Key { set: 2, ..odd.key },
        rot: Rot::R180,
        tx: 130.0006,
        ty: order.width,
        ..odd
    };
    for start in [
        vec![odd, even],
        vec![
            Placed {
                key: odd.key,
                ..even
            },
            Placed {
                key: even.key,
                ..odd
            },
        ],
    ] {
        let req = NestRequest {
            ratio: vec![2],
            symmetric: true,
            seconds: 0.,
            start: Some(start),
            ..request(Mode::Free)
        };
        assert!(req.use_symmetry(&order));
        let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
        check_marker(&order, &marker, &Limits::default()).unwrap();
        assert_eq!(marker.length, 130.);
    }
}

/// Pairs within the tolerance whose exact image has another length, or leaves
/// the sheet after rounding: never longer than given, valid, and still paired.
#[test]
fn symmetric_start_stays_the_bound_and_paired() {
    let pair = |order: &Order, odd: [f64; 2], even: [f64; 2]| {
        let pose = |set, rot, [tx, ty]: [f64; 2]| Placed {
            key: Key {
                set,
                piece: 0,
                copy: 0,
            },
            rot,
            tx,
            ty,
            locked: false,
        };
        let start = vec![pose(1, Rot::R0, odd), pose(2, Rot::R180, even)];
        for seconds in [0., 0.2] {
            let req = NestRequest {
                ratio: vec![2],
                symmetric: true,
                seconds,
                start: Some(start.clone()),
                ..request(Mode::Set)
            };
            assert!(req.use_symmetry(order));
            let mut given = Marker {
                ratio: vec![2],
                mode: Mode::Set,
                length: 0.,
                placed: start.clone(),
            };
            hpfn_planner::measure_length(order, &mut given);
            check_marker(order, &given, &Limits::default()).unwrap();
            let marker = pack().nest(order, &req, &AtomicBool::new(false)).unwrap();
            check_marker(order, &marker, &Limits::default()).unwrap();
            assert!(marker.length <= given.length + 1e-6);
            let again = NestRequest {
                start: Some(marker.placed),
                ..req
            };
            assert!(again.use_symmetry(order));
        }
    };
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    pair(&order, [0.009, 0.], [130., 100.]);
    // The rebuilt partner would overlap by 0.004 mm: only the check stops it.
    pair(&order, [0.005, 0.], [120.006, 100.]);
    for v in &mut order.pieces[0].vertices {
        v[1] += 0.0006;
    }
    pair(&order, [0., -0.0006], [120., 100.0006]);
}

/// A shorter candidate can round over the edge of the sheet. A valid start
/// must then not turn into an error or a longer layout.
#[test]
fn given_layout_off_the_grid_never_ends_in_an_error() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    for v in &mut order.pieces[0].vertices {
        v[0] += 0.0006;
    }
    let start = vec![Placed {
        key: Key {
            set: 1,
            piece: 0,
            copy: 0,
        },
        rot: Rot::R0,
        tx: 1.,
        ty: 0.,
        locked: false,
    }];
    let req = NestRequest {
        start: Some(start),
        seconds: 0.3,
        ..request(Mode::One)
    };
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    check_marker(&order, &marker, &Limits::default()).unwrap();
    assert!(marker.length <= 61.0006 + 1e-9);
}

/// Neither a given layout nor its rebuilt pairs may leave without the check.
#[test]
fn invalid_start_is_never_returned() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    let pose = |set, rot, tx, ty| Placed {
        key: Key {
            set,
            piece: 0,
            copy: 0,
        },
        rot,
        tx,
        ty,
        locked: false,
    };
    for (symmetric, start) in [
        (
            false,
            vec![pose(1, Rot::R0, 0., 0.), pose(2, Rot::R0, 30., 0.)],
        ),
        (
            true,
            vec![pose(1, Rot::R0, 0., 0.), pose(2, Rot::R180, 90., 100.)],
        ),
    ] {
        for seconds in [0., 0.3] {
            let req = NestRequest {
                ratio: vec![2],
                symmetric,
                seconds,
                start: Some(start.clone()),
                ..request(Mode::Free)
            };
            assert_eq!(req.use_symmetry(&order), symmetric);
            if let Ok(m) = pack().nest(&order, &req, &AtomicBool::new(false)) {
                check_marker(&order, &m, &Limits::default()).unwrap();
            }
        }
    }
}

#[test]
fn pairs_as_high_as_a_sheet_finer_than_the_grid() {
    let mut order = rectangles();
    order.width = 80.0006;
    order.pieces[0].quantity = 1;
    // The lower grid line of the width suits the first outline, the upper one
    // the second.
    for shift in [0., 0.0006] {
        for v in &mut order.pieces[0].vertices {
            v[1] += shift;
        }
        for (symmetric, mode) in [(false, Mode::Free), (true, Mode::Free), (true, Mode::Set)] {
            for seed in 1..5 {
                let req = NestRequest {
                    ratio: vec![2],
                    symmetric,
                    seed,
                    seconds: 0.1,
                    max_len: Some(121.),
                    ..request(mode)
                };
                assert_eq!(req.use_symmetry(&order), symmetric);
                let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
                check_marker(&order, &marker, &Limits::default()).unwrap();
                assert!(marker.length < 122., "{}", marker.length);
            }
        }
    }
}

#[test]
fn absurd_start_ends_without_a_panic() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    for tx in [-1e308, 1e308] {
        let req = NestRequest {
            start: Some(vec![Placed {
                key: Key {
                    set: 1,
                    piece: 0,
                    copy: 0,
                },
                rot: Rot::R0,
                tx,
                ty: 0.,
                locked: false,
            }]),
            seconds: 0.2,
            ..request(Mode::One)
        };
        if let Ok(m) = pack().nest(&order, &req, &AtomicBool::new(false)) {
            check_marker(&order, &m, &Limits::default()).unwrap();
        }
    }
}

/// The largest marker the search takes: 400 pieces of a real order.
#[test]
fn largest_marker_stops_in_time() {
    let mut order = reference();
    // Two sets of 200 pieces each.
    order.pieces.retain(|p| p.size == 0);
    let n = order.pieces.len() as u32;
    for (i, p) in order.pieces.iter_mut().enumerate() {
        p.quantity = 200 / n + u32::from((i as u32) < 200 % n);
    }
    let mut ratio = vec![0; order.sizes.len()];
    ratio[0] = 2;
    for symmetric in [false, true] {
        let req = NestRequest {
            ratio: ratio.clone(),
            symmetric,
            seconds: 30.,
            ..request(Mode::Free)
        };
        for wait in [50, 400, 1500] {
            let stop = AtomicBool::new(false);
            std::thread::scope(|s| {
                let worker = s.spawn(|| pack().nest(&order, &req, &stop));
                std::thread::sleep(Duration::from_millis(wait));
                let begin = Instant::now();
                stop.store(true, Ordering::Release);
                let result = worker.join().unwrap();
                let late = begin.elapsed();
                match result {
                    Ok(m) => {
                        assert_eq!(m.placed.len(), 400);
                        check_marker(&order, &m, &Limits::default()).unwrap();
                    }
                    Err(e) => assert_eq!(e, NestError::Cancelled),
                }
                assert!(late < Duration::from_secs(1));
            });
        }
    }
}

#[test]
fn start_outside_the_sheet_is_repaired() {
    let mut order = rectangles();
    order.pieces[0].quantity = 1;
    let start = vec![Placed {
        key: Key {
            set: 1,
            piece: 0,
            copy: 0,
        },
        rot: Rot::R0,
        tx: -60.,
        ty: 0.,
        locked: false,
    }];
    let req = NestRequest {
        start: Some(start),
        ..request(Mode::One)
    };
    let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
    check_marker(&order, &marker, &Limits::default()).unwrap();
    assert!(marker.length < 62., "{}", marker.length);
}

#[test]
fn rounding_down_does_not_cost_length() {
    let mut order = rectangles();
    order.width = 80.0006;
    order.pieces[0].quantity = 1;
    for seed in 1..9 {
        let req = NestRequest {
            max_len: Some(60.),
            seconds: 0.1,
            seed,
            ..request(Mode::One)
        };
        let marker = pack().nest(&order, &req, &AtomicBool::new(false)).unwrap();
        check_marker(&order, &marker, &Limits::default()).unwrap();
    }
}
