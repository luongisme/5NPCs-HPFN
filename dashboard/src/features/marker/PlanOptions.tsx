import { useState } from "react"
import type { Key, Marker, OptionDetail, PlanRow, ServerOrder } from "../../lib/api"
import { place, pieceIndex, pieceKey } from "../../lib/geometry"
import { approvedPlan, choosePlan } from "./chosen"
import { Cloth, EndLine } from "./Cloth"
import { sizeColors } from "./colors"
import { cm, meters, num, percent, ratioText } from "./format"
import { outline } from "./geometry"
import { markerHash, orderId } from "./place"
import { directions } from "./presets"
import { validOption, type CostPlan } from "./savedPlans"
import { modes } from "./store"
import { Button, primaryLink } from "./ui"
import "./economics.css"

const keys: Key[] = ["A", "B", "C"]
const select = "min-h-10 w-full min-w-0 max-w-full rounded border border-control bg-surface px-2"
type Props = { code: string; plan: CostPlan }

export function PlanNotice({ code, plan }: Props) {
  const { order, loading, error, missingApproval, differs, row } = plan
  const href = markerHash(orderId(code), { step: "order" })
  return <>
    {missingApproval && <p role="status" className="text-warn">Bản đã duyệt không còn trên máy chủ</p>}
    {loading ? <p role="status">Đang tải kế hoạch…</p> : error ? <p role="alert">{error}</p> : !row ?
      <section className="page-card" role="status">
        <p className="mb-3">Đơn này chưa có kế hoạch đã lưu. Hãy lập kế hoạch cắt trước.</p>
        <a className={primaryLink} href={href}>Mở đơn hàng</a>
      </section> : differs && order && <p className="rounded bg-warn-soft px-3 py-2 text-warn">
        Kết quả này của đơn {num(order.order.reduce((n, r) => n + r.quantity, 0))} sản phẩm, khổ {cm(order.width, order.width % 10 ? 1 : 0)} cm. Đơn đang mở đã đổi, hãy chạy lại để có số mới.{" "}
        <a className="font-semibold underline" href={href}>Mở đơn hàng</a>
      </p>}
  </>
}

export function selectRun(code: string, row: PlanRow) {
  const approved = approvedPlan(code)
  const option = approved?.planId === row.plan_id ? approved.option : row.best
  if (option) choosePlan(code, { planId: row.plan_id, option })
}

export function RunSelect({ code, plan, label }: Props & { label: string }) {
  const { rows, row } = plan
  const newest = rows.reduce((a, b) => Date.parse(a.created) >= Date.parse(b.created) ? a : b)
  return <label className="run-card grid min-w-0 grid-cols-1 gap-1 font-semibold">{label}
    <select className={select} value={row?.plan_id} onChange={e => selectRun(code, rows[e.target.selectedIndex])}>
      {rows.map(r => <option key={r.plan_id} value={r.plan_id}>
        {[directions[modes.indexOf(r.mode)].name, num(r.max_minutes) + " phút", r.efficiency != null && percent(r.efficiency),
          new Date(r.created).toLocaleString("vi-VN"), r === newest && "mới nhất", r === rows[0] && "Nên chọn"].filter(Boolean).join(" · ")}
      </option>)}
    </select>
  </label>
}

export function MarkerDrawing({ detail, order, fixed }: { detail: OptionDetail; order: ServerOrder; fixed?: Marker }) {
  const [index, setIndex] = useState(0)
  const marker = fixed ?? detail.markers[index] ?? detail.markers[0]
  if (!marker) return null
  const width = detail.width, length = marker.length_m * 1000, shapes = pieceIndex(order.pieces)
  return <div className="run-card">
    {!fixed && <select aria-label={"Sơ đồ phương án " + detail.key} className={select} value={index} onChange={e => setIndex(+e.target.value)}>
      {detail.markers.map((m, i) => <option key={m.marker_id} value={i}>
        Sơ đồ {m.marker_id} · {ratioText(Object.fromEntries(m.ratio.map(r => [r.size, r.sets])))}
      </option>)}
    </select>}
    <svg role="img" aria-label={"Phương án " + detail.key + ", dài " + meters(length) + " m"}
      viewBox={`-30 -100 ${length + 200} ${width + 150}`} className="block h-auto w-full">
      <Cloth cloth={length + 160} width={width} end={length} step={500} />
      <g transform={`translate(0 ${width}) scale(1 -1)`} pointerEvents="none">
        {marker.placements.map((p, i) => {
          const piece = shapes.get(pieceKey(p.size, p.piece_id)), colors = sizeColors[p.size]
          return piece && <path key={i} d={outline(place(piece.vertices, p))} fill={colors.fill} stroke={colors.line} />
        })}
      </g>
      <EndLine length={length} width={width} />
    </svg>
  </div>
}

function optionLabel(plan: CostPlan, key: Key) {
  const item = plan.status?.options.find(o => o.key === key)
  if (!item) return "Không có"
  if (!item.valid) return "Không hợp lệ"
  return plan.errors?.[key]
}

