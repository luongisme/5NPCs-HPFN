import type { OptionDetail, PlanRow, ServerOrder } from "../../lib/api"
import { amountsText, cm, num } from "./format"
import { directions } from "./presets"
import { byEfficiency } from "./savedPlans"
import { modes } from "./store"

// So theo tên cỡ, không phụ thuộc thứ tự máy chủ trả về hay cách viết số trên màn hình.
function requestOf(order: ServerOrder) {
  const sizes = order.order.filter(r => r.quantity > 0).sort((a, b) => a.size.localeCompare(b.size))
  const amounts = Object.fromEntries(sizes.map(r => [r.size, r.quantity]))
  return { width: order.width, amounts, key: JSON.stringify(amounts), count: sizes.reduce((sum, r) => sum + r.quantity, 0) }
}
type Request = ReturnType<typeof requestOf>

function differences(row: PlanRow, order: Request, other: PlanRow, variant: Request) {
  const changes: string[] = []
  if (variant.width !== order.width) changes.push("Khổ " + cm(variant.width, variant.width % 10 ? 1 : 0) + " cm")
  if (variant.count !== order.count) changes.push("Số lượng " + num(variant.count) + " sản phẩm")
  else if (variant.key !== order.key) changes.push("Số lượng từng cỡ " + amountsText(variant.amounts))
  if (other.mode !== row.mode) changes.push(directions[modes.indexOf(other.mode)].name)
  const { table_len, max_plies, max_sets } = other.limits
  if (table_len !== row.limits.table_len)
    changes.push(table_len == null ? "Dài bàn tự động" : "Bàn dài " + (table_len / 1000).toLocaleString("vi-VN") + " m")
  if (max_plies !== row.limits.max_plies)
    changes.push(max_plies == null ? "Số lớp tự động" : "Tối đa " + num(max_plies) + " lớp mỗi bàn")
  if (max_sets !== row.limits.max_sets)
    changes.push(max_sets == null ? "Số bộ tự động" : "Tối đa " + num(max_sets) + " bộ mỗi sơ đồ")
  return changes.join(", ")
}

/** So từng sản phẩm theo số lượng của chính lần chạy đó, kể cả khi tổng vải tăng. */
export function changeRows(row: PlanRow, order: ServerOrder, metrics: Pick<OptionDetail["metrics"], "total_m" | "efficiency">,
  rows: PlanRow[], orders: ReadonlyMap<string, ServerOrder | undefined>) {
  const selected = requestOf(order), base = metrics.total_m / selected.count
  function entry(id: string, label: string, efficiency: number, total: number, count: number) {
    const perUnit = total / count, delta = perUnit - base
    return { id, label, efficiency, total, perUnit, delta, percent: delta / base * 100,
      tone: delta < 0 ? "text-good" : delta > 0 ? "text-bad" : "" }
  }
  if (!Number.isFinite(base) || base <= 0) return []
  const current = entry(row.plan_id, "Bản đang chọn", metrics.efficiency, metrics.total_m, selected.count)
  const requests = new Map([[row.order_key || row.plan_id, selected]])
  for (const [key, variant] of orders) if (variant) requests.set(key, requestOf(variant))
  const seen = new Set<string>()
  const others = []
  for (const other of [...rows].sort(byEfficiency)) {
    if (other.max_minutes !== row.max_minutes || other.total_m == null || other.efficiency == null) continue
    const variant = requests.get(other.order_key || other.plan_id)
    if (!variant?.count) continue
    const combination = JSON.stringify([variant.width, variant.amounts, other.mode, other.limits.table_len,
      other.limits.max_plies, other.limits.max_sets])
    if (seen.has(combination)) continue
    seen.add(combination)
    const label = differences(row, selected, other, variant)
    if (label) others.push(entry(other.plan_id, label, other.efficiency, other.total_m, variant.count))
  }
  others.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta))
  return [current, ...others.slice(0, 5)]
}
