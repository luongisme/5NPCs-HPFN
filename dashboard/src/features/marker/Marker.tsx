import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { CircleQuestionMark, Ellipsis, Play, Redo2, Square, Undo2 } from "lucide-react"
import { Button, Dialog } from "./ui"
import { percent } from "./format"
import { findProblems } from "./layout"
import { sizes } from "../../lib/plan"
import { pieces } from "../../demo/orders"
import { sizeColors } from "./colors"
import { Fabric } from "./Fabric"
import { Inspector } from "./Inspector"
import { Kpis } from "./Kpis"
import { Runs } from "./Runs"
import { Solid } from "./Solid"
import { SolidInspector } from "./SolidInspector"
import {
  activeMarker, butt, getState, isBusy, nest, nudge, redo, run, setState, showSolid, stopJob, undo, useEditor,
} from "./store"
import { Toolbar } from "./Toolbar"
import { startTool, tools } from "./tools"
import { Tray } from "./Tray"

/** Bàn giác: khay ở trên, sơ đồ 2D hoặc 3D ở giữa, chỉ số và các lần chạy ở dưới. */
export default function Marker() {
  const { id, items, settings } = useEditor(activeMarker), solid = useEditor(s => s.solid), grain = useEditor(s => s.grain)
  const selected = useEditor(s => s.selection.size), tool = useEditor(s => s.tool)
  const problems = useMemo(() => findProblems(pieces, items, settings), [items, settings])
  const surfaces = { svg: useRef<SVGSVGElement>(null), tray: useRef<HTMLElement>(null) }
  const [zoom, setZoom] = useState(1), [measured, setMeasured] = useState<string | null>(null)
  const onMeasure = useCallback((text: string | null) => setMeasured(text), [])
  useEffect(() => setZoom(1), [id, solid])
  useShortcuts()

  const step = (factor: number) => setZoom(z => Math.max(1, Math.min(8, z * factor)))
  const hint = solid ? "Kéo để xoay, lăn chuột để phóng to. Chiều cao đã phóng to cho dễ nhìn, vạch đậm là 10 lớp"
    : tool === "ruler" ? measured ?? "Kéo trên sơ đồ để đo" : selected ? `Đang chọn ${selected} chi tiết` : ""
  return <div className="flex min-h-0 flex-1 flex-col">
    <Tray surfaces={surfaces} />
    <div className="flex min-h-[230px] flex-1 max-md:flex-col">
      {!solid && <Toolbar />}
      <div className="flex min-w-0 flex-1 flex-col px-3.5 pt-2 pb-1.5 max-md:min-h-72">
        <Progress />
        {solid ? <Solid zoom={zoom} onZoom={setZoom} />
          : <Fabric surfaces={surfaces} problems={problems} zoom={zoom} onZoom={setZoom} onMeasure={onMeasure} />}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1.5 text-xs text-muted">
          {sizes.map(size => <span key={size} className="inline-flex items-center gap-1.5">
            <span className="size-3 border" style={{ background: sizeColors[size].fill, borderColor: sizeColors[size].line }} />Cỡ {size}
          </span>)}
          {!solid && <label className="inline-flex items-center gap-1.5">
            <input type="checkbox" className="size-4" checked={grain} onChange={e => setState({ grain: e.target.checked })} />Canh sợi
          </label>}
          <span>{hint}</span>
          <span className="ml-auto flex gap-1">
            <Button kind="small" aria-label="Thu nhỏ" onClick={() => step(1 / 1.35)}>−</Button>
            <Button kind="small" onClick={() => setZoom(1)}>Vừa khung</Button>
            <Button kind="small" aria-label="Phóng to" onClick={() => step(1.35)}>+</Button>
          </span>
        </div>
      </div>
      <aside aria-label={solid ? "Thông số 3D" : "Thuộc tính"}
        className="flex shrink-0 flex-col gap-3 overflow-auto border-line bg-surface px-4 pb-3.5 max-md:border-t md:w-67 md:border-l">
        {solid ? <SolidInspector /> : <Inspector problems={problems} />}
      </aside>
    </div>
    <Kpis problems={problems} />
    <Runs />
  </div>
}

function Progress() {
  const job = useEditor(s => activeMarker(s).job)
  if (!job) return null
  const best = job.curve.at(-1)?.[1]
  return <div className="mb-2 flex flex-wrap items-center gap-x-3.5 gap-y-2 rounded border border-accent bg-surface px-3 py-2">
    <strong>Đang giác {Math.round(job.time)} / {job.limit} giây</strong>
    <div className="h-1.5 flex-[1_1_160px] overflow-hidden rounded-full bg-line">
      <div className="h-full bg-accent" style={{ width: `${job.time / job.limit * 100}%` }} />
    </div>
    {best && <span>Tốt nhất {percent(best)}</span>}
    <Button className="stop-job" onClick={() => stopJob()}><Square className="size-3.5 fill-current" aria-hidden="true" />Dừng, giữ kết quả</Button>
  </div>
}

