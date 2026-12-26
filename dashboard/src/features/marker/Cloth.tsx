import { meters } from "./format"

/** Tấm vải dài `cloth` mm và thước mét ở mép trên. `end` là cuối sơ đồ, chỗ đó không ghi số để khỏi đè chữ. */
export function Cloth({ cloth, width, end, step }: { cloth: number; width: number; end: number; step: number }) {
  const ticks = Array.from({ length: Math.floor(cloth / step) + 1 }, (_, i) => i * step).filter(x => Math.abs(x - end) >= 160)
  return <>
    <rect width={cloth} height={width} fill="var(--sheet-bg)" stroke="var(--border-strong)" strokeWidth={5} />
    <g fill="var(--color-muted)" stroke="none" fontSize={46}>
      {ticks.map(x => <g key={x}><path d={`M${x} -30v-40`} stroke="var(--color-muted)" strokeWidth={4} /><text x={x + 12} y={-40}>{meters(x, 1)} m</text></g>)}
    </g>
  </>
}

export function EndLine({ length, width }: { length: number; width: number }) {
  return <g stroke="var(--danger)" fill="var(--danger)">
    <path d={`M${length} -80V${width + 40}`} strokeWidth={8} />
    <text transform={`translate(${length + 20} ${width / 2}) rotate(90)`} textAnchor="middle" fontSize={48} fontWeight={600} stroke="none">
      Cuối sơ đồ {meters(length)} m</text>
  </g>
}
