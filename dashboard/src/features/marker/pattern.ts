import { bounds, signedArea } from "./geometry"
import { cm } from "./format"
import { usableWidth, type Piece, type Settings } from "./layout"
import { sortedSizes, type Ratio } from "../../lib/plan"

export type Check = { ok: boolean; title: string; note: string }

/** Kiểm tra rập trước khi giác, tính từ hình của các cỡ có đặt. */
export function checkPattern(list: Piece[], ordered: Ratio, settings: Settings): Check[] {
  const used = Object.keys(ordered).filter(size => ordered[size] > 0), label = (p: Piece) => `${p.name} cỡ ${p.size}`
  const open = list.filter(p => p.points.length < 3 || Math.abs(signedArea(p.points)) < 1)
  const missing = [...new Set(list.map(p => p.name))].filter(name => used.some(size => !list.some(p => p.name === name && p.size === size)))

  const measured = list.filter(p => used.includes(p.size)).map(piece => {
    const box = bounds(piece.points)
    return { piece, length: box.right - box.left, height: box.bottom - box.top }
  })
  type Measured = (typeof measured)[number]
  const largest = (rows: Measured[], side: "length" | "height") =>
    rows.reduce<Measured | undefined>((best, row) => !best || row[side] > best[side] ? row : best, undefined)
  const tallest = largest(measured, "height"), longest = largest(measured.filter(m => m.piece.size === "M"), "length") ?? largest(measured, "length")
  const width = usableWidth(settings), needed = tallest?.height ?? 0
  const reach = longest?.length ?? 0

  return [
    open.length ? { ok: false, title: "Đường bao bị hở", note: open.map(label).join(", ") }
      : { ok: true, title: "Đường bao kín", note: `Đủ ${list.length} hình` },
    missing.length ? { ok: false, title: "Thiếu cỡ", note: missing.join(", ") }
      : { ok: true, title: "Đủ cỡ đã đặt", note: used.join(", ") || "Chưa đặt cỡ nào" },
    !width ? { ok: false, title: "Chưa có khổ vải", note: "Nhập khổ vải để kiểm tra rập." }
      : tallest && needed > width + 0.01
      ? { ok: false, title: "Rập rộng hơn khổ vải", note: `${label(tallest.piece)} cần ${cm(needed)} cm, khổ dùng được ${cm(width)} cm` }
      : { ok: true, title: "Vừa khổ vải", note: tallest ? `Rộng nhất là ${label(tallest.piece)}, ${cm(tallest.height)} cm` : "" },
    longest && reach > settings.maxLength + 0.01
      ? { ok: false, title: "Rập dài hơn sơ đồ", note: `${label(longest.piece)} cần ${cm(reach)} cm, sơ đồ dài tối đa ${cm(settings.maxLength)} cm` }
      : { ok: true, title: "Kích thước theo cm", note: longest ? `${label(longest.piece)} dài ${cm(longest.length)} cm` : "" },
  ]
}

export type Kind = { name: string; quantity: number; piece: Piece }
/** Mỗi loại chi tiết một hình, vẽ ở cỡ M nếu có, mảnh lớn đứng trước. */
export function kindsOf(list: Piece[]) {
  const size = ["M" as const, ...sortedSizes(list.map(p => p.size))].find(s => list.some(p => p.size === s))!
  const kinds = [...Map.groupBy(list.filter(p => p.size === size), p => p.name)]
    .map(([name, same]): Kind => ({ name, quantity: same.reduce((sum, p) => sum + p.quantity, 0), piece: same[0] }))
    .sort((a, b) => b.piece.area - a.piece.area)
  return { size, kinds, perSet: kinds.reduce((sum, k) => sum + k.quantity, 0) }
}
