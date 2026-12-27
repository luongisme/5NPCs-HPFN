import { useEffect, useState } from "react"
import { getPlan, listPlans, pinPlan, type PlanRow } from "../../lib/api"
import { canContinue, canRerun, runHistory, pinnedFirst } from "./planHistory"
import { Button } from "./ui"
import { SidePanel } from "./SidePanel"
import { amountsText, num } from "./format"
import { defaults, fabricOf, setsPerPly } from "./layout"
import { dayName, type PastOrder } from "./pastOrders"
import { markerHash, orderId } from "./place"
import { directions, summarize } from "./presets"
import { clearPast, modes, openPast, useEditor } from "./store"
import { money } from "../../lib/format"
import { samples as originals } from "../../demo/orders"
import type { ChatTarget } from "../npcbot/api"

/** Các đơn mẫu, luôn nằm cuối lịch sử để mở lại số liệu gốc. */
const samples: PastOrder[] = originals.map(({ code, name, ordered, width, base }) =>
  ({ at: 0, code, name, ordered, base, fabric: { ...fabricOf(defaults), width }, price: null }))

type HistoryProps = { onClose: () => void; onChat?: (target: ChatTarget) => void }

export function openHistory(order: PastOrder, { onClose, onChat }: HistoryProps) {
  const code = openPast(order)
  if (!code) return
  if (onChat) onChat({ code })
  else location.hash = markerHash(orderId(code), { step: "order" })
  onClose()
}

/** Các đơn đã chốt, mới nhất ở trên. */
export function OrderHistory({ onClose, onChat }: HistoryProps) {
  const past = useEditor(s => s.past), days = [...Map.groupBy(past, p => dayName(p.at)), ["Mẫu", samples] as const]
  return <SidePanel title="Lịch sử đơn hàng" note="Kế hoạch trên máy chủ" onClose={onClose} chat={!!onChat}>
    <div className={`flex flex-1 flex-col gap-6 overflow-y-auto px-5 py-4 ${onChat ? "wrap-anywhere" : ""}`}>
      <ServerHistory onClose={onClose} onChat={onChat} />
      <h3 className="text-base font-semibold">Đơn trong trình duyệt này</h3>
      {!past.length && <p className="text-muted">Chưa có đơn nào. Đơn được lưu khi bạn nhập file, lập kế hoạch hoặc sửa xong rồi sang bước khác.</p>}
      {days.map(([day, list]) => <section key={day} aria-label={day}>
        <h3 className="border-b border-line pb-1.5 text-xs text-muted">{day}</h3>
        <ul>{list.map(order => <Entry key={`${order.at} ${order.code}`} order={order} onOpen={() => openHistory(order, { onClose, onChat })} />)}</ul>
      </section>)}
      {past.length > 0 && <button type="button" onClick={clearPast} className="self-start font-semibold text-accent hover:underline">Xóa lịch sử</button>}
    </div>
  </SidePanel>
}

function Entry({ order, onOpen }: { order: PastOrder; onOpen: () => void }) {
  const { at, code, name, ordered, fabric, price } = order
  return <li className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 border-b border-line py-3">
    <div>
      <strong className="text-[15px]">{code}</strong>{name !== code && <span className="text-muted"> · {name}</span>}<br />
      <strong>{num(setsPerPly(ordered))} sản phẩm</strong><br />
      <span className="text-muted">{amountsText(ordered)}<br />{summarize(fabric)}{price ? `, ${money(price)}/m` : ""}</span>
    </div>
    <div className="flex flex-col items-end justify-end gap-2">
      {at > 0 && <time dateTime={new Date(at).toISOString()} className="mb-auto text-xs text-muted">{new Date(at).toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })}</time>}
      <Button aria-label={`Mở lại đơn ${code}, ${num(setsPerPly(ordered))} sản phẩm`} onClick={onOpen}>Mở lại</Button>
    </div>
  </li>
}

const states = { queued: "Đang chờ", running: "Đang chạy", done: "Hoàn tất", stopped: "Đã dừng", failed: "Lỗi" }
const reason = (e: unknown) => e instanceof Error ? e.message : "Không đọc được kế hoạch."

