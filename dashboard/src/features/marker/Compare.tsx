import { useEffect, useRef, useState, type ReactNode } from "react"
import { Download } from "lucide-react"
import { exportUrl, getPlan, getPlanOrder, reportUrl, type Key, type ServerOrder } from "../../lib/api"
import { place, pieceIndex, pieceKey } from "../../lib/geometry"
import { toContest } from "../../lib/exportFile"
import { money } from "../../lib/format"
import { save } from "../../lib/save"
import { Button } from "./ui"
import { Cloth, EndLine } from "./Cloth"
import { normsCsv, savings, usage } from "./usage"
import { forServer, markerDxf, markerPlt, toSvg } from "./exportMarker"
import { FabricPiece } from "./FabricPiece"
import { meters, num, percent, ratioText } from "./format"
import { outline } from "./geometry"
import { sizeColors } from "./colors"
import { runName, useEditor } from "./store"
import { checkedOption, runLog, runPieces, type Run } from "./runLog"
import { comparable, comparison, direction, duration, initialPair, runLabel, useEntries, width as widthLabel, type Entry } from "./comparison"

export function Compare() {
  const { all, error, limit, more } = useEntries(true)
  const rows = all.filter(comparable)
  const [picked, pick] = useState<{ chosen?: string; other?: string }>({})
  const code = useEditor(s => s.code)
  // Kế hoạch đang mở là bản được chọn, để không xuất nhầm file của đơn khác.
  const open = useEditor(s => s.work[s.code].planId)
  const pair = initialPair(rows, picked.chosen ?? open, code), chosen = pair.chosen
  const other = rows.find(r => r.id === picked.other && r !== chosen) ?? pair.other
  const runs = rows.filter((r, index) => index < limit || r === chosen || r === other)
  return <div className="wrap flex flex-col gap-4 py-6">
    <h1 className="text-[22px]">So sánh các lần chạy</h1>
    {error && <p role="alert">{error}</p>}
    {!chosen ? <p>Chưa có kết quả để so sánh.</p> : <>
      <div className="grid gap-4 md:grid-cols-2">
        {other ? <RunCard key={"left" + other.id} label="So với" entry={other} runs={runs.filter(r => r !== chosen)}
          onPick={id => pick({ chosen: chosen.id, other: id })} /> : <p>Chạy thêm một lần để so sánh.</p>}
        <RunCard key={chosen.id} label="Bản chọn" entry={chosen} runs={runs}
          onPick={id => pick({ chosen: id, other: id === other?.id ? chosen.id : other?.id })} />
      </div>
      {rows.length > limit && <Button onClick={more}>Xem thêm</Button>}
      <div className="grid gap-4 lg:grid-cols-[2fr_1fr]">
        <Figures chosen={chosen} other={other} />
        <Exports entry={chosen} />
      </div>
    </>}
  </div>
}

export function Exports({ entry }: { entry: Entry }) {
  if (entry.run) return <Handover key={entry.id} run={entry.run} />
  const plan = entry.plan
  if (!plan?.best) return null
  return <Card title="Xuất và bàn giao" note={"Kế hoạch " + entry.code}>
    <ServerLinks plan={plan.plan_id} option={plan.best} />
  </Card>
}

