// Đúng mẫu JSON của đề chung kết: file đề (Order) và kết quả lõi trả về (Plan).
export const sizes = ["XXS", "XS", "S", "M", "L", "XL", "XXL", "XXXL"]
export type Size = string

export function sortedSizes(names: Iterable<string>) {
  const rank = (s: string) => {
    const i = sizes.indexOf(s === "2XL" ? "XXL" : s === "3XL" ? "XXXL" : s)
    return i >= 0 ? i : Number.isFinite(+s) ? sizes.length : sizes.length + 1
  }
  return [...new Set(names)].sort((a, b) => rank(a) - rank(b) || Number(a) - Number(b) || 0)
}
export type Ratio = Record<Size, number>
export type Point = [number, number]

export type OrderPiece = { id: string; size: Size; quantity: number; vertices: Point[] }
/** Cỡ vắng mặt trong `order` nghĩa là không đặt. */
export type Order = { W: number; order: Ratio; pieces: OrderPiece[]; estimated?: string[] }

/** `spreads` là số lớp của từng lần trải sơ đồ này. */
export type PlanMarker = { marker_id: string | number; spreads: number[] }
export type Placement = {
  marker_id: string | number
  set_id: string | number
  size: Size
  piece_id: string
  vertices: Point[]
}
/** Mỗi sơ đồ ghi vị trí một lần, không nhân theo số lớp. */
export type Plan = { markers: PlanMarker[]; placements: Placement[] }

export type MarkerSummary = { id: string | number; ratio: Ratio; plies: number; length: number }

/** Tỷ lệ cỡ, tổng số lớp và chiều dài (mm) của từng sơ đồ. */
export function summarize(plan: Plan): MarkerSummary[] {
  return plan.markers.map(({ marker_id, spreads }) => {
    const sets = new Map<string | number, Size>()
    let length = 0
    for (const p of plan.placements) {
      if (p.marker_id !== marker_id) continue
      sets.set(p.set_id, p.size)
      for (const [x] of p.vertices) length = Math.max(length, x)
    }
    const ratio: Ratio = Object.create(null)
    for (const size of sets.values()) ratio[size] = (ratio[size] ?? 0) + 1
    return { id: marker_id, ratio, plies: spreads.reduce((sum, n) => sum + n, 0), length }
  })
}