/** Các nút trên thanh của trang giác. */
export function MarkerActions() {
  const solid = useEditor(s => s.solid), busy = useEditor(isBusy)
  const { undo: past, redo: future, dirty } = useEditor(activeMarker)
  const [more, setMore] = useState(false)
  const [dialog, setDialog] = useState<"help" | "replace" | null>(null), close = () => setDialog(null)
  return <>
    <span role="group" aria-label="Chế độ xem" className="inline-flex overflow-hidden rounded border border-control">
      {([[false, "2D"], [true, "3D"]] as const).map(([value, text]) => <button key={text} type="button" aria-pressed={solid === value}
        onClick={() => showSolid(value)} className="min-h-8.5 border-control px-3.5 font-semibold not-first:border-l hover:bg-panel aria-pressed:bg-accent aria-pressed:text-on-accent">{text}</button>)}
    </span>
    <div className="more-actions" onBlur={e => { if (!e.currentTarget.contains(e.relatedTarget)) setMore(false) }}
      onKeyDown={e => { if (e.key === "Escape") { setMore(false); e.currentTarget.querySelector("button")?.focus() } }}>
      <Button kind="icon" className="more-trigger" aria-expanded={more} aria-label="Thao tác khác" onClick={() => setMore(!more)}><Ellipsis size={18}/></Button>
      <div className="more-tools" onClick={() => setMore(false)}>
        <Button kind="icon" aria-label="Hoàn tác" title="Hoàn tác (Ctrl Z)" disabled={busy || !past.length} onClick={undo}><Undo2 className="size-4.25" /></Button>
        <Button kind="icon" aria-label="Làm lại" title="Làm lại (Ctrl Y)" disabled={busy || !future.length} onClick={redo}><Redo2 className="size-4.25" /></Button>
        <Button kind="icon" aria-label="Phím tắt" title="Phím tắt" onClick={() => setDialog("help")}><CircleQuestionMark className="size-4.25" /></Button>
      </div>
    </div>
    <Button kind="primary" disabled={busy} onClick={() => dirty ? setDialog("replace") : nest()}><Play className="size-3.5 fill-current" aria-hidden="true" />Giác tự động</Button>
    {dialog === "help" && <Help onClose={close} />}
    {dialog === "replace" && <Dialog title="Bỏ bản đang chỉnh tay?" onClose={close} actions={<>
      <Button onClick={close}>Quay lại</Button>
      <Button kind="primary" onClick={() => { close(); nest() }}>Giác lại</Button>
    </>}>
      <p>Bản này chưa được lưu. Giác lại sẽ thay thế nó, nhưng vẫn hoàn tác được.</p>
    </Dialog>}
  </>
}

function Help({ onClose }: { onClose: () => void }) {
  const step = useEditor(s => s.nudge)
  const rows = [
    ["Kéo", "Dời chi tiết. Thả vào khay để trả về"], ["Shift + bấm", "Chọn thêm hoặc bỏ chọn"],
    ["Mũi tên", `Nhích ${step} mm`], ["Shift + mũi tên", "Áp sát theo hướng đó"],
    ...tools.map(t => [t.key, `${t.name}: ${t.hint}`]),
    ["Ctrl Z, Ctrl Y", "Hoàn tác, làm lại"], ["Ctrl + lăn chuột", "Phóng to, thu nhỏ"], ["Esc", "Bỏ chọn"],
  ]
  return <Dialog title="Phím tắt" onClose={onClose}>
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5">
      {rows.map(([key, text]) => <div key={key} className="contents"><dt className="font-semibold">{key}</dt><dd className="text-muted">{text}</dd></div>)}
    </dl>
  </Dialog>
}

const arrows: Record<string, [number, number]> = { arrowleft: [-1, 0], arrowright: [1, 0], arrowup: [0, -1], arrowdown: [0, 1] }
function useShortcuts() {
  useEffect(() => {
    const press = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement, key = e.key.toLowerCase(), state = getState()
      if (document.querySelector("dialog[open]") || target.matches("input:not([type=checkbox]), select, textarea")) return
      if (e.ctrlKey || e.metaKey) {
        const action = key === "z" ? (e.shiftKey ? redo : undo) : key === "y" ? redo : null
        if (action) { e.preventDefault(); action() }
        return
      }
      if (e.altKey || state.solid) return
      const arrow = arrows[key]
      if (arrow) {
        if (!state.selection.size || isBusy(state)) return
        e.preventDefault()
        if (e.shiftKey) butt(...arrow)
        else nudge(...arrow)
      } else if (key === "escape") setState({ selection: new Set(), tool: "select" })
      else if (key === "delete" || key === "backspace") { e.preventDefault(); run("tray") }
      else {
        const tool = tools.find(t => t.key.toLowerCase() === key)
        if (tool && !isBusy(state)) startTool(tool.id)
      }
    }
    addEventListener("keydown", press)
    return () => removeEventListener("keydown", press)
  }, [])
}
