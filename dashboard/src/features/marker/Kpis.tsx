import type { ReactNode } from "react"
import { MarkerGain } from "./Gain"
import { appliedEfficiency } from "./motion"
import { cm, meters, num, percent } from "./format"
import { efficiencyOf, problemCount, setsPerPly, usableWidth, type Problems } from "./layout"
import { pieces } from "../../demo/orders"
import { activeMarker, isStale, markerLength, savedPicture, tablesOf, useEditor } from "./store"

export function Kpis({ problems }: { problems: Problems }) {
  const marker = useEditor(activeMarker), { items, settings, ratio, plies } = marker
  const current = savedPicture(marker)
  // Số liệu của bản đã chạy đi cùng khổ vải của chính bản đó.
  const old = current && isStale(marker, current)
  const width = usableWidth(current ? current.settings : settings), length = markerLength(marker), sets = setsPerPly(ratio)
  const engine = appliedEfficiency.get(items)
  const efficiency = current && current.kind === "hand" ? current.efficiency
    : engine?.width === width ? engine.value : (current ? current.efficiency : efficiencyOf(pieces, items, length, width))
  const placed = items.filter(i => i.placed).length, full = placed === items.length, bad = problemCount(problems)
  return <section aria-label="Chỉ số sơ đồ" className="flex min-h-15 shrink-0 flex-wrap gap-x-8.5 gap-y-1 bg-bar px-4 py-1.5 text-white">
    <Kpi label="Hiệu suất" big note={!full && placed ? "chưa đủ chi tiết" : ""}>
      {length ? percent(efficiency) : "–"}<MarkerGain key={marker.option} marker={marker} /></Kpi>
    <Kpi label="Dài sơ đồ" note={length ? "m" : ""}>{length ? meters(length) : "–"}</Kpi>
    <Kpi label="Khổ hữu ích" note={old ? "cm, theo cài đặt cũ" : "cm"}>{cm(width, width % 10 ? 1 : 0)}</Kpi>
    <Kpi label="Định mức" note={full ? "m/sp" : ""}>{full ? meters(length / sets) : "–"}</Kpi>
    <Kpi label="Chi tiết" note="đã đặt" alert={!full}>{placed}/{items.length}</Kpi>
    <Kpi label="Lỗi vị trí" alert={bad > 0}>{bad}</Kpi>
    {!!plies && <Kpi label="Kế hoạch" note={`${tablesOf(marker).length} bàn, ${num(plies * sets)} sp`}>{num(plies)} lớp</Kpi>}
  </section>
}

function Kpi({ label, note, big, alert, children }: { label: string; note?: string; big?: boolean; alert?: boolean; children: ReactNode }) {
  return <div className="flex flex-col justify-center whitespace-nowrap">
    <span className="text-xs text-[#c3ccda]">{label}</span>
    <strong className={`leading-tight ${big ? "text-2xl" : "text-lg"} ${alert ? "text-[#ffb4ae]" : ""}`}>
      {children} <small className="text-xs font-medium text-[#c3ccda]">{note}</small>
    </strong>
  </div>
}
