import { useEffect } from "react"
import { ChevronLeft, CircleCheck } from "lucide-react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { Button } from "./ui"
import { ratioText } from "./format"
import { listHash, markerHash, readPlace, useHash } from "./place"
import { StatusChip } from "./StatusChip"
import { activeMarker, getState, openMarker, reopen, review, runQueue, statusOf, useEditor } from "./store"

/** Trang giác sơ đồ và danh sách sơ đồ, chạy bằng hai đơn mẫu của đề. */
export function MarkerPage() {
  const hash = useHash(), place = readPlace(hash), id = useEditor(s => s.id), toast = useEditor(s => s.toast)
  // Địa chỉ đổi thì mở sơ đồ ghi trong đó; đổi sơ đồ từ trong trang thì ghi lại địa chỉ.
  useEffect(() => {
    const { markers, id } = getState(), { id: next, whole } = readPlace(hash)
    if (!next || next === id) return
    if (markers.some(m => m.id === next)) openMarker(next)
    else history.replaceState(null, "", markerHash(id, whole))
  }, [hash])
  useEffect(() => {
    const { id: shown, whole } = readPlace(location.hash), { id } = getState()
    if (shown && shown !== id) history.replaceState(null, "", markerHash(id, whole))
  }, [id])
  useEffect(runQueue, [])
  return <>
    {place.list ? <MarkerList /> : <Editor whole={place.whole} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex justify-center px-4 text-[13px]">
      {toast && <span className="max-w-140 rounded bg-ink px-4 py-3 text-surface shadow-lg">{toast}</span>}
    </div>
  </>
}

/** Cao vừa màn hình, trừ thanh menu 69px ở trên. */
function Editor({ whole }: { whole: boolean }) {
  const code = useEditor(s => activeMarker(s).code), name = useEditor(s => activeMarker(s).name)
  return <main className="workbench flex flex-col md:h-[calc(100dvh-69px)]">
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
      <a href={listHash} className="flex min-h-9 items-center gap-1.5 font-medium whitespace-nowrap text-accent hover:underline">
        <ChevronLeft className="size-4.25" aria-hidden="true" />Danh sách sơ đồ
      </a>
      <h1 className="border-l border-line pl-4 text-[15px] whitespace-nowrap">{code} · {name}</h1>
      <span className="text-xs text-muted">Đơn mẫu</span>
      <Review />
      <div className="ml-auto flex flex-wrap items-center gap-2"><MarkerActions /></div>
    </div>
    {whole && <Siblings code={code} />}
    <Marker />
  </main>
}

/** Trạng thái của sơ đồ và một nút cho bước tiếp theo. */
function Review() {
  const status = useEditor(s => statusOf(activeMarker(s)))
  return <span className="flex items-center gap-2">
    <StatusChip status={status} />
    {status === "done" && <Button kind="small" onClick={() => review(false)}>Gửi duyệt</Button>}
    {status === "review" && <Button kind="small" onClick={() => review(true)}>Duyệt</Button>}
    {status === "approved" && <Button kind="small" onClick={reopen}>Bỏ duyệt</Button>}
  </span>
}

/** Khi mở cả mã hàng: một hàng tab để chuyển qua lại giữa các sơ đồ của mã. */
function Siblings({ code }: { code: string }) {
  const markers = useEditor(s => s.markers), id = useEditor(s => s.id)
  return <nav aria-label={`Các sơ đồ của mã ${code}`} className="flex shrink-0 gap-1 overflow-x-auto border-b border-line bg-panel px-4 py-1.5">
    {markers.filter(m => m.code === code).map(m => <a key={m.id} href={markerHash(m.id, true)} aria-current={m.id === id || undefined}
      className="flex min-h-8 shrink-0 items-center gap-1.75 rounded border border-transparent px-2.75 font-semibold whitespace-nowrap hover:bg-surface aria-[current]:border-accent aria-[current]:bg-surface aria-[current]:text-accent">
      {m.name}<span className="text-xs font-normal text-muted">{ratioText(m.ratio)}</span>
      {statusOf(m) === "approved" && <CircleCheck className="size-3.75 text-good" aria-label="Đã duyệt" />}
    </a>)}
  </nav>
}
