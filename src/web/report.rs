use super::{jobs::View, store::Choice};
use hpfn_planner::{Rot, metrics};
use std::fmt::Write;

fn escape(s: &str) -> String {
    s.replace('&', "&amp;")
        .replace('<', "&lt;")
        .replace('>', "&gt;")
        .replace('"', "&quot;")
        .replace('\'', "&#39;")
}
fn colour(size: usize) -> String {
    format!("hsl({} 62% 55%)", (size * 137) % 360)
}
pub(super) fn render(v: &View, c: &Choice) -> String {
    let o = &v.order;
    let s = &v.snap;
    let m = metrics(o, &c.plan, v.elapsed / 60.);
    let mode = super::mode_label(s.settings.mode);
    let title = escape(v.meta.order_name.as_deref().unwrap_or(&v.order_key));
    let sizes: Vec<_> = o.sizes.iter().map(|x| escape(x)).collect();
    let mut h = String::from(
        r#"<!doctype html><html lang="vi"><meta charset="utf-8"><title>Bảng tác nghiệp cắt · "#,
    );
    h.push_str(&title);
    h.push_str(r#"</title>
 <style>
 @page{size:A4 portrait;margin:10mm}
 *{box-sizing:border-box}body{margin:0;color:#102739;font:10pt/1.3 Arial,sans-serif}
 main{width:190mm;margin:auto;display:flow-root;overflow-wrap:anywhere}h1,h2,p{margin:2mm 0}h1{font-size:16pt}h2{font-size:13pt}
 table{border-collapse:collapse;width:100%;font-size:9pt}th,td{border:1px solid #728596;padding:1mm;text-align:center}
 svg{display:block;height:46mm;max-width:100%;border:1px solid #728596}polygon{stroke:#172734;stroke-width:.6px;vector-effect:non-scaling-stroke}.r180{fill-opacity:.4}.dir{fill:none;stroke:#172734;stroke-width:1px;vector-effect:non-scaling-stroke}.marks{display:flex;flex-wrap:wrap;gap:3mm 5mm}figure{margin:0;max-width:100%;break-inside:avoid}
 b{print-color-adjust:exact} @media print{body{width:190mm;height:276mm;overflow:hidden}}
 </style><body><main>"#,
    );
    let l = s.proposed();
    fn limit(value: Option<impl std::fmt::Display>) -> String {
        value.map_or_else(|| "—".into(), |n| n.to_string())
    }
    writeln!(
        h,
        "<h1>Đơn {} · Phương án {} – {}</h1><p>{mode} · Khổ {} mm · \
         Giới hạn (kể cả đề xuất) {} lớp, {} bộ, bàn {} mm</p>",
        title,
        c.key,
        c.name(&s.options),
        o.width,
        limit(l.max_plies),
        limit(l.max_sets),
        limit(l.table_len)
    )
    .unwrap();
    let (_, warnings) = hpfn_planner::parse_order(&s.raw).expect("validated plan order");
    for warning in warnings {
        if matches!(warning, hpfn_planner::Warning::Estimated(_)) {
            writeln!(
                h,
                "<p><strong>{}</strong></p>",
                escape(&warning.to_string())
            )
            .unwrap();
        }
    }
    writeln!(
        h,
        "<p>{} sơ đồ · {} bàn trải · Tổng vải {:.3} m · Hiệu suất {:.2}% · \
         Trung bình {:.3} m/sản phẩm · Hao hụt {:.3} m · Thời gian {:.3} phút</p>\
         <p>Chú giải và định mức từng cỡ (m/sản phẩm) ",
        m.marker_count,
        m.spread_count,
        m.fabric_m,
        m.overall_efficiency_pct,
        m.average_m,
        m.waste_m,
        m.minutes
    )
    .unwrap();
    for (i, size) in sizes.iter().enumerate() {
        write!(
            h,
            "<b style=\"color:{}\">■</b> {size} {:.3} &nbsp; ",
            colour(i),
            m.consumption_by_size_m[i]
        )
        .unwrap()
    }
    h.push_str("</p><h2>Bảng tác nghiệp cắt</h2><table><thead><tr><th>Sơ đồ</th>");
    for s in &sizes {
        write!(h, "<th>Bộ {s}</th>").unwrap()
    }
    h.push_str("<th>Dài (m)</th><th>Số lớp mỗi bàn</th>");
    for s in &sizes {
        write!(h, "<th>Sản phẩm {s}</th>").unwrap()
    }
    h.push_str("</tr></thead><tbody>");
    let mut totals = vec![0u128; sizes.len()];
    for (i, line) in c.plan.lines.iter().enumerate() {
        write!(h, "<tr><td>{}</td>", i + 1).unwrap();
        for n in &line.marker.ratio {
            write!(h, "<td>{n}</td>").unwrap()
        }
        let plies: Vec<_> = line
            .spreads
            .iter()
            .map(|n| {
                if *n <= 2 {
                    format!("{n} (bàn lẻ)")
                } else {
                    n.to_string()
                }
            })
            .collect();
        write!(
            h,
            "<td>{:.3}</td><td>{}</td>",
            m.lengths_m[i],
            plies.join(", ")
        )
        .unwrap();
        let layers: u128 = line.spreads.iter().copied().map(u128::from).sum();
        for (t, &n) in totals.iter_mut().zip(&line.marker.ratio) {
            let count = u128::from(n) * layers;
            *t += count;
            write!(h, "<td>{count}</td>").unwrap()
        }
        h.push_str("</tr>")
    }
    write!(
        h,
        "</tbody><tfoot><tr><th colspan=\"{}\">Tổng cắt / số đặt</th>",
        sizes.len() + 3
    )
    .unwrap();
    for (total, demand) in totals.iter().zip(&o.demand) {
        write!(h, "<th>{total} / {demand}</th>").unwrap()
    }
    h.push_str("</tr></tfoot></table><p>Màu đậm, mũi tên →: giữ nguyên (0°). Màu nhạt, mũi tên ←: xoay 180°.</p><p>Kế hoạch do thuật toán tối ưu lập. Người phụ trách cần kiểm tra trước khi cắt.</p><div class=\"marks\">");
    let arrows: Vec<_> = o.pieces.iter().map(|p| arrow(&p.vertices)).collect();
    for (i, line) in c.plan.lines.iter().enumerate() {
        let mark = &line.marker;
        let mix = (mark.ratio.iter().zip(&sizes))
            .filter(|(n, _)| **n > 0)
            .map(|(n, size)| format!("{n}{size}"))
            .collect::<Vec<_>>()
            .join(" + ");
        write!(
            h,
            "<figure><figcaption>Sơ đồ {} · {mix} · {:.3} m · {:.2}%</figcaption>\
             <svg viewBox=\"0 0 {} {}\"><g transform=\"translate(0 {}) scale(1 -1)\">",
            i + 1,
            mark.length / 1000.,
            m.efficiencies_pct[i],
            mark.length,
            o.width,
            o.width
        )
        .unwrap();
        for p in &mark.placed {
            let item = &o.pieces[p.key.piece];
            let sign = if p.rot == Rot::R0 { 1. } else { -1. };
            // The shade tells the direction of every piece; the arrow repeats
            // it where the piece has room for one.
            let class = if p.rot == Rot::R0 { "r0" } else { "r180" };
            write!(
                h,
                "<polygon class=\"{class}\" fill=\"{}\" points=\"",
                colour(item.size)
            )
            .unwrap();
            for &[x, y] in &item.vertices {
                write!(h, "{},{} ", p.tx + sign * x, p.ty + sign * y).unwrap()
            }
            write!(
                h,
                "\"><title>{} · {} · {}°</title></polygon>",
                sizes[item.size],
                escape(&item.id),
                if p.rot == Rot::R0 { 0 } else { 180 }
            )
            .unwrap();
            // The arrow points along the roll at 0° and back at 180°.
            let ([x, y], half) = arrows[p.key.piece];
            if half < ARROW_MIN {
                continue;
            }
            let at = [p.tx + sign * x, p.ty + sign * y];
            write!(
                h,
                "<path class=\"dir\" d=\"M{:.1} {:.1}h{:.1}m{:.1} {:.1}l{:.1} {:.1}l{:.1} {:.1}\"/>",
                at[0] - sign * half,
                at[1],
                2. * sign * half,
                -sign * half / 2.,
                half / 2.,
                sign * half / 2.,
                -half / 2.,
                -sign * half / 2.,
                -half / 2.
            )
            .unwrap();
        }
        h.push_str("</g></svg></figure>");
    }
    h.push_str(r#"</div></main><script>
 const page=document.querySelector('main');
 function fit(){
   page.style.zoom=1;
   page.style.zoom=Math.min(1,page.offsetWidth/page.scrollWidth,275/190*page.offsetWidth/page.scrollHeight)
 }
 fit();window.addEventListener('beforeprint',fit);
 </script></body></html>"#);
    h
}

/// Below this half length in mm an arrow is only a dot at the drawn scale.
const ARROW_MIN: f64 = 8.;

/// Centre and half length of a direction arrow that lies on the piece. The
/// arrow is as high as it is half long.
fn arrow(v: &[[f64; 2]]) -> ([f64; 2], f64) {
    let spans = |y: f64| {
        let mut xs: Vec<_> = v
            .iter()
            .zip(v.iter().cycle().skip(1))
            .filter(|(a, b)| (a[1] <= y) != (b[1] <= y))
            .map(|(a, b)| a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]))
            .collect();
        xs.sort_by(f64::total_cmp);
        xs
    };
    let (lo, hi) = v
        .iter()
        .fold((f64::INFINITY, f64::NEG_INFINITY), |(l, h), p| {
            (l.min(p[1]), h.max(p[1]))
        });
    let mut best = ([v[0][0], v[0][1]], 0_f64);
    // From the middle outwards: big pieces keep the arrow in the middle.
    for k in [8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15] {
        let y = lo + (hi - lo) * f64::from(k) / 16.;
        for s in spans(y).chunks_exact(2) {
            let x = (s[0] + s[1]) / 2.;
            let mut half = 0.3 * (s[1] - s[0]).min(hi - lo).min(150.);
            let fits = |half: f64| {
                // The middle is inside, so the box of the arrow is inside
                // when no edge enters it. Clip each edge to the box, with
                // room for the four numbers the drawing rounds to 0.1 mm.
                v.iter().zip(v.iter().cycle().skip(1)).all(|(a, b)| {
                    let (mut from, mut to) = (0_f64, 1_f64);
                    for (p, q, c, r) in [
                        (a[0], b[0], x, half + 0.2),
                        (a[1], b[1], y, half / 2. + 0.2),
                    ] {
                        let (s, t) = ((c - r - p) / (q - p), (c + r - p) / (q - p));
                        if p != q {
                            from = from.max(s.min(t));
                            to = to.min(s.max(t));
                        } else if (p - c).abs() >= r {
                            return true;
                        }
                    }
                    from >= to
                })
            };
            while half > best.1.max(0.01) && !fits(half) {
                half *= 0.8;
            }
            if half > best.1.max(0.01) {
                best = ([x, y], half);
            }
        }
    }
    best
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn arrows_lie_on_triangles_and_concave_pieces() {
        let shapes: [&[[f64; 2]]; 6] = [
            &[[0., 0.], [100., 0.], [0., 100.]],
            // A U whose bounding box centre is empty.
            &[
                [0., 0.],
                [100., 0.],
                [100., 100.],
                [80., 100.],
                [80., 20.],
                [20., 20.],
                [20., 100.],
                [0., 100.],
            ],
            &[[0., 0.], [90., 80.], [100., 100.], [10., 20.]],
            &[[0., 0.], [900., 0.], [900., 400.], [0., 400.]],
            // A narrow notch from the right edge.
            &[
                [0., 0.],
                [100., 0.],
                [100., 51.],
                [70., 51.],
                [70., 53.],
                [100., 53.],
                [100., 100.],
                [0., 100.],
            ],
            // Rounding to 0.1 mm once pushed the head into this notch.
            &[
                [0., 0.],
                [100.4, 0.],
                [100.4, 65.33],
                [60., 65.33],
                [60., 75.],
                [100.4, 75.],
                [100.4, 100.52],
                [0., 100.52],
            ],
        ];
        for v in shapes {
            let inside = |x: f64, y: f64| {
                v.iter()
                    .zip(v.iter().cycle().skip(1))
                    .fold(false, |on, (a, b)| {
                        let cut = (a[1] <= y) != (b[1] <= y)
                            && x < a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]);
                        on ^ cut
                    })
            };
            let ([x, y], h) = arrow(v);
            assert!(h > 2.5, "{v:?} {h}");
            // The drawing rounds up to four numbers to 0.1 mm.
            let [rx, ry] = [h + 0.199, h / 2. + 0.199];
            for i in -20..=20 {
                for j in -20..=20 {
                    let (dx, dy) = (rx * f64::from(i) / 20., ry * f64::from(j) / 20.);
                    assert!(inside(x + dx, y + dy), "{v:?} {x} {y} {h}");
                }
            }
        }
        assert_eq!(arrow(shapes[3]), ([450., 200.], 45.));
    }
}
