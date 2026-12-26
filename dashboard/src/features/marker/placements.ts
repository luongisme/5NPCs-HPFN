import { keyOf, pieces } from "../../demo/orders"
import type { Placed } from "../../lib/api"
import { nextId, type Item } from "./layout"

// Không đánh số lại khi trả một bản sao về khay hoặc máy đổi thứ tự.
const identity = (set: number, piece: string, copy: number) => JSON.stringify([set, piece, copy])

export function fromPlacements(code: string, placements: Placed[], previous?: Item[]): Item[] {
  if (previous) {
    const byId = new Map(placements.map(p =>
      [identity(p.set_id, keyOf(code, { size: p.size, id: p.piece_id }), p.copy), p]))
    if (byId.size !== previous.length || byId.size !== placements.length) throw Error("Số chi tiết máy trả về không khớp.")
    return previous.map(item => {
      const p = byId.get(identity(item.set, item.piece, item.copy))
      if (!p) throw Error("Máy trả thiếu chi tiết.")
      const { tx, ty, angle } = p
      if (item.locked && (tx !== item.tx || ty !== item.ty || angle !== item.angle)) throw Error("Chi tiết đã khóa bị dời.")
      return { ...item, tx, ty, angle }
    })
  }
  return placements.map(({ size, piece_id, set_id, copy, tx, ty, angle, locked }) => {
    const piece = keyOf(code, { id: piece_id, size })
    if (!pieces.has(piece)) throw Error(`Thiếu rập ${size}/${piece_id}.`)
    return { id: nextId(), piece, set: set_id, copy, tx, ty, angle, locked, placed: true, group: 0 }
  })
}

export function toPlacements(items: Item[], source = pieces): Placed[] {
  return items.filter(i => i.placed).map(({ piece, set, copy, angle, tx, ty, locked }) => {
    const { size, id } = source.get(piece)!
    return { size, piece_id: id, set_id: set, copy, angle, tx, ty, locked }
  })
}
