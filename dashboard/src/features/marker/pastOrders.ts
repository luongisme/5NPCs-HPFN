import { samePreset } from "./presets"
import type { Fabric } from "./layout"
import { type Order, type OrderPiece, type Ratio } from "../../lib/plan"

/** Một lần chốt đơn. `pieces` chỉ có ở mã nhập từ file, để mở lại được sau khi tải lại trang. */
export type PastOrder = {
  /** Lúc chốt, mili giây. */
  at: number
  code: string
  name: string
  ordered: Ratio
  fabric: Fabric
  price: number | null
  base?: Order
  pieces?: OrderPiece[]
}

const storageKey = "hpfn-past-orders", limit = 30

export function loadPast(): PastOrder[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "[]")
    return Array.isArray(saved) ? saved.filter(p => typeof p?.code === "string" && p.at > 0 && p.ordered && p.fabric) : []
  } catch {
    return []
  }
}
/** Trả về false khi trình duyệt không cho lưu. */
export function storePast(past: PastOrder[]) {
  try {
    localStorage.setItem(storageKey, JSON.stringify(past))
    return true
  } catch {
    return false
  }
}

export const sameOrder = (a: PastOrder, b: PastOrder) =>
  a.code === b.code && Object.keys({ ...a.ordered, ...b.ordered }).every(size => a.ordered[size] === b.ordered[size]) && samePreset(a, b)
/** Đơn mới chốt đứng đầu; chốt lại đúng đơn cũ thì chỉ đổi giờ. */
export const addPast = (past: PastOrder[], entry: PastOrder) => [entry, ...past.filter(p => !sameOrder(p, entry))].slice(0, limit)

/** Tên ngày để gom các đơn: Hôm nay, Hôm qua, hoặc ngày tháng. */
export function dayName(at: number, now = Date.now()) {
  const day = new Date(at).toDateString(), yesterday = new Date(now)
  yesterday.setDate(yesterday.getDate() - 1)
  if (day === new Date(now).toDateString()) return "Hôm nay"
  return day === yesterday.toDateString() ? "Hôm qua" : new Date(at).toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric" })
}
