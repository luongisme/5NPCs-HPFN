import { createPortal } from "react-dom"
import { createContext, lazy, Suspense, useContext, useEffect, useLayoutEffect, type ReactNode } from "react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { Compare } from "./Compare"
import { OrderStep } from "./OrderStep"
import { num, percent, ratioText } from "./format"
import { listHash, markerHash, orderId, readPlace, replaceMarker, savedMarker, useHash, type Step } from "./place"
import { ConnectionError, Progress } from "./CutPlans"
import { dismissPlan, leaveAddress, restorePlan, resumePlan, startPlan } from "./server"
import {
  activeMarker, modes, getState, openMarker, openOrder, setState, useEditor,
} from "./store"
import { NextStep } from "./NextStep"
import { RunView } from "./RunView"
import { useSavedPlans } from "./savedPlans"
import { directions } from "./presets"
import { runHistory } from "./planHistory"
import { Button, primaryLink } from "./ui"

export const ToolbarSlot = createContext<HTMLDivElement | null>(null)
const Economics = lazy(() => import("./Economics"))
const Summary = lazy(() => import("./Summary"))

export function MarkerPage() {
  const hash = useHash(), place = readPlace(hash), id = useEditor(s => s.id)
  const named = place.id?.startsWith("order-")
  const order = useEditor(s => named ? Object.keys(s.settings).find(code => orderId(code) === place.id) : undefined)
  const saved = savedMarker(place.id)
  const work = useEditor(s => s.work[s.code]), failure = useEditor(s => s.restoreFailure)
  const resultStep = place.step === "compare" || place.step === "cost" || place.step === "report"
  const running = work.status?.state === "queued" || work.status?.state === "running"
  const otherPlan = work.planId && work.planId !== work.stoppedEmpty && savedMarker(work.planId + "-1")
  const stopped = !!work.stoppedEmpty && (named && !otherPlan || saved?.[1] === work.stoppedEmpty)
  const opening = saved && !stopped && (work.planId !== saved[1] || resultStep && (running || work.busy && !work.status)
    || work.restored && !work.detail && !running)
  useEffect(() => () => { if (getState().tool === "ruler") setState({ tool: "select" }) }, [])
  useLayoutEffect(() => {
    const { id: next, list, step } = readPlace(hash), state = getState()
    if (state.tool === "ruler" && (list || step !== "marker" || next !== state.id)) setState({ tool: "select" })
    if (!next) return
    if (saved) {
      void restorePlan(saved[1], Number(saved[2]))
      return () => leaveAddress(hash)
    }
    if (next === state.id) return
    if (next.startsWith("order-")) {
      if (order && order !== state.code) openOrder(order)
      return
    }
    if (state.markers.some(m => m.id === next)) openMarker(next)
  }, [hash])
  useEffect(() => {
    const { id: shown, ...rest } = readPlace(location.hash)
    if ((!named || order) && !opening && id && shown && shown !== id && id === getState().id && rest.step === "marker") {
      if (location.hash !== hash || saved && saved[1] !== savedMarker(id)?.[1]) return
      replaceMarker(markerHash(id, rest))
    }
  }, [id, opening])
  if (place.list) return <MarkerList />
  if (named && !order) return <main className="workbench wrap grid gap-4 py-6">
    <p role="alert">Trình duyệt này không có đơn đó.</p>
    <a className="font-semibold text-accent" href={listHash}>Về danh sách đơn hàng</a>
  </main>
  if (saved && opening) {
    const paused = work.planId === saved[1] && work.paused
    const reason = failure?.id === saved[1] ? failure.reason : work.planId === saved[1] && !work.busy
      && (work.error || "Không có phương án hợp lệ.")
    return <main className="workbench wrap grid grid-cols-1 gap-4 py-6 [overflow-wrap:anywhere]">
      {reason ? <>
        <p role="alert">Không mở được kế hoạch này. {reason}</p>
        <Button onClick={() => paused ? resumePlan() : restorePlan(saved[1], Number(saved[2]), undefined, "retry")}>Thử lại</Button>
        {paused && <Button onClick={dismissPlan}>Bỏ theo dõi</Button>}
        <a className="font-semibold text-accent" href={listHash}>Về danh sách đơn hàng</a>
      </> : <p role="status">Đang mở kế hoạch…</p>}
    </main>
  }
  return <Editor whole={place.whole} step={place.id ? place.step : "order"} named={named} stopped={stopped} />
}

type StepProps = { whole: boolean; step: Step; named?: boolean; stopped: boolean }

