import { memo } from "react"
import { bounds, outline } from "./geometry"
import type { Point } from "../../lib/plan"
import { orderOf } from "../../demo/orders"
import { kindsOf } from "./pattern"
import type { Piece } from "./layout"

const frame = "h-13 w-12 shrink-0 rounded bg-accent-soft"

/**
 * Hai thân sau cỡ M dựng đứng, soi gương qua trục giữa. Rập nằm ngang nên trục x của rập thành chiều cao.
 * `seam` là đoạn đường bao từ cạp tới đáy quần; phần giữa hai đoạn này được tô kín để hai ống dính nhau.
 */
function trousers(points: Point[]) {
  const box = bounds(points)
  const width = box.bottom - box.top, height = box.right - box.left
  const leg = points.map(([x, y]): Point => [y - box.top, box.right - x]), count = leg.length
  /** Điểm nhỏ nhất theo một trục, lấy điểm đầu tiên nếu gần bằng nhau. */
  const lowest = (axis: 0 | 1) => leg.reduce((best, p, i) => p[axis] < leg[best][axis] - 0.1 ? i : best, 0)
  const waist = lowest(1), crotch = lowest(0)
  const walk = (step: 1 | -1) => {
    const path = [leg[waist]]
    for (let i = waist; i !== crotch;) path.push(leg[i = (i + step + count) % count])
    return path
  }
  const [seam] = [walk(1), walk(-1)].sort((a, b) => a.length - b.length)
  const mirror = (path: Point[]) => path.map(([x, y]): Point => [-x, y])
  return {
    height, scale: Math.max(width * 2 / 40, height / 44), from: seam[0][1], to: seam.at(-1)![1],
    path: outline(leg) + outline(mirror(leg)), middle: outline([...seam, ...mirror(seam).reverse()]),
  }
}

/** Ảnh đại diện của mã hàng, vẽ từ chính rập của mã. */
export const Avatar = memo(function Avatar({ code }: { code: string }) {
  const { pieceList } = orderOf(code), back = pieceList.find(p => p.size === "M" && p.name === "Thân sau")
  if (!back || code !== "228" && code !== "V3207-BLUE") return <LargestPiece piece={kindsOf(pieceList).kinds[0].piece} />
  const { height, scale, path, middle, from, to } = trousers(back.points)
  return <svg aria-hidden="true" className={frame}
    viewBox={`${-24 * scale} ${height / 2 - 26 * scale} ${48 * scale} ${52 * scale}`}>
    <g className="fill-[#5b7db8] stroke-[#5b7db8]" strokeWidth={scale * 0.6} strokeLinejoin="round"><path d={middle} /><path d={path} /></g>
    <path d={`M0 ${from}V${to}`} className="stroke-[#24458f]" strokeWidth={scale} />
  </svg>
})

/** Mã hàng không có thân sau cỡ M thì vẽ mảnh lớn nhất. */
function LargestPiece({ piece: { points } }: { piece: Piece }) {
  const { left, top, right, bottom } = bounds(points), pad = Math.max(right - left, bottom - top) * 0.1
  return <svg aria-hidden="true" className={frame} viewBox={`${left - pad} ${top - pad} ${right - left + 2 * pad} ${bottom - top + 2 * pad}`}>
    <path d={outline(points)} className="fill-muted" />
  </svg>
}
