import type { ReactNode } from "react"
import { cm, meters, num, percent } from "../../lib/format"
import { efficiencyOf, lengthOf, problemCount, setsPerPly, usableWidth, type Problems } from "../../lib/marker"
import { pieces } from "../../demo/order228"
import { activeMarker, tablesOf, useEditor } from "./store"

export function Kpis({ problems }: { problems: Problems }) {
  const marker = useEditor(activeMarker), { items, settings, ratio, plies } = marker
  const width = usableWidth(settings), length = lengthOf(pieces, items), sets = setsPerPly(ratio)
  const placed = items.filter(i => i.placed).length, full = placed === items.length, bad = problemCount(problems)
  return <section aria-label="Chỉ số sơ đồ" className="flex min-h-15 shrink-0 flex-wrap gap-x-8.5 gap-y-1 bg-ink px-4 py-1.5 text-white">
    <Kpi label="Hiệu suất" big note={full ? `mục tiêu ${num(settings.goal, 1)}` : placed ? "chưa đủ chi tiết" : ""}>
      {length ? percent(efficiencyOf(pieces, items, length, width)) : "–"}</Kpi>
    <Kpi label="Dài sơ đồ" note={length ? "m" : ""}>{length ? meters(length) : "–"}</Kpi>
    <Kpi label="Khổ hữu ích" note="cm">{cm(width, width % 10 ? 1 : 0)}</Kpi>
    <Kpi label="Định mức" note={full ? "m/sp, gồm đầu bàn" : ""}>{full ? meters((length + settings.endLoss) / sets) : "–"}</Kpi>
    <Kpi label="Chi tiết" note="đã đặt" alert={!full && !marker.job}>{placed}/{items.length}</Kpi>
    <Kpi label="Lỗi vị trí" alert={bad > 0}>{bad}</Kpi>
    <Kpi label="Kế hoạch" note={`${tablesOf(marker).length} bàn, ${num(plies * sets)} sp`}>{num(plies)} lớp</Kpi>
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
