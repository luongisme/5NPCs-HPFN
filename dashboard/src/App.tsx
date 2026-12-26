import { useState } from "react"
import { ChevronLeft } from "lucide-react"
import Placeholder from "./components/Placeholder"
import Marker, { MarkerActions } from "./features/marker/Marker"
import { MarkerList } from "./features/marker/MarkerList"
import { activeMarker, useEditor } from "./features/marker/store"

const steps = ["Đơn, rập, vải", "Giác sơ đồ", "So sánh, duyệt"]

export default function App() {
  const [step, setStep] = useState(1), [listing, setListing] = useState(false)
  const name = useEditor(s => activeMarker(s).name), toast = useEditor(s => s.toast)
  return <div className="flex min-h-dvh flex-col md:h-dvh">
    <header className="flex min-h-14 shrink-0 flex-wrap items-stretch gap-x-3 border-b border-line bg-white px-3 xl:gap-x-5 xl:px-4">
      <button type="button" onClick={() => setListing(true)} className="flex items-center gap-1.5 font-medium whitespace-nowrap text-accent hover:underline">
        <ChevronLeft className="size-4.25" aria-hidden="true" />Danh sách sơ đồ
      </button>
      <div className="flex flex-col justify-center border-l border-line pl-3 whitespace-nowrap xl:pl-5">
        <strong className="text-[15px]">228 · {name}</strong>
        <span className="text-xs text-muted">Quần jean, vải chính</span>
      </div>
      <nav aria-label="Các bước" className="flex overflow-x-auto">
        {steps.map((text, i) => <button key={text} type="button" aria-current={i === step ? "page" : undefined} onClick={() => setStep(i)}
          className="min-h-11 border-y-3 border-transparent px-2 font-medium whitespace-nowrap text-muted hover:text-ink aria-[current]:border-b-accent aria-[current]:font-semibold aria-[current]:text-ink xl:px-3">
          {i + 1}&ensp;{text}
        </button>)}
      </nav>
      {step === 1 && <div className="ml-auto flex flex-wrap items-center gap-2 py-2"><MarkerActions /></div>}
    </header>
    {step === 0 && <Placeholder title={steps[0]} items={["Số lượng theo cỡ, nhập tay hoặc dán từ Excel", "Kiểm tra rập", "Khổ vải, ràng buộc và điều kiện chạy"]} />}
    {step === 1 && <Marker />}
    {step === 2 && <Placeholder title={steps[2]} items={["Đặt hai lần chạy cạnh nhau để so", "Định mức và lượng vải cần", "Duyệt và xuất file"]} />}
    {listing && <MarkerList onClose={() => setListing(false)} />}
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-6 z-10 flex justify-center px-4">
      {toast && <span className="max-w-140 rounded bg-ink px-4 py-3 text-white shadow-lg">{toast}</span>}
    </div>
  </div>
}
