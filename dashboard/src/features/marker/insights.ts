import type { Mode, OptionDetail, PlanRow } from "../../lib/api"
import { money } from "../../lib/format"
import { num } from "./format"

type Context = {
  row: PlanRow
  rows: PlanRow[]
  detail: OptionDetail
  manual?: number
  price: number
  threshold: number | null
}

type Insight = {
  kind: "saved" | "direction" | "waste" | "thin" | "price"
  value: string
  text: string
  action: string
  tone: "good" | "bad" | "warn"
}

const direction: Record<Mode, string> = { free: "hai chiều", one: "một chiều cả sơ đồ", set: "một chiều theo bó" }

function directionEffect({ row, rows, detail }: Context): Insight | undefined {
  const { max_sets, max_plies, table_len } = row.limits
  const comparable = rows.filter(r => row.order_key && r.order_key === row.order_key && r.mode !== row.mode
    && r.order_name?.replace(/, đã đổi$/, "") === row.order_name?.replace(/, đã đổi$/, "")
    && r.max_minutes === row.max_minutes && r.limits.max_sets === max_sets && r.limits.max_plies === max_plies
    && r.limits.table_len === table_len && r.total_m != null)
  const other = comparable.find(r => r.mode === (row.mode === "free" ? "one" : "free")) ?? comparable[0]
  if (!other || other.total_m == null || detail.metrics.total_m == null) return
  const delta = other.total_m - detail.metrics.total_m
  if (Math.abs(delta) < 0.05) return
  const method = row.mode === "free" ? "Cho xoay hai chiều" : "Xếp " + direction[row.mode]
  return { kind: "direction", value: num(Math.abs(delta), 1) + " m", tone: delta > 0 ? "good" : "bad",
    text: method + (delta > 0 ? " bớt vải" : " tốn thêm vải") + " so với " + direction[other.mode] + ".",
    action: "Chỉ khóa một chiều khi vải có tuyết" }
}

/** Hiệu suất từng sơ đồ là phần trăm diện tích dùng được. Nhân cả số lớp trước khi so vải thừa. */
export function insights(context: Context) {
  const { detail, manual, price, threshold } = context
  const { total_m, waste_m } = detail.metrics
  const lines: Insight[] = []
  if (detail.key !== "C" && manual != null && total_m != null && manual > total_m && price > 0) {
    const saved = manual - total_m
    lines.push({ kind: "saved", value: num(saved, 3) + " m", tone: "good",
      text: "Tiết kiệm " + money(saved * price) + " tiền vải so với ghép tay trừ lùi (C).",
      action: "Duyệt phương án này" })
  }
  const effect = directionEffect(context)
  if (effect) lines.push(effect)
  const waste = detail.markers.map(m => ({
    id: m.marker_id, metres: m.length_m * m.spreads.reduce((n, p) => n + p, 0) * (1 - m.efficiency / 100),
  })).sort((a, b) => b.metres - a.metres)
  if (waste_m > 0 && waste[0]?.metres > 0 && detail.markers.every(m => m.efficiency != null && m.length_m != null)) {
    lines.push({ kind: "waste", value: num(waste[0].metres, 3) + " m", tone: "warn",
      text: "Sơ đồ " + waste[0].id + " thừa nhiều nhất, chiếm " + num(waste[0].metres / waste_m * 100, 1) + " % tổng vải thừa.",
      action: "Xem lại sơ đồ này trước khi trải" })
  }
  const thin = detail.markers.flatMap(m => m.spreads).filter(n => n === 1 || n === 2).length
  if (thin) lines.push({ kind: "thin", value: num(thin) + " bàn", tone: "warn",
    text: "Mỗi bàn này chỉ trải 1 hoặc 2 lớp.", action: "Gộp hoặc tăng lớp nếu xưởng cho phép" })
  if (threshold != null && threshold > 0) lines.push({ kind: "price", value: num(threshold * 100, 1) + " %", tone: "warn",
    text: "Giá vải tăng đến mức này thì hết phần lãi tăng thêm.", action: "Chốt giá vải trước khi ký đơn" })
  return lines
}
