import { Button } from "./ui"
import { SidePanel } from "./SidePanel"
import { amountsText, num } from "./format"
import { defaults, fabricOf, setsPerPly } from "./layout"
import { dayName, type PastOrder } from "./pastOrders"
import { markerHash } from "./place"
import { summarize } from "./presets"
import { clearPast, openPast, useEditor } from "./store"
import { money } from "../../lib/format"
import { orders } from "../../demo/orders"

/** Hai đơn của đề, luôn nằm cuối lịch sử để mở lại số liệu gốc. */
const samples: PastOrder[] = orders.filter(o => o.recorded.length).map(({ code, name, ordered, width }) =>
  ({ at: 0, code, name, ordered, fabric: { ...fabricOf(defaults), width }, price: null }))

/** Các đơn đã chốt, mới nhất ở trên. */
export function OrderHistory({ onClose }: { onClose: () => void }) {
  const past = useEditor(s => s.past), days = [...Map.groupBy(past, p => dayName(p.at)), ["Đơn mẫu", samples] as const]
  function open(order: PastOrder) {
    const id = openPast(order)
    if (!id) return
    location.hash = markerHash(id, { step: "order" })
    onClose()
  }
  return <SidePanel title="Lịch sử đơn hàng" note="Lưu trong trình duyệt này" onClose={onClose}>
    <div className="flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-4">
      {!past.length && <p className="text-muted">Chưa có đơn nào. Đơn được lưu khi bạn nhập file, bấm Tiếp tục giác hoặc sửa xong rồi sang bước khác.</p>}
      {days.map(([day, list]) => <section key={day} aria-label={day}>
        <h3 className="border-b border-line pb-1.5 text-xs text-muted">{day}</h3>
        <ul>{list.map(order => <Entry key={`${order.at} ${order.code}`} order={order} onOpen={() => open(order)} />)}</ul>
      </section>)}
      {past.length > 0 && <button type="button" onClick={clearPast} className="self-start font-semibold text-accent hover:underline">Xóa lịch sử</button>}
    </div>
  </SidePanel>
}

function Entry({ order, onOpen }: { order: PastOrder; onOpen: () => void }) {
  const { at, code, name, ordered, fabric, price } = order
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-line py-3">
    <div>
      <strong className="text-[15px]">{code}</strong> <span className="text-muted">{name}</span><br />
      <strong>{num(setsPerPly(ordered))} sản phẩm</strong><br />
      <span className="text-muted">{amountsText(ordered)}<br />{summarize(fabric)}{price ? `, ${money(price)}/m` : ""}</span>
    </div>
    <div className="flex flex-col items-end justify-end gap-2">
      {at > 0 && <time dateTime={new Date(at).toISOString()} className="mb-auto text-xs text-muted">{new Date(at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</time>}
      <Button aria-label={`Mở lại đơn ${code}, ${num(setsPerPly(ordered))} sản phẩm`} onClick={onOpen}>Mở lại</Button>
    </div>
  </li>
}
