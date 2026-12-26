import { useState } from "react"
import { Button } from "./ui"
import { cm, meters, num, percent } from "./format"
import { activeMarker, runName, saveHand, useEditor, viewRun, type Curve } from "./store"

export function Runs() {
  const marker = useEditor(activeMarker), { runs, job, items } = marker
  const [open, setOpen] = useState(() => innerHeight > 780)
  const editing = !job && marker.dirty, current = runs.find(r => r.id === marker.run)
  return <section aria-label="Các lần chạy" className="shrink-0 bg-surface px-4 pt-2 pb-2.5">
    <div className="flex items-center gap-3">
      <strong>Các lần chạy</strong>
      <span className="text-xs text-muted">Bấm một dòng để xem lại sơ đồ đó</span>
      <span className="ml-auto flex gap-2">
        {editing && <Button kind="small" onClick={saveHand}>Lưu bản chỉnh tay</Button>}
        <Button kind="small" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Thu gọn" : "Mở rộng"}</Button>
      </span>
    </div>
    {open && <div className="flex flex-wrap gap-x-7">
      <div className="max-h-43 min-w-0 flex-[3_1_520px] overflow-auto">
        <table className="data-table">
          <thead><tr>{["Lần chạy", "Thời gian", "Hiệu suất", "Dài sơ đồ", "So với lần trước", "Chi tiết"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
          <tbody>{runs.map((run, i) => {
            const shorter = i ? run.length - runs[i - 1].length : 0, here = run.id === marker.run
            return <tr key={run.id} onClick={() => viewRun(run.id)} className={`cursor-pointer ${here ? "bg-accent-soft" : "hover:bg-panel"}`}>
              <td><button type="button" className="font-semibold">{runName(run)}{here && (editing ? " (đang sửa)" : " (đang xem)")}</button></td>
              <td>{run.kind === "auto" ? `${run.seconds} giây` : "–"}</td>
              <td><strong>{percent(run.efficiency)}</strong></td>
              <td>{meters(run.length)} m</td>
              <td>{i ? `${shorter > 0 ? "+" : shorter < 0 ? "−" : ""}${cm(Math.abs(shorter))} cm` : "–"}</td>
              <td>{run.placed}/{items.length}</td>
            </tr>
          }).reverse()}</tbody>
        </table>
      </div>
      <div className="min-w-0 flex-[2_1_380px]">
        <strong className="text-xs">Hiệu suất tốt nhất theo thời gian{job ? ", đang chạy" : current ? `, ${runName(current).toLowerCase()}` : ""}</strong>
        <CurveChart curve={job?.curve ?? current?.curve ?? []} seconds={job?.limit ?? current?.seconds ?? 0} goal={marker.settings.goal} />
      </div>
    </div>}
  </section>
}

function CurveChart({ curve, seconds, goal }: { curve: Curve; seconds: number; goal: number }) {
  if (curve.length < 2) return <p className="my-2.5 text-muted">Bấm Giác tự động để xem hiệu suất tăng dần theo thời gian.</p>
  const width = 520, height = 142, left = 44, right = 12, last = curve.at(-1)!
  const low = Math.min(75, Math.floor(curve[0][1] / 5) * 5), high = Math.ceil(Math.max(last[1], goal) + 1.5)
  const x = (t: number) => left + (width - left - right) * t / seconds, y = (e: number) => 12 + (height - 36) * (high - e) / (high - low)
  const path = curve.map(([t, e], i) => i ? `H${x(t).toFixed(1)}V${y(e).toFixed(1)}` : `M${x(t)} ${y(e)}`).join("")
  const levels = Array.from({ length: Math.ceil((high - low) / 5) }, (_, i) => low + i * 5)
  return <svg role="img" aria-label="Hiệu suất tốt nhất theo thời gian" viewBox={`0 0 ${width} ${height}`} className="block w-full" fontSize={11} fill="var(--color-muted)">
    {levels.map(level => <g key={level}>
      <path d={`M${left} ${y(level)}H${width - right}`} stroke="var(--color-line)" /><text x={38} y={y(level) + 4} textAnchor="end">{level} %</text>
    </g>)}
    {[0, 1, 2, 3, 4].map(i => <text key={i} x={x(seconds * i / 4)} y={height - 6} textAnchor={i === 4 ? "end" : "middle"}>{num(seconds * i / 4, seconds < 8 ? 1 : 0)} giây</text>)}
    {goal > low && <>
      <path d={`M${left} ${y(goal)}H${width - right}`} stroke="var(--color-warn)" strokeDasharray="4 3" />
      <text x={left + 6} y={y(goal) - 5} fill="var(--color-warn)">mục tiêu {num(goal, goal % 1 ? 1 : 0)} %</text>
    </>}
    <path d={path} fill="none" stroke="var(--color-accent)" strokeWidth={2.2} />
    <circle cx={x(last[0])} cy={y(last[1])} r={3.4} fill="var(--color-accent)" />
  </svg>
}
