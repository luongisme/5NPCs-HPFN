import { useMemo, useState, type ReactNode } from "react"
import { Button, Dialog, Row } from "./ui"
import { planNames, sizeAreas, splitPlies, type Metrics, type PlanKey } from "./cutplan"
import { num, percent, ratioText } from "./format"
import { setsPerPly, type Settings } from "./layout"
import { sizes } from "../../lib/plan"
import { orderOf } from "../../demo/orders"
import { sizeColors } from "./colors"
import { activeMarker, choosePlan, isOriginalOrder, openMarker, planMetrics, planSheets, useEditor } from "./store"

const keys = Object.keys(planNames) as PlanKey[]

/** Hai phương án cắt cho cả đơn; bấm một bàn trải để mở sơ đồ của bàn đó. */
export function CutPlans() {
  const { code, settings } = useEditor(activeMarker), markers = useEditor(s => s.markers), plan = useEditor(s => s.plan)
  const [details, setDetails] = useState(false)
  const { cutting, ordered, width } = orderOf(code), colors = useEditor(s => s.colors[code])
  if (!cutting) return <p className="mt-2 text-muted">Mã hàng này chưa có phương án ghi sẵn.</p>
  const changed = !isOriginalOrder(code, colors) ? ["số lượng", "bước Đơn, rập, vải"]
    : settings.width !== width || settings.direction ? ["khổ và chiều vải", "bước Đơn, rập, vải"]
      : settings.margin || settings.gap ? ["biên và khoảng cách", "tab Vải của chế độ 2D"] : null
  if (changed) return <p className="mt-2 text-muted">Chưa có phương án ghi sẵn cho {changed[0]} này. Đổi lại ở {changed[1]} để xem.</p>
  const metrics = Object.fromEntries(keys.map(key => [key, planMetrics(markers, code, key, settings)])) as Record<PlanKey, Metrics>
  const now = metrics[plan]
  return <>
    <div className="flex flex-col gap-2 pt-0.5">
      {keys.map(key => <button key={key} type="button" aria-pressed={key === plan} onClick={() => choosePlan(key)}
        className="flex min-h-11 items-center justify-between gap-2 rounded border border-line bg-surface px-2.5 text-left hover:border-control aria-pressed:border-accent aria-pressed:bg-accent-soft">
        <strong className="text-sm">{planNames[key]}</strong>
        <span className="text-xs text-muted">{metrics[key].sheets} sơ đồ, {metrics[key].tables} bàn</span>
      </button>)}
    </div>
    <div>
      <Row label="Hiệu suất">{percent(now.efficiency)}</Row>
      <Row label="Vải thừa">{num(now.waste, 1)} m</Row>
      <Row label="Đủ đơn">{num(now.sets)}/{num(setsPerPly(ordered))} sp</Row>
      <Row label="Thời gian xử lý">{cutting.seconds} giây</Row>
    </div>
    <div>
      <strong className="text-xs">Bàn trải, cao theo số lớp</strong>
      <Spreads code={code} settings={settings} />
    </div>
    <Button onClick={() => setDetails(true)}>Chi tiết các phương án</Button>
    {details && <Details code={code} metrics={metrics} onClose={() => setDetails(false)} />}
  </>
}

