import { createPortal } from "react-dom"
import { createContext, lazy, Suspense, useContext, useEffect, useState, type ReactNode } from "react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { Compare } from "./Compare"
import { OrderStep } from "./OrderStep"
import { ratioText } from "./format"
import { listHash, markerHash, orderId, readPlace, useHash, type Step } from "./place"
import { CutPlans, Progress } from "./CutPlans"
import { restorePlan } from "./server"
import {
  activeMarker, getState, openMarker, openOrder, setState, useEditor,
} from "./store"
import { orderOf } from "../../demo/orders"

export const ToolbarSlot = createContext<HTMLDivElement | null>(null)
const Economics = lazy(() => import("./Economics"))
const Summary = lazy(() => import("./Summary"))

export function MarkerPage() {
  const hash = useHash(), place = readPlace(hash), id = useEditor(s => s.id)
  useEffect(() => () => { if (getState().tool === "ruler") setState({ tool: "select" }) }, [])
  // Danh sách không ghi trong địa chỉ là đang mở cả mã hay một sơ đồ, nên nhớ lại để các tab mở đúng chỗ cũ.
  const [whole, setWhole] = useState(place.whole)
  if (!place.list && place.whole !== whole) setWhole(place.whole)
  useEffect(() => {
    const { id: next, list, step } = readPlace(hash), state = getState()
    if (state.tool === "ruler" && (list || step !== "marker" || next !== state.id)) setState({ tool: "select" })
    if (!next || next === state.id) return
    if (next.startsWith("order-")) {
      const order = Object.keys(state.settings).find(code => orderId(code) === next)
      if (order && order !== state.code) openOrder(order)
      return
    }
    if (state.markers.some(m => m.id === next)) openMarker(next)
    else {
      const saved = /^([a-f0-9]{16})-(\d+)$/i.exec(next)
      if (saved) void restorePlan(saved[1], Number(saved[2]))
    }
  }, [hash])
  useEffect(() => {
    const { id: shown, ...rest } = readPlace(location.hash)
    if (id && shown && shown !== id && id === getState().id && rest.step === "marker") {
      history.replaceState(null, "", markerHash(id, rest))
    }
  }, [id])
  return <>
    {place.list ? <><Header whole={whole} step="list" /><MarkerList /></> : <Editor whole={place.whole} step={place.step} />}
  </>
}

type StepProps = { whole: boolean; step: Step }

/** Màn giác cao vừa màn hình, trừ thanh điều hướng đang hiển thị. */
function Editor({ whole, step }: StepProps) {
  const code = useEditor(s => s.code), id = useEditor(s => s.id), work = useEditor(s => s.work[code])
  if (step === "order" || step === "price" || step === "marker" && !id && !work.busy && !work.planId && !work.error) return <main className="workbench flex min-h-[calc(100dvh-var(--bar-height))] flex-col">
    <OrderStep key={code} whole={whole} askPrice={step === "price"} header={buttons => <Header whole={whole} step="order">{buttons}</Header>} />
  </main>
  if (step === "cost") return <main className="workbench">
    <Suspense fallback={<p className="p-5" role="status">Đang tải chi phí…</p>}>
      <Economics key={code} header={buttons => <Header whole={whole} step="cost">{buttons}</Header>} />
    </Suspense>
  </main>
  if (step === "report") return <main className="workbench">
    <Header whole={whole} step="report" />
    <Suspense fallback={<p className="p-5" role="status">Đang tải tổng kết…</p>}><Summary key={code} /></Suspense>
  </main>
  if (step === "compare") return <main className="workbench min-h-[calc(100dvh-var(--bar-height))]">
    <Header whole={whole} step="compare" /><Compare />
  </main>
  if (!id) return <main className="workbench mx-auto grid max-w-180 gap-4 p-5">
    <Header whole={whole} step="marker" />
    <Progress />
    <h2 className="text-lg">{work.busy ? "Đang chờ sơ đồ đầu tiên…" : "Chưa có sơ đồ"}</h2>
    <CutPlans />
    <a className="font-semibold text-accent" href={markerHash(orderId(code), { step: "order" })}>Về đơn hàng</a>
  </main>
  const siblings = <Siblings code={code} step={step} />
  return <main className="workbench editor flex flex-col md:h-[calc(100dvh-var(--bar-height))]">
    <Header whole={whole} step="marker"><div className="marker-actions flex items-center"><MarkerActions /></div></Header>
    {siblings}
    <Progress />
    <Marker key={id + (work.detail?.key ?? "")} />
  </main>
}

const steps = [["order", "Đơn, rập, vải"], ["marker", "Giác sơ đồ"], ["compare", "So sánh & duyệt"], ["cost", "Chi phí & lợi nhuận"]] as const

function Header({ whole, step, children }: { whole: boolean; step: Step | "list"; children?: ReactNode }) {
  const slot = useContext(ToolbarSlot)
  const code = useEditor(s => s.code), id = useEditor(s => s.id) || orderId(code), name = useEditor(s => activeMarker(s)?.name)
  const order = orderOf(code), byOrder = step === "order" || step === "cost"
  const orderName = order.name === code ? "" : order.name
  const subtitle = [!byOrder && name, order.sample ? "Mẫu" : byOrder || !name ? orderName : ""].filter(Boolean).join(" · ")
  if (!slot) return null
  return createPortal(<>
    <div className="identity" title={orderName ? code + " · " + orderName : code}>
      <strong>{code}</strong>
      {subtitle && <small>{subtitle}</small>}
    </div>
    <nav aria-label="Các bước">
      <a href={listHash} aria-current={step === "list" ? "page" : undefined}>Danh sách đơn hàng</a>
      {steps.map(([key, label]) => <a key={key} href={markerHash(id, { whole, step: key })}
        aria-current={key === step ? "step" : undefined}>{label}</a>)}
    </nav>
    {children && <div className="page-actions">{children}</div>}
  </>, slot)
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
