import { memo } from "react"
import { shapeOf, type Item, type Pieces } from "./layout"
import type { Point } from "../../lib/plan"
import { sizeColors } from "./colors"

export const outline = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`

type Props = { item: Item; pieces: Pieces; selected: boolean; bad: boolean; grain: boolean }

/** Một chi tiết trên sơ đồ, kèm mũi tên canh sợi. Tên chi tiết chỉ hiện khi rê chuột. */
export const FabricPiece = memo(function FabricPiece({ item, pieces, selected, bad, grain }: Props) {
  const piece = pieces.get(item.piece)!, { points, box } = shapeOf(pieces, item), { fill, line } = sizeColors[piece.size]
  const width = box.right - box.left, x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2
  const way = item.angle ? -1 : 1
  return <g data-item={item.id} className={item.locked ? "cursor-not-allowed" : "cursor-grab"}>
    <title>{`${piece.name}, cỡ ${piece.size}`}</title>
    <path d={outline(points)} fill={bad ? "var(--danger-soft)" : fill} strokeWidth={selected || bad ? 10 : 3.5}
      stroke={bad ? "var(--color-bad)" : selected ? "var(--color-accent)" : line} />
    <g pointerEvents="none" fill="none">
      {grain && width > 400 && box.bottom - box.top > 70
        && <path d={`M${x - 200 * way} ${y}h${400 * way}m${-30 * way} -16l${30 * way} 16l${-30 * way} 16`} stroke="var(--color-muted)" strokeWidth={4.5} />}
      {item.locked && <path transform={`translate(${box.left + 30} ${y - 30}) scale(2.8)`} stroke="var(--color-ink)" strokeWidth={2.4}
        d="M5 11h14v9H5zM8 11V8a4 4 0 0 1 8 0v3" />}
    </g>
  </g>
})