function Pick({ code, plan, id, compact }: Props & { id: Key; compact?: boolean }) {
  const disabled = !plan.details?.[id] || !!optionLabel(plan, id)
  const selected = plan.option === id
  return <Button disabled={disabled} aria-pressed={selected} kind={selected ? "primary" : "plain"}
    aria-label={"Chọn phương án " + id} onClick={() => choosePlan(code, { planId: plan.row!.plan_id, option: id })}>
    {compact ? id : selected ? "Đã chọn" : "Chọn"}
  </Button>
}

export function CostOptions(props: Props) {
  return <section className="page-card flex flex-wrap items-end gap-4">
    <div className="min-w-0 flex-[1_1_340px]"><RunSelect {...props} label="Tính cho lần chạy" /></div>
    <div role="group" aria-label="Phương án" className="flex flex-wrap items-center gap-2">
      <strong>Phương án</strong>{keys.map(id => <Pick key={id} {...props} id={id} compact />)}
    </div>
  </section>
}

type Metric = { label: string; values: (d: OptionDetail) => [string, number][]; format: (n: number) => string; high?: boolean; compare?: boolean }
const metres = (n: number) => num(n, 3) + " m"
const measures: Metric[] = [
  { label: "Số sơ đồ", values: d => [["", d.metrics.markers]], format: num },
  { label: "Số bàn trải", values: d => [["", d.metrics.spreads]], format: num },
  { label: "Dài từng sơ đồ", values: d => d.markers.map(m => ["Sơ đồ " + m.marker_id, m.length_m]), format: metres, compare: false },
  { label: "Hiệu suất", values: d => [["", d.metrics.efficiency]], format: percent, high: true },
  { label: "Tổng vải", values: d => [["", d.metrics.total_m]], format: metres },
  { label: "Định mức (m/sp)", values: d => [["Bình quân", d.metrics.avg_m],
    ...d.metrics.per_size_m.map(({ size, m }): [string, number] => [size, m])], format: n => num(n, 3) },
  { label: "Vải thừa", values: d => [["", d.metrics.waste_m]], format: metres },
  { label: "Thời gian xử lý (phút)", values: d => [["", d.metrics.minutes]], format: n => num(n, 2) },
]

export function PlanOptions({ code, plan }: Props) {
  const { details, status, order, option } = plan
  if (!details || !status || !order) return null
  const best = validOption(status, status.best) && details[status.best]
  const c = status.options.find(o => o.key === "C")
  const valid = status.options.filter(o => o.valid)
  const others = valid.filter(o => o.key !== status.best).map(o => details[o.key])
  const reason = best && others.length && others.every(d => d && best.metrics.total_m != null && d.metrics.total_m > best.metrics.total_m)
    ? "ít vải nhất" : best && others.length && others.every(d => d && d.metrics.efficiency != null && d.metrics.efficiency < best.metrics.efficiency)
    ? "hiệu suất cao nhất" : ""
  const highlight = (id: Key) => option === id ? "bg-panel" : ""
  return <div className="overflow-x-auto">
    <table className="data-table plan-options">
      <thead><tr><th scope="col">Chỉ số</th>{keys.map(id => <th scope="col" key={id} className={highlight(id)}>
        <div className="mb-2 text-base font-semibold text-ink">Phương án {id}</div>
        {id === "C" && c && <p>{c.valid && c.reference === true ? "Ghép tay" : c.name}</p>}
        {optionLabel(plan, id) ? <p className="mb-2 text-warn">{optionLabel(plan, id)}</p>
          : id === status.best && <p className="mb-2 font-semibold text-good">Nên chọn{reason && " · " + reason}</p>}
        <Pick code={code} plan={plan} id={id} />
      </th>)}</tr></thead>
      <tbody>{measures.map(({ label, values, format, high, compare = true }) => {
        const bestValues = new Map<string, number>()
        if (compare) for (const key of keys) {
          const detail = details[key]
          if (!detail || !validOption(status, key)) continue
          for (const [name, n] of values(detail)) {
            if (!Number.isFinite(n)) continue
            const prev = bestValues.get(name)
            if (prev == null || (high ? n > prev : n < prev)) bestValues.set(name, n)
          }
        }
        return <tr key={label}><th scope="row">{label}</th>
          {keys.map(key => <td key={key} className={highlight(key)}>
            {details[key] && values(details[key]).map(([name, n]) => <div key={name}>
              {name && <span className="mr-2 text-muted">{name}</span>}
              {!Number.isFinite(n) ? "Thiếu" : validOption(status, key) && n === bestValues.get(name)
                ? <strong>{format(n)}</strong> : format(n)}
            </div>)}
          </td>)}
        </tr>
      })}
      <tr><th scope="row">Hình sơ đồ</th>{keys.map(id => <td key={id} className={highlight(id)}>
        {details[id] && <MarkerDrawing detail={details[id]} order={order} />}
      </td>)}</tr></tbody>
    </table>
  </div>
}
