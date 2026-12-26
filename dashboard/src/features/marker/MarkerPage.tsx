import { useEffect, useMemo, useState, type ReactNode } from "react"
import { Check, ChevronLeft, CircleCheck } from "lucide-react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { Button } from "./ui"
import { Compare, type Pair } from "./Compare"
import { defaultPair } from "./usage"
import { ratioText } from "./format"
import { listHash, markerHash, readPlace, useHash } from "./place"
import { StatusChip } from "./StatusChip"
import {
  activeMarker, approve, getState, isRunning, openMarker, readyRuns, reopen, requestReview, runQueue, statusOf, useEditor, type Run,
} from "./store"

/** Trang giác sơ đồ, so sánh và duyệt, cùng danh sách sơ đồ, chạy bằng hai đơn mẫu của đề. */
export function MarkerPage() {
  const hash = useHash(), place = readPlace(hash), id = useEditor(s => s.id), toast = useEditor(s => s.toast)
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
    {place.list ? <MarkerList /> : <Editor whole={place.whole} compare={place.compare} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex justify-center px-4 text-[13px]">
      {toast && <span className="max-w-140 rounded bg-ink px-4 py-3 text-surface shadow-lg">{toast}</span>}
    </div>
  </>
}

type StepProps = { whole: boolean; compare: boolean }

/** Màn giác cao vừa màn hình, trừ thanh menu 69px ở trên; trang so sánh thì cuộn. */
function Editor({ whole, compare }: StepProps) {
  const code = useEditor(s => activeMarker(s).code), id = useEditor(s => s.id)
  const siblings = whole && <Siblings code={code} compare={compare} />
  if (compare) return <main className="workbench min-h-[calc(100dvh-69px)]"><Review key={id} whole={whole}>{siblings}</Review></main>
  return <main className="workbench flex flex-col md:h-[calc(100dvh-69px)]">
    <Header whole={whole} compare={false}><SendForReview /><div className="ml-auto flex flex-wrap items-center gap-2"><MarkerActions /></div></Header>
    {siblings}
    <Marker />
  </main>
}

function Header({ whole, compare, children }: StepProps & { children: ReactNode }) {
  const id = useEditor(s => s.id), code = useEditor(s => activeMarker(s).code), name = useEditor(s => activeMarker(s).name)
  const steps = [["Giác sơ đồ", false], ["So sánh, duyệt", true]] as const
  return <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
    <a href={listHash} className="flex min-h-9 items-center gap-1.5 font-medium whitespace-nowrap text-accent hover:underline">
      <ChevronLeft className="size-4.25" aria-hidden="true" />Danh sách sơ đồ
    </a>
    <h1 className="border-l border-line pl-4 text-[15px] whitespace-nowrap">{code} · {name}</h1>
    <span className="text-xs text-muted">Đơn mẫu</span>
    <nav aria-label="Các bước" className="-my-2 flex self-stretch">
      {steps.map(([label, step]) => <a key={label} href={markerHash(id, { whole, compare: step })} aria-current={step === compare ? "step" : undefined}
        className="flex min-h-12 items-center border-b-3 border-transparent px-3 pt-0.75 whitespace-nowrap text-muted hover:text-ink aria-[current]:border-accent aria-[current]:font-semibold aria-[current]:text-ink">
        {label}</a>)}
    </nav>
    {children}
  </div>
}

/** Trạng thái của sơ đồ đang giác, và nút gửi sang bước duyệt. */
function SendForReview() {
  const status = useEditor(s => statusOf(activeMarker(s)))
  return <span className="flex items-center gap-2">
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
    <Header whole={whole} compare>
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
function Siblings({ code, compare }: { code: string; compare: boolean }) {
  const markers = useEditor(s => s.markers), id = useEditor(s => s.id)
  return <nav aria-label={`Các sơ đồ của mã ${code}`} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel px-4 py-1.5">
    {markers.filter(m => m.code === code).map(m => <a key={m.id} href={markerHash(m.id, { whole: true, compare })} aria-current={m.id === id || undefined}
      className="flex min-h-8 shrink-0 items-center gap-1.75 rounded border border-transparent px-2.75 font-semibold whitespace-nowrap hover:bg-surface aria-[current]:border-accent aria-[current]:bg-surface aria-[current]:text-accent">
      {m.name}<span className="text-xs font-normal text-muted">{ratioText(m.ratio)}</span>
      {statusOf(m) === "approved" && <CircleCheck className="size-3.75 text-good" aria-label="Đã duyệt" />}
    </a>)}
  </nav>
}
