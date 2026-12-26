import { createPortal } from "react-dom"
import { createContext, lazy, Suspense, useContext, useEffect, useMemo, useState, type ReactNode } from "react"
import { Check, CircleCheck } from "lucide-react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { Button } from "./ui"
import { Compare, type Pair } from "./Compare"
import { OrderStep } from "./OrderStep"
import { defaultPair } from "./usage"
import { ratioText } from "./format"
import { listHash, markerHash, readPlace, useHash, type Step } from "./place"
import { StatusChip } from "./StatusChip"
import {
  activeMarker, approve, getState, isRunning, openMarker, readyRuns, reopen, requestReview, runQueue, statusOf, undoToast, useEditor, type Run,
} from "./store"
import { orderOf } from "../../demo/orders"

export const ToolbarSlot = createContext<HTMLDivElement | null>(null)
const Economics = lazy(() => import("./Economics"))

export function MarkerPage() {
  const hash = useHash(), place = readPlace(hash), id = useEditor(s => s.id), toast = useEditor(s => s.toast)
  // Danh sách không ghi trong địa chỉ là đang mở cả mã hay một sơ đồ, nên nhớ lại để các tab mở đúng chỗ cũ.
  const [whole, setWhole] = useState(place.whole)
  if (!place.list && place.whole !== whole) setWhole(place.whole)
  // Địa chỉ đổi thì mở sơ đồ ghi trong đó; đổi sơ đồ từ trong trang thì ghi lại địa chỉ.
  useEffect(() => {
    const { markers, id } = getState(), { id: next, ...rest } = readPlace(hash)
    if (!next || next === id) return
    if (markers.some(m => m.id === next)) openMarker(next)
    else history.replaceState(null, "", markerHash(id, rest))
  }, [hash])
  useEffect(() => {
    const { id: shown, ...rest } = readPlace(location.hash), { id } = getState()
    if (shown && shown !== id) history.replaceState(null, "", markerHash(id, rest))
  }, [id])
  useEffect(runQueue, [])
  return <>
    {place.list ? <><Header whole={whole} step="list" /><MarkerList /></> : <Editor whole={place.whole} step={place.step} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex justify-center px-4 text-[13px]">
      {toast && <span className="flex max-w-140 items-center gap-4 rounded bg-ink px-4 py-3 text-surface shadow-lg">{toast.text}
        {toast.undo && <button type="button" onClick={undoToast} className="pointer-events-auto cursor-pointer font-semibold whitespace-nowrap underline">Hoàn tác</button>}
      </span>}
    </div>
  </>
}

type StepProps = { whole: boolean; step: Step }

/** Màn giác cao vừa màn hình, trừ thanh điều hướng đang hiển thị. */
function Editor({ whole, step }: StepProps) {
  const code = useEditor(s => activeMarker(s).code), id = useEditor(s => s.id)
  if (step === "order" || step === "price") return <main className="workbench flex min-h-[calc(100dvh-var(--bar-height))] flex-col bg-surface">
    <OrderStep key={code} whole={whole} askPrice={step === "price"} header={buttons => <Header whole={whole} step="order">{buttons}</Header>} />
  </main>
  if (step === "cost") return <main className="workbench">
    <Suspense fallback={<p className="p-5" role="status">Đang tải chi phí…</p>}>
      <Economics key={code} header={buttons => <Header whole={whole} step="cost">{buttons}</Header>} />
    </Suspense>
  </main>
  const siblings = whole && <Siblings code={code} step={step} />
  if (step === "compare") return <main className="workbench min-h-[calc(100dvh-var(--bar-height))]"><Review key={id} whole={whole}>{siblings}</Review></main>
  return <main className="workbench flex flex-col md:h-[calc(100dvh-var(--bar-height))]">
    <Header whole={whole} step="marker"><SendForReview /><div className="marker-actions flex items-center"><MarkerActions /></div></Header>
    {siblings}
    <Marker />
  </main>
}

const steps = [["order", "Đơn, rập, vải"], ["marker", "Giác sơ đồ"], ["compare", "So sánh & duyệt"], ["cost", "Chi phí & lợi nhuận"]] as const

function Header({ whole, step, children }: { whole: boolean; step: Step | "list"; children?: ReactNode }) {
  const slot = useContext(ToolbarSlot)
  const id = useEditor(s => s.id), code = useEditor(s => activeMarker(s).code), name = useEditor(s => activeMarker(s).name)
  const order = orderOf(code), byOrder = step === "order" || step === "cost"
  if (!slot) return null
  return createPortal(<>
    <div className="identity" title={code + " · " + order.name}>
      <strong>{code}</strong>
      <small>{!byOrder && name + " · "}{order.recorded.length ? "Đơn mẫu" : order.name}</small>
    </div>
    <nav aria-label="Các bước">
      <a href={listHash} aria-current={step === "list" ? "page" : undefined}>Danh sách đơn hàng</a>
      {steps.map(([key, label]) => <a key={key} href={markerHash(id, { whole, step: key })}
        aria-current={key === step ? "step" : undefined}>{label}</a>)}
    </nav>
    {children && <div className="page-actions">{children}</div>}
  </>, slot)
}

/** Trạng thái của sơ đồ đang giác, và nút gửi sang bước duyệt. */
function SendForReview() {
  const status = useEditor(s => statusOf(activeMarker(s)))
  return <span className="review-state flex items-center gap-2">
    <StatusChip status={status} />
    {status === "done" && <Button kind="small" onClick={requestReview}>Gửi duyệt</Button>}
  </span>
}

/** Trang so sánh, duyệt: nút trên thanh áp dụng cho bản đang chọn ở khung bên phải. */
function Review({ whole, children }: { whole: boolean; children: ReactNode }) {
  const marker = useEditor(activeMarker), { runs, settings, review } = marker
  const ready = useMemo(() => readyRuns({ runs, settings }), [runs, settings])
  const [picked, setPicked] = useState<Pair>({}), usual = defaultPair(ready, review?.run)
  const keep = (run?: Run) => run && ready.includes(run) ? run : undefined
  const chosen = keep(picked.chosen) ?? usual.chosen
  const pair: Pair = { chosen, other: keep(picked.other) ?? defaultPair(ready, chosen?.id).other }
  const approved = !!chosen && review?.run === chosen.id && statusOf(marker) === "approved"
  return <>
    <Header whole={whole} step="compare">
      <StatusChip status={statusOf(marker)} />
      <div className="ml-auto flex">{approved
        ? <Button onClick={() => { setPicked(pair); reopen() }}>Mở lại để sửa</Button>
        : <Button kind="primary" disabled={!chosen || isRunning(marker)} onClick={() => { setPicked(pair); approve(chosen!.id) }}>
          <Check className="size-4" aria-hidden="true" />Duyệt</Button>}</div>
    </Header>
    {children}
    <Compare marker={marker} runs={ready} pair={pair} approved={approved} whole={whole} onPick={setPicked} />
  </>
}

/** Khi mở cả mã hàng: một hàng tab để chuyển qua lại giữa các sơ đồ của mã. */
function Siblings({ code, step }: { code: string; step: Step }) {
  const markers = useEditor(s => s.markers), id = useEditor(s => s.id)
  return <nav aria-label={`Các sơ đồ của mã ${code}`} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel px-4 py-1.5">
    {markers.filter(m => m.code === code).map(m => <a key={m.id} href={markerHash(m.id, { whole: true, step })} aria-current={m.id === id || undefined}
      className="flex min-h-8 shrink-0 items-center gap-1.75 rounded border border-transparent px-2.75 font-semibold whitespace-nowrap hover:bg-surface aria-[current]:border-accent aria-[current]:bg-surface aria-[current]:text-accent">
      {m.name}<span className="text-xs font-normal text-muted">{ratioText(m.ratio)}</span>
      {statusOf(m) === "approved" && <CircleCheck className="size-3.75 text-good" aria-label="Đã duyệt" />}
    </a>)}
  </nav>
}
