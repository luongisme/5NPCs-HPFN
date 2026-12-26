import type { Marker as ServerMarker, ServerPiece } from "../../lib/api"
import { toDxf, toPlt } from "../../lib/exportFile"
import { arrowPath } from "../../lib/geometry"
import { sizes } from "../../lib/plan"
import { orderOf } from "../../demo/orders"
import { paperColors } from "./colors"
import { meters, percent } from "./format"
import { outline } from "./geometry"
import { shapeOf } from "./layout"
import type { Marker, Run } from "./store"

const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** Sơ đồ mini để in kèm phiếu cắt: nền trắng, có tên và cỡ trên từng mảnh đủ lớn. */
export function toSvg({ code, name }: Marker, run: Run) {
  const { pieces } = orderOf(code), top = 90, view = [-20, -top, run.length + 40, run.width + top + 20].map(v => v.toFixed(1))
  const drawn = run.items.filter(i => i.placed).map(item => {
    const piece = pieces.get(item.piece)!, { points, box } = shapeOf(pieces, item), { fill, line } = paperColors[piece.size]
    const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2, big = box.right - box.left > 400 && box.bottom - box.top > 120
    return `<path d="${outline(points)}" fill="${fill}" stroke="${line}" stroke-width="3.5"/>`
      + (big ? `<path d="${arrowPath(points, item.angle)}" fill="none" stroke="#566275" stroke-width="4"/>`
        + `<text x="${x.toFixed(1)}" y="${(y + 62).toFixed(1)}" text-anchor="middle" font-size="40">${escape(piece.name)}, ${piece.size}</text>` : "")
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(" ")}" width="1200" font-family="sans-serif" fill="#16202e">`
    + `<rect x="${view[0]}" y="${view[1]}" width="${view[2]}" height="${view[3]}" fill="#fff"/>`
    + `<text x="0" y="-32" font-size="48">${escape(`${code} · ${name}, dài ${meters(run.length)} m, hiệu suất ${percent(run.efficiency)}`)}</text>`
    + `<rect width="${run.length.toFixed(1)}" height="${run.width}" fill="none" stroke="#8a96a8" stroke-width="5"/>${drawn.join("")}</svg>`
}

/** Đổi sang dạng của máy chủ để dùng chung phần ghi PLT và DXF với trang Xếp sơ đồ. */
function forServer({ code, ratio, plies }: Marker, run: Run): { pieces: ServerPiece[]; marker: ServerMarker } {
  const { pieces } = orderOf(code)
  return {
    pieces: [...pieces.values()].map(({ key, size, quantity, points }) => ({ id: key, size, quantity, vertices: points })),
    marker: {
      marker_id: 1, ratio: sizes.map(size => ({ size, sets: ratio[size] })), spreads: [plies],
      length_m: run.length / 1000, efficiency: run.efficiency,
      placements: run.items.filter(i => i.placed).map(({ piece, set, angle, tx, ty, locked }) =>
        ({ piece_id: piece, size: pieces.get(piece)!.size, set_id: set, copy: 0, angle, tx, ty, locked })),
    },
  }
}
export function markerPlt(marker: Marker, run: Run) {
  const { marker: placed, pieces } = forServer(marker, run)
  return toPlt(placed, pieces)
}
export function markerDxf(marker: Marker, run: Run) {
  const { marker: placed, pieces } = forServer(marker, run)
  return toDxf({ markers: [placed], width: run.width }, pieces)
}