function RunCard({ entry, label, runs, onPick }: { entry: Entry; label: string; runs: Entry[]; onPick: (id: string) => void }) {
  const { run, plan, detail } = entry
  const [order, setOrder] = useState<ServerOrder>(), [index, setIndex] = useState(0)
  const [error, setError] = useState("")
  useEffect(() => {
    if (!plan) return
    const ctrl = new AbortController()
    getPlanOrder(plan.plan_id, ctrl.signal).then(setOrder).catch(e => { if (!ctrl.signal.aborted) setError(e.message) })
    return () => ctrl.abort()
  }, [plan?.plan_id])
  const marker = detail?.markers[index] ?? detail?.markers[0]
  const width = entry.width, length = run ? run.length : marker && marker.length_m * 1000
  const pieces = run && runPieces(run), shapes = order && pieceIndex(order.pieces)
  return <section aria-label={label} className="page-card run-card">
    <label className="grid gap-2 font-semibold">{label}
      <select value={entry.id} onChange={e => onPick(e.target.value)} className="min-h-9 w-full rounded border border-control bg-surface px-2">
        {[["Cả đơn", runs.filter(r => r.plan)] as const, ["Từng sơ đồ", runs.filter(r => r.run)] as const].map(([group, list]) =>
          list.length > 0 && <optgroup key={group} label={group}>
            {list.map(r => <option key={r.id} value={r.id}>{r.run ? runLabel(r) + " · " + r.code + " · " + ratioText(r.run.ratio)
              : [r.code, direction(r), r.efficiency == null ? "–" : percent(r.efficiency)].join(" · ")} · {timeLabel(r, true)}</option>)}
          </optgroup>)}
      </select>
    </label>
    <p className="my-2 flex flex-wrap items-baseline gap-x-3">
      <strong className="text-[20px] font-semibold">{entry.efficiency == null ? "–" : percent(entry.efficiency)}</strong>
      <span className="text-muted">{direction(entry)} · khổ {widthLabel(entry)} · {duration(entry.seconds)}{plan && " (gồm lúc chờ)"}</span>
    </p>
    {detail && <label className="flex items-center gap-2">Phương án {detail.key}
      <select className="min-h-9 rounded border border-control bg-surface px-2" value={index} onChange={e => setIndex(+e.target.value)}>
        {detail.markers.map((m, i) => <option key={m.marker_id} value={i}>Sơ đồ {m.marker_id} · {ratioText(Object.fromEntries(m.ratio.map(r => [r.size, r.sets])))}</option>)}
      </select>
    </label>}
    {error && <p role="alert">{error}</p>}
    {width && length && (run || shapes) ? <svg role="img" aria-label={label + ", dài " + meters(length) + " m"}
      viewBox={`-30 -100 ${length + 200} ${width + 150}`} className="block h-auto w-full">
      <Cloth cloth={length + 160} width={width} end={length} step={500} />
      <g transform={`translate(0 ${width}) scale(1 -1)`} pointerEvents="none">
        {run && pieces && run.items.filter(i => i.placed).map(item =>
          <FabricPiece key={item.id} item={item} pieces={pieces} grain selected={false} bad={false} />)}
        {shapes && marker?.placements.map((p, i) => {
          const piece = shapes.get(pieceKey(p.size, p.piece_id)), colors = sizeColors[p.size]
          return piece && <path key={i} d={outline(place(piece.vertices, p))} fill={colors.fill} stroke={colors.line} />
        })}
      </g>
      <EndLine length={length} width={width} />
    </svg> : <p>–</p>}
  </section>
}

export function timeLabel(r: Entry, short = false) {
  if (!Number.isFinite(r.at)) return "–"
  const date = new Date(r.at)
  if (!short) return date.toLocaleString("vi-VN")
  const [hour, minute, day, month] = [date.getHours(), date.getMinutes(), date.getDate(), date.getMonth() + 1].map(v => String(v).padStart(2, "0"))
  return hour + ":" + minute + " " + day + "/" + month
}

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return <section className="page-card">
    <h2 className="text-base">{title}</h2>
    <p className="mt-0.5 mb-3 text-muted">{note}</p>
    {children}
  </section>
}

