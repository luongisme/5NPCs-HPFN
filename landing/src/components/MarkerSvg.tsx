import { num, type Pose, type Shape } from "../lib/data.ts"
import { PieceArrow } from "./PieceArrow.tsx"

type MarkerSvgProps = {
  shapes: Shape[]
  poses: Pose[]
  clothWidth: number
  length: number
  /** Horizontal viewport length in mm (defaults to `length` so compact cards fit snugly). */
  viewLength?: number
  /** Optional reference length (e.g. one-way rule) to highlight saved or extra strip length. */
  compareLength?: number
  /** Draw dimension lines above and to the right of the marker in mm. */
  showDimensions?: boolean
  /** Accessible title announced for the SVG graphic. */
  title: string
  id?: string
}

export function MarkerSvg({
  shapes,
  poses,
  clothWidth,
  length,
  viewLength,
  compareLength,
  showDimensions = false,
  title,
  id,
}: MarkerSvgProps) {
  const maxContentX = Math.max(viewLength ?? length, length, compareLength ?? 0)
  const padTop = showDimensions ? 270 : 12
  const padRight = showDimensions ? 380 : 12
  const padLeft = 12
  const padBottom = 12
  const boxW = maxContentX + padLeft + padRight
  const boxH = clothWidth + padTop + padBottom
  const dimFontSize = Math.round(boxW * 0.031)
  const patternId = id ? `${id}-hatch` : `marker-hatch-${Math.round(clothWidth)}-${Math.round(length)}`

  const hasSaved = compareLength !== undefined && length < compareLength - 0.5
  const hasExtra = compareLength !== undefined && length > compareLength + 0.5

  return (
    <svg
      id={id}
      className="marker-svg"
      viewBox={`${-padLeft} ${-padTop} ${boxW} ${boxH}`}
      role="img"
      aria-label={title}
    >
      <title>{title}</title>
      {hasSaved ? (
        <defs>
          <pattern
            id={patternId}
            width="90"
            height="90"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="90" className="hatch-stroke" />
          </pattern>
        </defs>
      ) : null}

      {/* Cloth strip backdrop */}
      <rect x={0} y={0} width={maxContentX} height={clothWidth} className="marker-cloth-soft" />
      <rect x={0} y={0} width={length} height={clothWidth} className="marker-cloth" />

      {/* Hatched saved fabric compared with one-way rule */}
      {hasSaved ? (
        <g>
          <rect
            x={length}
            y={0}
            width={compareLength - length}
            height={clothWidth}
            className="hatch-bg"
          />
          <rect
            x={length}
            y={0}
            width={compareLength - length}
            height={clothWidth}
            fill={`url(#${patternId})`}
          />
        </g>
      ) : null}

      {/* Pieces drawn in y-up geometry */}
      <g transform={`matrix(1 0 0 -1 0 ${clothWidth})`}>
        {poses.map(([shapeIdx, x, y, turned], i) => {
          const shape = shapes[shapeIdx]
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

      {/* Active strip end */}
      <line x1={length} y1={0} x2={length} y2={clothWidth} className="marker-end-line" />

      {/* Reference line for one-way rule */}
      {hasSaved || hasExtra ? (
        <line
          x1={compareLength}
          y1={-32}
          x2={compareLength}
          y2={clothWidth + 2}
          className="marker-base-line"
        />
      ) : null}

      {/* Outer cloth frame */}
      <rect
        x={0}
        y={0}
        width={maxContentX}
        height={clothWidth}
        fill="none"
        className="marker-dim-line"
      />

      {/* Engineering dimension lines in mm */}
      {showDimensions ? (
        <g aria-hidden="true">
          {/* Horizontal dimension (length) */}
          <line x1={0} y1={-32} x2={0} y2={-136} className="marker-dim-line" />
          <line x1={length} y1={-32} x2={length} y2={-136} className="marker-dim-line" />
          <line x1={0} y1={-92} x2={length} y2={-92} className="marker-dim-line" />
          <text
            x={length / 2}
            y={-128}
            textAnchor="middle"
            className="marker-dim-label"
            fontSize={dimFontSize}
          >
            {`${num(Math.round(length))} mm`}
          </text>

          {/* Vertical dimension (cloth width) */}
          <line x1={maxContentX + 28} y1={0} x2={maxContentX + 136} y2={0} className="marker-dim-line" />
          <line
            x1={maxContentX + 28}
            y1={clothWidth}
            x2={maxContentX + 136}
            y2={clothWidth}
            className="marker-dim-line"
          />
          <line
            x1={maxContentX + 90}
            y1={0}
            x2={maxContentX + 90}
            y2={clothWidth}
            className="marker-dim-line"
          />
          <text
            x={maxContentX + 188}
            y={clothWidth / 2}
            textAnchor="middle"
            dominantBaseline="central"
            transform={`rotate(90 ${maxContentX + 188} ${clothWidth / 2})`}
            className="marker-dim-label"
            fontSize={dimFontSize}
          >
            {`${num(clothWidth)} mm`}
          </text>
        </g>
      ) : null}
    </svg>
  )
}