/** Tên máy chủ tự đặt ("… · tự động") chỉ nhắc lại chiều vải. Tên khác, ví dụ "Đơn · 50 bộ", vẫn phải hiện. */
const ownName = (r: PlanRow) => r.order_name && r.name && !r.name.endsWith("· tự động") ? " · " + r.name : ""

export function AskButton({ row, rows, onChat, onClose }: HistoryProps & { row: PlanRow; rows: PlanRow[] }) {
  if (!onChat) return null
  return <Button kind="small" disabled={!canRerun(row)} onClick={() => {
    onChat({ plan: row, list: rows })
    onClose()
  }}>Hỏi về đơn này</Button>
}

function ServerHistory({ onClose, onChat }: HistoryProps) {
  const [rows, setRows] = useState<PlanRow[]>(), [error, setError] = useState("")
  const [available, setAvailable] = useState(new Set<string>()), [pending, setPending] = useState("")
  const settings = useEditor(s => s.settings[s.code])
  useEffect(() => {
    const controller = new AbortController(), { signal } = controller
    listPlans(signal).then(async list => {
      if (signal.aborted) return
      setRows(list)
      // best chỉ tính phương án hợp lệ. Kế hoạch lỗi vẫn có thể giữ phương án.
      for (const row of list) if (!row.best && canRerun(row) && !signal.aborted) {
        const plan = await getPlan(row.plan_id, signal)
        if (plan.options.length) setAvailable(prev => new Set(prev).add(row.plan_id))
      }
    }).catch(e => { if (!signal.aborted) setError(reason(e)) })
    return () => controller.abort()
  }, [])
  async function act(row: PlanRow, action: "pin" | "rerun" | "continue" | "open") {
    if (pending) return
    setPending(row.plan_id)
    setError("")
    try {
      if (action === "pin") {
        const change = await pinPlan(row.plan_id, !row.pinned)
        setRows(rows!.map(r => r === row ? { ...r, ...change } : r))
        return
      }
      await runHistory(row, action, onClose)
    } catch (e) { setError(reason(e)) }
    finally { setPending("") }
  }
  return <section className="grid min-w-0 gap-2">
    <p className="text-muted">Chạy tiếp thêm {settings.minutes} phút. Chạy lại dùng đơn gốc và thiết lập đang mở.</p>
    {error && <p role="alert" className="text-bad">{error}</p>}
    {!rows && !error && <p role="status">Đang tải…</p>}
    {rows && !rows.length && <p>Chưa có kế hoạch.</p>}
    {rows && pinnedFirst(rows).map(r => <article key={r.plan_id} className="grid gap-1 border-b border-line py-2">
      <strong>{r.pinned && "Đã ghim · "}{r.order_name ?? r.name}</strong>
      <p className="text-xs text-muted">{directions[modes.indexOf(r.mode)].name}{ownName(r)} · <time dateTime={r.created}>{r.created ? new Date(r.created).toLocaleString("vi-VN") : "–"}</time></p>
      <p>{r.efficiency == null ? "–" : num(r.efficiency, 2) + " %"} · {r.total_m == null ? "–" : num(r.total_m, 3) + " m"} · {states[r.state]}</p>
      <fieldset disabled={!!pending} className="flex min-w-0 flex-wrap gap-1">
        <AskButton row={r} rows={rows} onChat={onChat} onClose={onClose} />
        <Button kind="small" onClick={() => act(r, "open")}>Mở</Button>
        <Button kind="small" onClick={() => act(r, "pin")}>{r.pinned ? "Bỏ ghim" : "Ghim"}</Button>
        {canContinue(r, !!r.best || available.has(r.plan_id)) && <Button kind="small" onClick={() => act(r, "continue")}>Chạy tiếp</Button>}
        {canRerun(r) && <Button kind="small" onClick={() => act(r, "rerun")}>Chạy lại</Button>}
      </fieldset>
    </article>)}
  </section>
}
