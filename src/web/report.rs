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
 svg{display:block;height:46mm;max-width:100%;border:1px solid #728596}polygon{stroke:#172734;stroke-width:.6px;vector-effect:non-scaling-stroke}.marks{display:flex;flex-wrap:wrap;gap:3mm 5mm}figure{margin:0;max-width:100%;break-inside:avoid}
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
        c.name(),
        o.width,
        limit(l.max_plies),
        limit(l.max_sets),
        limit(l.table_len)
    )
    .unwrap();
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
    h.push_str("</tr></tfoot></table><div class=\"marks\">");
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
            write!(h, "<polygon fill=\"{}\" points=\"", colour(item.size)).unwrap();
            for &[x, y] in &item.vertices {
                write!(h, "{},{} ", p.tx + sign * x, p.ty + sign * y).unwrap()
            }
            write!(
                h,
                "\"><title>{} · {}</title></polygon>",
                sizes[item.size],
                escape(&item.id)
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
