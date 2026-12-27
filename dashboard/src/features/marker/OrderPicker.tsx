import { useRef } from "react"
import { orders } from "../../demo/orders"
import { importFile } from "./OrderStep"
import { pickerHash, readPlace } from "./place"
import { useEditor } from "./store"

export function OrderPicker() {
  const code = useEditor(s => s.code), measuring = useEditor(s => s.tool === "ruler")
  const input = useRef<HTMLInputElement>(null)
  return <>
    <select className="order-picker" aria-label="Chọn đơn hàng" disabled={measuring} value={code}
      onChange={e => {
        const next = e.target.value
        if (next) location.hash = pickerHash(next, location.hash)
        else input.current?.click()
      }}>
      {[true, false].map(sample => <optgroup key={String(sample)} label={sample ? "Đơn mẫu" : "Đơn của bạn"}>
        {orders.filter(o => o.sample === sample).map(o => <option key={o.code} value={o.code}>
          {o.name === o.code ? o.code : o.code + " · " + o.name}
        </option>)}
      </optgroup>)}
      <option value="">Tải đơn lên…</option>
    </select>
    <input ref={input} type="file" accept=".json,.xlsx,.csv" hidden aria-label="Tải đơn lên"
      onChange={e => {
        const file = e.target.files?.[0]
        e.target.value = ""
        if (file) void importFile(file, code, readPlace(location.hash).whole)
      }} />
  </>
}