export function Figures({ chosen, other }: { chosen: Entry; other?: Entry }) {
  const perSet = chosen.run && !other?.plan ? usage(chosen.run).perSet : undefined
  const price = useEditor(s => s.prices[chosen.code])
  const rows = comparison(chosen, other)
  const total = (e: Entry) => e.run ? usage(e.run).total : e.plan?.total_m
  const now = total(chosen), before = other && total(other)
  const gain = rows.at(-1)?.[3] !== "–" && price && now != null && before != null && chosen.code === other?.code
    ? savings(before, now, price) : null
  return <Card title="So sánh" note="Chênh lệch bằng bản chọn trừ bản đối chiếu.">
    <table className="data-table comparison">
      <thead><tr>{["Chỉ số", "So với", "Bản chọn", "Chênh lệch"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
      <tbody>{rows.map(([label, a, b, delta]) => <tr key={label}>
        <th scope="row">{label}</th><td>{a}</td><td>{b}</td><td>{delta}</td>
      </tr>)}</tbody>
    </table>
    {perSet != null && Number.isFinite(perSet) && <p className="mt-2">Định mức bản chọn · {meters(perSet)} m/sp · {num(perSet / 914.4, 3)} yd/sp</p>}
    {gain && <p className="mt-2">Tiền tiết kiệm được · {money(gain.money)}</p>}
  </Card>
}

const files: [label: string, ending: string, type: string, write: (run: Run) => string][] = [
  ["Sơ đồ mini (SVG)", "-mini.svg", "image/svg+xml", toSvg],
  ["Bảng định mức (CSV)", "-dinh-muc.csv", "text/csv", normsCsv],
  ["Tệp in sơ đồ (PLT)", ".plt", "application/octet-stream", markerPlt],
  ["Tệp cho máy cắt (DXF)", ".dxf", "application/dxf", markerDxf],
]
type Version = "checking" | "changed" | "error" | "current" | "report"

// Mỗi lần kiểm tra thay thế lượt trước. Phản hồi muộn không được tải tệp của bản đã rời.
export function watchExports(run: Run, update: (version: Version) => void) {
  let controller: AbortController | undefined
  async function verify(download?: () => void) {
    controller?.abort()
    controller = new AbortController()
    const { signal } = controller
    update("checking")
    try {
      if (!run.planId || !run.option) return update("changed")
      const status = await getPlan(run.planId, signal)
      if (signal.aborted) return
      const option = status.options.find(o => o.key === run.option)
      if (!option) return update("changed")
      const detail = await checkedOption(run, signal)
      if (signal.aborted) return
      if (!detail) return update("changed")
      update(option.valid ? "current" : "report")
      if (option.valid) download?.()
    } catch {
      if (!signal.aborted) update("error")
    }
  }
  const refresh = () => { void verify() }
  const visible = () => { if (document.visibilityState === "visible") refresh() }
  window.addEventListener("focus", refresh)
  document.addEventListener("visibilitychange", visible)
  refresh()
  return { verify, dispose() {
    controller?.abort()
    window.removeEventListener("focus", refresh)
    document.removeEventListener("visibilitychange", visible)
  } }
}

function VersionLinks({ run }: { run: Run }) {
  const [version, setVersion] = useState<Version>("checking")
  const watcher = useRef<ReturnType<typeof watchExports> | null>(null)
  useEffect(() => {
    const active = watchExports(run, setVersion)
    watcher.current = active
    return () => active.dispose()
  }, [run])
  const { planId, option } = run
  if (!planId || !option) return null
  if (version === "checking") return <p>Đang kiểm tra phiên bản…</p>
  if (version === "changed") return <p className="text-warn">Bản này đã được thay bằng bản lưu mới hơn</p>
  if (version === "error") return <>
    <p role="alert" className="text-warn">Không kiểm tra được phiên bản.</p>
    <Button onClick={() => watcher.current?.verify()}>Thử lại</Button>
  </>
  function download() {
    const link = document.createElement("a")
    link.href = exportUrl(planId!, option!)
    link.download = ""
    link.click()
  }
  return <ServerLinks plan={planId} option={option} valid={version === "current"}
    onDownload={() => watcher.current?.verify(download)} />
}

export function Handover({ run, dirty = false }: { run: Run; dirty?: boolean }) {
  const approved = !!run.approved
  const download = () => {
    const data = forServer(run)
    save(toContest({ markers: [data.marker] }, data.pieces), "application/json", run.code + "-" + run.name + ".json")
  }
  return <Card title="Xuất và bàn giao" note={runName(run)}>
    <div className="flex flex-col gap-2">
      {dirty ? <p>Lưu bản chỉnh trước</p> : <>
        {run.planId && run.option && <VersionLinks key={run.id} run={run} />}
        <Button onClick={download}>Sơ đồ này (JSON)</Button>
        <p className="text-xs text-muted">Tệp chỉ gồm một sơ đồ.</p>
        {files.map(([label, ending, type, write]) => <Button key={ending} className="justify-start!"
          onClick={() => save(write(run), type, run.code + "-" + run.name + ending)}>
          <Download className="size-4" aria-hidden="true" />{label}
        </Button>)}
        <Button aria-pressed={approved} onClick={() => runLog.approve(run.id, !approved)}>{approved ? "Bỏ duyệt" : "Duyệt"}</Button>
      </>}
    </div>
  </Card>
}

export function ServerLinks({ plan, option, valid = true, onDownload }: { plan: string; option: Key; valid?: boolean; onDownload?: () => void }) {
  const link = "rounded border border-control px-3 py-2 font-semibold text-accent hover:bg-panel"
  return <div className="grid gap-2">
    <strong>Phương án {option} đã lưu</strong>
    {valid && (onDownload ? <Button onClick={onDownload}>Kết quả (JSON)</Button>
      : <a className={link} href={exportUrl(plan, option)} download>Kết quả (JSON)</a>)}
    <a className={link} href={reportUrl(plan, option)} target="_blank" rel="noopener">Báo cáo cắt</a>
  </div>
}
