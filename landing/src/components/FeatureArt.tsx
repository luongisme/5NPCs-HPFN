import { data, meters, num, points, type Pose } from "../lib/data.ts"
import { PieceArrow } from "./PieceArrow.tsx"

function computeBounds(poses: Pose[]) {
  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity

  for (const [shapeIdx, x, y, turned] of poses) {
    const shape = data.toy.s[shapeIdx]
    if (!shape) continue
    const g = turned ? -1 : 1
    for (const [vx, vy] of points(shape[0])) {
      const sx = x + vx * g
      const sy = data.toy.W - (y + vy * g)
      if (sx < minX) minX = sx
      if (sx > maxX) maxX = sx
      if (sy < minY) minY = sy
      if (sy > maxY) maxY = sy
    }
  }

  return { minX, maxX, minY, maxY }
}

/** Two largest trouser panels from data.toy at their solved poses, lying head to tail. */
export function InterlockArt() {
  const pair = data.toy.p
    .map((pose) => ({ pose, area: data.toy.a[pose[0]] ?? 0 }))
    .sort((a, b) => b.area - a.area)
    .slice(0, 2)
    .map((item) => item.pose)

  const { minX, maxX, minY, maxY } = computeBounds(pair)
  const pad = 28
  const w = maxX - minX + pad * 2
  const h = maxY - minY + pad * 2

  return (
    <svg
      viewBox={`${minX - pad} ${minY - pad} ${w} ${h}`}
      className="block w-full h-[80px] md:h-[108px] lg:h-[120px] marker-svg"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Hai thân quần từ dữ liệu mẫu nằm xen đầu đuôi"
    >
      <g transform={`matrix(1 0 0 -1 0 ${data.toy.W})`}>
        {pair.map(([shapeIdx, x, y, turned], i) => {
          const shape = data.toy.s[shapeIdx]
          if (!shape) return null
          const [path, arrowX, arrowY, radius] = shape
          const transform = turned ? `translate(${x} ${y}) rotate(180)` : `translate(${x} ${y})`
          return (
            <g key={i} transform={transform} className={turned ? "piece-deg180" : "piece-deg0"}>
              <path d={path} className="rap" />
              <PieceArrow arrowX={arrowX} arrowY={arrowY} radius={radius} />
            </g>
          )
        })}
      </g>
    </svg>
  )
}

const RULE_ROWS: number[][] = [
  [0, 0, 0, 0, 0, 0],
  [0, 0, 0, 1, 1, 1],
  [0, 1, 0, 0, 1, 0],
]

/** Three rows of piece arrows: all right, alternating by set, and mixed. */
export function RulesArt() {
  return (
    <svg
      viewBox="0 0 240 120"
      className="block w-full h-[72px] md:h-[108px] lg:h-[120px]"
      preserveAspectRatio="xMidYMid meet"
      role="img"
      aria-label="Ba luật chiều vải: tất cả cùng hướng phải, đổi chiều theo từng bộ, và xen kẽ tự do"
    >
      {RULE_ROWS.map((row, rowIdx) => {
        const y = 12 + rowIdx * 36
        return (
          <g key={rowIdx}>
            {row.map((turned, colIdx) => {
              const x = 6 + colIdx * 38
              const cx = x + 17
              const cy = y + 12
              return (
                <g key={colIdx}>
                  <rect
                    x={x}
                    y={y}
                    width={34}
                    height={24}
                    rx={5}
                    fill={turned ? "var(--color-deg180)" : "var(--color-deg0)"}
                    stroke="var(--color-navy-950)"
                    strokeWidth={1.2}
                  />
                  <path
                    d={
                      turned
                        ? `M${cx + 8} ${cy}L${cx - 8} ${cy}M${cx - 3} ${cy - 4.5}L${cx - 8} ${cy}L${cx - 3} ${cy + 4.5}`
                        : `M${cx - 8} ${cy}L${cx + 8} ${cy}M${cx + 3} ${cy - 4.5}L${cx + 8} ${cy}L${cx + 3} ${cy + 4.5}`
                    }
                    fill="none"
                    stroke="var(--color-navy-950)"
                    strokeWidth={1.5}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              )
            })}
          </g>
        )
      })}
    </svg>
  )
}

/** Proportional bars comparing total cloth length of plans A and C. */
export function PlansArt() {
  const metersA = meters(data.plans.A)
  const metersC = meters(data.plans.C)
  const ratioA = (metersA / metersC) * 100

  return (
    <div className="lg:h-[120px] flex flex-col justify-center gap-2.5 lg:gap-4 tabular">
      <div>
        <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-x-2 gap-y-0.5 text-[14px] leading-tight mb-1 lg:mb-1.5">
          <span className="font-head font-bold text-navy-950">HPFN chọn</span>
          <span className="font-bold text-navy-950 whitespace-nowrap">{`${num(metersA, 1)} m`}</span>
        </div>
        <div className="h-3.5 lg:h-4 w-full flex rounded-[5px] overflow-hidden bg-mist">
          <div className="h-full bg-navy-900" style={{ width: `${ratioA}%` }} />
          <div className="h-full flex-1 hatch-fill" aria-hidden="true" />
        </div>
      </div>

      <div>
        <div className="flex flex-col md:flex-row md:items-baseline justify-between gap-x-2 gap-y-0.5 text-[14px] leading-tight mb-1 lg:mb-1.5">
          <span className="text-ink-soft">Trừ lùi</span>
          <span className="text-ink-soft whitespace-nowrap">{`${num(metersC, 1)} m`}</span>
        </div>
        <div className="h-3.5 lg:h-4 w-full rounded-[5px] bg-deg180" />
      </div>
    </div>
  )
}
