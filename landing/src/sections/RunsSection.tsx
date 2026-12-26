import { useState } from "react"
import raw from "../runs.json?raw"
import { num, type Pose, type Shape } from "../lib/data.ts"
import { SectionHeading } from "../components/SectionHeading.tsx"
import { MarkerSvg } from "../components/MarkerSvg.tsx"

type PlanRun = {
  order: string
  mode: "free" | "set" | "one"
  width: number
  efficiency: number
  /** Metres for the whole order. */
  total: number
  markers: number
  seconds: number
  minutes: number
  products: number
  /** The marker that uses the most fabric. */
  marker: { ratio: string; length: number; efficiency: number; s: Shape[]; p: Pose[] }
}

const { date, runs } = JSON.parse(raw) as { date: string; runs: PlanRun[] }
const orders = [...new Set(runs.map((r) => r.order))]
const directions = { free: "Hai chiều", set: "Một chiều theo bó", one: "Một chiều cả sơ đồ" }

export function RunsSection() {
  const [order, setOrder] = useState(orders[0])
  const shown = runs.filter((r) => r.order === order)
  const longest = Math.max(...shown.map((r) => r.marker.length))
  const { products, width, minutes } = shown[0]

  return (
    <section id="lan-chay" className="section-pad bg-white">
      <div className="container-site">
        <SectionHeading
          title="Kết quả từng lần chạy"
          lead={`Mỗi đơn chạy ba lần, mỗi lần một chiều vải, ngày ${date.split("-").reverse().join("/")}. Giới hạn 80 lớp và bàn dài 8 m. Phương án tốt nhất của mỗi lần đã được một chương trình riêng kiểm lại theo đề.`}
        />

        <div role="group" aria-label="Chọn đơn hàng" className="mt-8 flex flex-wrap gap-2">
          {orders.map((name) => (
            <button
              key={name}
              type="button"
              aria-pressed={name === order}
              onClick={() => setOrder(name)}
              className={`min-h-[44px] px-4 rounded-[5px] border font-head font-bold text-[16px] cursor-pointer ${
                name === order ? "bg-navy-950 border-navy-950 text-white" : "bg-white border-line text-navy-950"
              }`}
            >
              {name}
            </button>
          ))}
        </div>
        <p className="mt-4 text-[16px] text-ink-soft">
          {`Đơn ${order}: ${num(products)} sản phẩm, khổ vải ${num(width / 10)} cm. Hình là sơ đồ dùng nhiều vải nhất. Mỗi lần đặt chạy ${num(minutes)} phút, nên chiều vải thoáng hơn chưa chắc đã ra kết quả tốt hơn.`}
        </p>

        <div className="mt-6 grid grid-cols-1 lg:grid-cols-3 gap-6">
          {shown.map((r) => (
            <article key={r.mode} className="min-w-0 border border-line rounded-[5px] p-4 md:p-5">
              <h3 className="font-head font-bold text-[20px] text-navy-950">{directions[r.mode]}</h3>
              <div className="mt-3">
                <MarkerSvg
                  id={`lan-chay-${r.order}-${r.mode}`}
                  title={`Sơ đồ ${r.marker.ratio} của đơn ${r.order}, ${directions[r.mode].toLowerCase()}`}
                  shapes={r.marker.s}
                  poses={r.marker.p}
                  clothWidth={r.width}
                  length={r.marker.length}
                  viewLength={longest}
                />
              </div>
              <p className="mt-2 text-[14px] text-ink-soft tabular">
                {`Ghép ${r.marker.ratio}, dài ${num(r.marker.length / 1000, 2)} m, hiệu suất ${num(r.marker.efficiency, 1)}%`}
              </p>
              <dl className="mt-4 divide-y divide-line border-t border-line text-[16px] tabular">
                {[
                  ["Hiệu suất cả đơn", `${num(r.efficiency, 2)}%`],
                  ["Tổng chiều dài vải", `${num(r.total, 1)} m`],
                  ["Số sơ đồ", num(r.markers)],
                  ["Thời gian chạy", `${num(r.seconds)} giây`],
                ].map(([label, value]) => (
                  <div key={label} className="flex justify-between gap-4 py-2.5">
                    <dt className="text-ink-soft">{label}</dt>
                    <dd className="font-bold text-navy-950">{value}</dd>
                  </div>
                ))}
              </dl>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
