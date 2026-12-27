import { saveEdit } from "./editing"
import { Handover, timeLabel } from "./Compare"
import { useState } from "react"
import { Button, Dialog } from "./ui"
import { meters, num, percent } from "./format"
import { activeMarker, activeWork, blockedReason, openLogged, runName, selectedRun, useEditor, type Curve } from "./store"
import { direction, duration, runLabel, useEntries, width, type Entry } from "./comparison"
import { runLog, useLog } from "./runLog"
import { markerHash } from "./place"
import { runHistory } from "./planHistory"

export function Runs() {
  const marker = useEditor(activeMarker)
  const { curve, status } = useEditor(activeWork)
  const [open, setOpen] = useState(() => innerHeight > 950)
  const [downloads, showDownloads] = useState(false)
  const reason = useEditor(s => blockedReason("save", s)), measuring = useEditor(s => s.tool === "ruler")
  useLog()
  const current = selectedRun(marker)
  return <section inert={measuring} aria-label="Các lần chạy" className="shrink-0 bg-surface px-4 pt-2 pb-2.5">
    <div className="flex flex-wrap items-center gap-3">
      <strong>Các lần chạy</strong>
      <span className="ml-auto flex flex-wrap gap-2">
        {marker.dirty && <Button kind="small" disabled={!!reason} title={reason} onClick={saveEdit}>Lưu bản chỉnh tay</Button>}
        <Button kind="small" disabled={!current || marker.dirty} aria-expanded={downloads} onClick={() => showDownloads(!downloads)}>Xuất tệp</Button>
        <Button kind="small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Thu gọn" : "Mở rộng"}</Button>
      </span>
    </div>
    {downloads && current && <Dialog title="Xuất tệp" onClose={() => showDownloads(false)}>
      <Handover run={current} dirty={marker.dirty} />
    </Dialog>}
    {open && <div className="flex flex-wrap gap-x-7">
      <div className="max-h-43 min-w-0 flex-[3_1_520px] overflow-auto">
        <HistoryList />
      </div>
      <div className="min-w-0 flex-[2_1_380px]">
        <strong className="text-xs">Hiệu suất tốt nhất của kế hoạch</strong>
        <CurveChart curve={curve} seconds={Math.max(1, status?.elapsed_s ?? 0)} />
      </div>
    </div>}
  </section>
}

export function HistoryList() {
  const history = useEntries()
  return <LogList {...history} />
}

async function openEntry(entry: Entry) {
  if (entry.plan) return runHistory(entry.plan, "open", () => {})
  if (entry.run) {
    const id = await openLogged(entry.run)
    if (id) location.hash = markerHash(id)
  }
}

const states = { queued: "Đang chờ", running: "Đang chạy", done: "Hoàn tất", stopped: "Đã dừng", failed: "Lỗi" }
export function LogList({ all, limit, more, error }: ReturnType<typeof useEntries>) {
  return <div className="run-log grid gap-2">
    {error && <p role="alert" className="text-warn">{error}</p>}
    <table className="data-table run-table">
      <thead><tr>
        {["Đơn hàng", "Chiều vải", "Khổ", "Hiệu suất", "Vải", "Thời gian, gồm chờ", "Lúc"].map(label => <th key={label} scope="col">{label}</th>)}
        <th scope="col"><span className="sr-only">Thao tác</span></th>
      </tr></thead>
      <tbody>{all.slice(0, limit).map(entry => {
        const { plan, run } = entry
        const length = run?.length ? meters(run.length) : plan?.total_m != null ? num(plan.total_m, 3) : null
        const note = run ? run.name + " · " + runName(run) : plan && plan.state !== "done" ? states[plan.state] : null
        return <tr key={entry.id}>
          <td><strong>{entry.code}</strong>{note && <span className="block text-xs text-muted">{note}</span>}</td>
          <td>{direction(entry)}</td>
          <td>{width(entry)}</td>
          <td className="font-semibold">{entry.efficiency == null ? "–" : percent(entry.efficiency)}</td>
          <td>{length == null ? "–" : length + " m"}</td>
          <td>{duration(entry.seconds)}</td>
          <td title={timeLabel(entry)}>{timeLabel(entry, true)}</td>
          <td><div className="flex flex-wrap justify-end gap-1">
            <Button kind="small" onClick={() => openEntry(entry)}>{run?.kind === "draft" ? "Mở bản nháp" : "Mở"}</Button>
            {run && <Button kind="small" onClick={() => {
              if (confirm("Xóa " + runLabel(entry) + "?")) runLog.remove(run.id)
            }}>Xóa</Button>}
          </div></td>
        </tr>
      })}</tbody>
    </table>
    {all.length > limit && <Button onClick={more}>Xem thêm</Button>}
  </div>
}

export function CurveChart({ curve, seconds }: { curve: Curve; seconds: number }) {
  if (!curve.length) return <p className="my-2.5 text-muted">–</p>
  const width = 520, height = 142, left = 44, right = 12, last = curve.at(-1)!
  const step = curve[0][1] < 50 ? 20 : curve[0][1] < 75 ? 10 : 5
  const low = Math.min(75, Math.floor(curve[0][1] / step) * step), high = Math.ceil(Math.max(...curve.map(([, value]) => value)) + 1.5)
  const x = (t: number) => left + (width - left - right) * t / seconds, y = (e: number) => 12 + (height - 36) * (high - e) / (high - low)
  const path = curve.map(([t, e], i) => i ? `H${x(t).toFixed(1)}V${y(e).toFixed(1)}` : `M${x(t)} ${y(e)}`).join("")
  const levels = Array.from({ length: Math.ceil((high - low) / step) }, (_, i) => low + i * step)
  return <svg role="img" aria-label="Hiệu suất tốt nhất theo thời gian" viewBox={`0 0 ${width} ${height}`} className="block w-full" fontSize={11} fill="var(--color-muted)">
    {levels.map(level => <g key={level}>
      <path d={`M${left} ${y(level)}H${width - right}`} stroke="var(--color-line)" /><text x={38} y={y(level) + 4} textAnchor="end">{level} %</text>
    </g>)}
    {[0, 1, 2, 3, 4].map(i => <text key={i} x={x(seconds * i / 4)} y={height - 6} textAnchor={i === 4 ? "end" : "middle"}>
      {seconds >= 120 ? (seconds * i / 4 / 60).toLocaleString("vi-VN", { maximumFractionDigits: 1 }) + " phút"
        : num(seconds * i / 4, seconds < 8 ? 1 : 0) + " giây"}
    </text>)}
    <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2.2} />
    <circle cx={x(last[0])} cy={y(last[1])} r={3.4} fill="var(--color-accent)" />
  </svg>
}
