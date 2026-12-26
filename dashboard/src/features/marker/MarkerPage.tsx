import { useState } from "react"
import { ChevronLeft } from "lucide-react"
import Marker, { MarkerActions } from "./Marker"
import { MarkerList } from "./MarkerList"
import { activeMarker, useEditor } from "./store"

/** Trang giác sơ đồ, chạy bằng đơn mẫu 228. Cao vừa màn hình, trừ thanh menu 69px ở trên. */
export function MarkerPage() {
  const [listing, setListing] = useState(false)
  const name = useEditor(s => activeMarker(s).name), toast = useEditor(s => s.toast)
  return <main className="workbench flex flex-col md:h-[calc(100dvh-69px)]">
    <div className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
      <button type="button" onClick={() => setListing(true)} className="flex min-h-9 items-center gap-1.5 font-medium whitespace-nowrap text-accent hover:underline">
        <ChevronLeft className="size-4.25" aria-hidden="true" />Danh sách sơ đồ
      </button>
      <h1 className="border-l border-line pl-4 text-[15px] whitespace-nowrap">228 · {name}</h1>
      <span className="text-xs text-muted">Đơn mẫu</span>
      <div className="ml-auto flex flex-wrap items-center gap-2"><MarkerActions /></div>
    </div>
    <Marker />
    {listing && <MarkerList onClose={() => setListing(false)} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex justify-center px-4">
      {toast && <span className="max-w-140 rounded bg-ink px-4 py-3 text-surface shadow-lg">{toast}</span>}
    </div>
  </main>
}