/** Mỗi cột là một bàn: rộng theo chiều dài sơ đồ, cao theo số lớp, dải màu theo diện tích từng cỡ. */
function Spreads({ code, settings }: { code: string; settings: Settings }) {
  const order = orderOf(code), areas = useMemo(() => sizeAreas(order.pieces), [order])
  const markers = useEditor(s => s.markers), plan = useEditor(s => s.plan), id = useEditor(s => s.id), table = useEditor(s => s.table)
  const columns = planSheets(markers, code, plan).flatMap(sheet =>
    splitPlies(sheet.plies, settings.maxPlies).map((plies, index) => ({ ...sheet, plies, index })))
  const width = 236, height = 78, gap = 5, top = 16
  const scale = (width - 2 - gap * (columns.length - 1)) / columns.reduce((sum, c) => sum + c.length, 0)
  const tallest = Math.max(...columns.map(c => c.plies))
  let x = 1
  return <svg viewBox={`0 0 ${width} ${top + height + 18}`} role="group" aria-label="Các bàn trải, cao theo số lớp" className="block w-full">
    {columns.map(({ marker, ratio, plies, length, index }, n) => {
      const w = length * scale, h = height * plies / tallest, y = top + height - h, left = x, current = marker === id && index === table
      x += w + gap
      let band = left
      const open = () => openMarker(marker, index)
      return <g key={n} role="button" tabIndex={0} aria-current={current || undefined} aria-label={`Bàn ${n + 1}, ${plies} lớp`}
        onClick={open} onKeyDown={e => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open() } }}
        className="group cursor-pointer focus-visible:outline-none">
        <title>{`Bàn ${n + 1}, ${plies} lớp, ${ratioText(ratio)}`}</title>
        <rect x={left} y={y} width={w} height={h} fill="var(--color-line)" />
        {sizes.map(size => {
          const part = areas[size] * ratio[size] / order.width * scale, start = band
          band += part
          return part > 0 && <rect key={size} x={start} y={y} width={part} height={h} fill={sizeColors[size].fill} />
        })}
        <rect x={left} y={y} width={w} height={h} fill="none" className={current ? "stroke-accent stroke-[2.4]"
          : "stroke-control stroke-1 group-hover:stroke-accent group-focus-visible:stroke-accent group-focus-visible:stroke-2"} />
        <text x={left + w / 2} y={y - 4} textAnchor="middle" fontSize={10.5} fill="var(--color-muted)">{plies}</text>
        <text x={left + w / 2} y={top + height + 13} textAnchor="middle" fontSize={11} fontWeight={600} fill="var(--color-ink)">{n + 1}</text>
      </g>
    })}
  </svg>
}

function Details({ code, metrics, onClose }: { code: string; metrics: Record<PlanKey, Metrics>; onClose: () => void }) {
  const markers = useEditor(s => s.markers)
  const rows: [string, (m: Metrics, key: PlanKey) => ReactNode][] = [
    ["Tổng vải, gồm đầu bàn", m => `${num(m.spread, 1)} m`],
    ["Hiệu suất", m => percent(m.efficiency)],
    ["Vải thừa", m => `${num(m.waste, 1)} m`],
    ["Định mức bình quân", m => `${num(m.perSet, 3)} m/sp`],
    ...sizes.filter(size => metrics.A.perSize[size]).map((size): (typeof rows)[number] =>
      [`Định mức cỡ ${size}`, m => `${num(m.perSize[size]!, 3)} m/sp`]),
    ["Số sơ đồ", m => m.sheets],
    ["Số bàn cắt", m => m.tables],
    ["Tổng số lớp", m => num(m.plies)],
    ["Cỡ ghép và số lớp", (_, key) => planSheets(markers, code, key).map(s =>
      <div key={s.marker} className="whitespace-nowrap">{ratioText(s.ratio)}: {s.plies}</div>)],
    ["Thời gian xử lý", () => `${orderOf(code).cutting!.seconds} giây`],
  ]
  return <Dialog title="Chi tiết các phương án" onClose={onClose}>
    <div className="overflow-x-auto">
      <table className="data-table table-fixed">
        <thead><tr><th scope="col">Chỉ số</th>{keys.map(key => <th key={key} scope="col">{planNames[key]}</th>)}</tr></thead>
        <tbody>{rows.map(([label, show]) => <tr key={label}><th scope="row">{label}</th>{keys.map(key => <td key={key}>{show(metrics[key], key)}</td>)}</tr>)}</tbody>
      </table>
    </div>
  </Dialog>
}
