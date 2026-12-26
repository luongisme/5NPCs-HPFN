import type { Marker as ServerMarker, ServerPiece } from "../../lib/api"
import { toPlacements } from "./placements"
import { toDxf, toPlt } from "../../lib/exportFile"
import { arrowPath } from "../../lib/geometry"
import { runPieces, type Run } from "./runLog"
import { paperColors } from "./colors"
import { meters, percent } from "./format"
import { outline } from "./geometry"
import { shapeOf } from "./layout"

const escape = (text: string) => text.replace(/[&<>"]/g, c => `&#${c.charCodeAt(0)};`)

/** Sơ đồ mini để in kèm phiếu cắt: nền trắng, có tên và cỡ trên từng mảnh đủ lớn. */
export function toSvg(run: Run) {
  const { code, name } = run
  const pieces = runPieces(run), top = 90, view = [-20, -top, run.length + 40, run.width + top + 20].map(v => v.toFixed(1))
  const drawn = run.items.filter(i => i.placed).map(item => {
    const piece = pieces.get(item.piece)!, { points: original, box } = shapeOf(pieces, item), { fill, line } = paperColors[piece.size]
    const points = original.map(([x, y]): [number, number] => [x, run.width - y])
    const x = (box.left + box.right) / 2, y = run.width - (box.top + box.bottom) / 2, big = box.right - box.left > 400 && box.bottom - box.top > 120
    return `<path d="${outline(points)}" fill="${fill}" stroke="${line}" stroke-width="3.5"/>`
      + (big ? `<path d="${arrowPath(points, item.angle)}" fill="none" stroke="#566275" stroke-width="4"/>`
        + `<text x="${x.toFixed(1)}" y="${(y + 62).toFixed(1)}" text-anchor="middle" font-size="40">${escape(piece.name)}, ${escape(piece.size)}</text>` : "")
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${view.join(" ")}" width="1200" font-family="sans-serif" fill="#16202e">`
    + `<rect x="${view[0]}" y="${view[1]}" width="${view[2]}" height="${view[3]}" fill="#fff"/>`
    + `<text x="0" y="-32" font-size="48">${escape(`${code} · ${name}, dài ${meters(run.length)} m, hiệu suất ${percent(run.efficiency)}`)}</text>`
    + `<rect width="${run.length.toFixed(1)}" height="${run.width}" fill="none" stroke="#8a96a8" stroke-width="5"/>${drawn.join("")}</svg>`
}

/** Đổi sang dạng của máy chủ để dùng chung phần ghi PLT và DXF với trang Xếp sơ đồ. */
export function forServer(run: Run): { pieces: ServerPiece[]; marker: ServerMarker } {
  const { ratio } = run, pieces = runPieces(run)
  return {
    pieces: [...pieces.values()].map(({ id, size, quantity, points }) => ({ id, size, quantity, vertices: points })),
    marker: {
      marker_id: run.markerId, ratio: Object.keys(ratio).map(size => ({ size, sets: ratio[size] })), spreads: run.spreads.length ? run.spreads : [1],
      length_m: run.length / 1000, efficiency: run.efficiency,
      placements: toPlacements(run.items, pieces),
    },
  }
}
export function markerPlt(run: Run) {
  const { marker: placed, pieces } = forServer(run)
  return toPlt(placed, pieces)
}
export function markerDxf(run: Run) {
  const { marker: placed, pieces } = forServer(run)
  return toDxf({ markers: [placed], width: run.width }, pieces)
}