/** Màn giác cao vừa màn hình, trừ thanh điều hướng đang hiển thị. */
function Editor({ whole, step, named, stopped }: StepProps) {
  const code = useEditor(s => s.code), id = useEditor(s => s.id), work = useEditor(s => s.work[code])
  const inPlan = useEditor(s => !!activeMarker(s)?.option && s.tool !== "ruler")
  if (step === "order" || step === "price") return <main className="workbench flex min-h-[calc(100dvh-var(--bar-height))] flex-col">
    <OrderStep key={code} whole={whole} askPrice={step === "price"} header={buttons => <Header>{buttons}</Header>} />
  </main>
  if (stopped) return <main className="workbench wrap grid grid-cols-1 gap-4 py-6">
    <p role="status">Lần chạy này đã dừng khi chưa có phương án.</p>
    <div className="flex flex-wrap items-center gap-3">
      <Button kind="primary" onClick={() => {
        location.hash = markerHash(orderId(code), { whole })
        void startPlan(code)
      }}>Chạy lại</Button>
      <a className="font-semibold text-accent" href={markerHash(orderId(code), { step: "order" })}>Về đơn hàng</a>
    </div>
  </main>
  if (step === "cost") return <main className="workbench">
    <Suspense fallback={<p className="p-5" role="status">Đang tải chi phí…</p>}>
      <Economics key={code} header={buttons => <Header>{buttons}</Header>} />
    </Suspense>
  </main>
  if (step === "report") return <main className="workbench">
    <Suspense fallback={<p className="p-5" role="status">Đang tải tổng kết…</p>}><Summary key={code} /></Suspense>
  </main>
  if (step === "compare") return <main className="workbench min-h-[calc(100dvh-var(--bar-height))]">
    <Compare />
  </main>
  if (work.busy && !work.saving && (!work.nesting || !id)) {
    return <RunView key={code + (work.submitting ? "/submit" : work.nesting ? "/single" : "/" + work.planId)} />
  }
  if (!id) {
    if (work.paused || work.error) return <main className="workbench wrap grid gap-4 py-6">
      <ConnectionError />
      <a className="font-semibold text-accent" href={markerHash(orderId(code), { step: "order" })}>Về đơn hàng</a>
    </main>
    if (named) return <PlanList key={code} code={code} />
    return <main className="workbench wrap grid gap-4 py-6">
      <p role="status">Đang mở sơ đồ…</p>
      <a className="font-semibold text-accent" href={markerHash(orderId(code), { step: "order" })}>Về đơn hàng</a>
    </main>
  }
  return <main className="workbench editor flex flex-col md:h-[calc(100dvh-var(--bar-height))]">
    <Header><div className="marker-actions flex items-center"><MarkerActions /></div></Header>
    <Siblings code={code} step={step} />
    <Progress />
    {inPlan && work.detail && !work.busy && !work.paused && !work.error && <NextStep slim text="Đã có kế hoạch cắt."
      href={markerHash(id, { whole, step: "compare" })} label="So sánh & duyệt" />}
    <Marker key={id + (work.detail?.key ?? "")} />
  </main>
}

function Header({ children }: { children: ReactNode }) {
  const slot = useContext(ToolbarSlot)
  return slot && children ? createPortal(<div className="page-actions">{children}</div>, slot) : null
}

function PlanList({ code }: { code: string }) {
  const { rows, loading, error } = useSavedPlans(code)
  return <main className="workbench wrap py-6">
    <section className="page-card grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl">{rows.length ? `Đơn này đã chạy ${rows.length} lần` : `Mã hàng ${code}`}</h1>
        <a className={primaryLink} href={markerHash(orderId(code), { step: "order" })}>Lập kế hoạch cắt mới</a>
      </div>
      {loading && <p role="status">Đang tải kế hoạch…</p>}
      {error && <p role="alert" className="text-bad">{error}</p>}
      {!loading && !error && !rows.length && <p>Đơn này chưa có kế hoạch cắt.</p>}
      {!!rows.length && <table className="saved-plans w-full text-left">
        <thead><tr><th>Chiều vải</th><th>Phút</th><th>Hiệu suất</th><th>Tổng vải</th><th>Thời điểm</th><th /></tr></thead>
        <tbody>{rows.map(row => <tr key={row.plan_id}>
          <td>{directions[modes.indexOf(row.mode)].name}</td><td>{row.max_minutes} phút</td>
          <td>{row.efficiency == null ? "Chưa có" : percent(row.efficiency)}</td>
          <td>{row.total_m == null ? "Chưa có" : num(row.total_m, 3) + " m"}</td>
          <td><time dateTime={row.created}>{new Date(row.created).toLocaleString("vi-VN")}</time></td>
          <td><Button onClick={() => void runHistory(row, "open", () => {})}>Mở</Button></td>
        </tr>)}</tbody>
      </table>}
    </section>
  </main>
}

/** Khi mở cả mã hàng: một hàng tab để chuyển qua lại giữa các sơ đồ của mã. */
function Siblings({ code, step }: { code: string; step: Step }) {
  const markers = useEditor(s => s.markers), id = useEditor(s => s.id)
  const measuring = useEditor(s => s.tool === "ruler")
  return <nav inert={measuring} aria-label={`Các sơ đồ của mã ${code}`} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel px-4 py-1.5">
    {markers.filter(m => m.code === code).map(m => <a key={m.id} href={markerHash(m.id, { whole: true, step })} aria-current={m.id === id || undefined}
      className="flex min-h-8 shrink-0 items-center gap-1.75 rounded border border-transparent px-2.75 font-semibold whitespace-nowrap hover:bg-surface aria-[current]:border-accent aria-[current]:bg-surface aria-[current]:text-accent">
      {m.name}<span className="text-xs font-normal text-muted">{ratioText(m.ratio)}</span>
    </a>)}
  </nav>
}
