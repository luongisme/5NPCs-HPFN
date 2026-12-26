import { meters } from "./format"

/** Tấm vải dài `cloth` mm và thước mét ở mép trên. `end` là cuối sơ đồ, chỗ đó không ghi số để khỏi đè chữ. */
export function Cloth({ cloth, width, end, step, label = 46 }: { cloth: number; width: number; end: number; step: number; label?: number }) {
  const ticks = Array.from({ length: Math.floor(cloth / step) + 1 }, (_, i) => i * step).filter(x => x + 3.25 * label < cloth && (x > end + 40 || x + label * 3.25 < end))
  return <>
    <rect width={cloth} height={width} fill="var(--sheet-bg)" stroke="var(--border-strong)" strokeWidth={5} />
    <g fill="var(--color-muted)" stroke="none" fontSize={label} fontWeight={500}>
      {ticks.map(x => <g key={x}><path d={`M${x} -12v-68`} stroke="var(--color-muted)" strokeWidth={5} /><text x={x + 14} y={-26}>{meters(x, 1)} m</text></g>)}
    </g>
  </>
}

export function EndLine({ length, width, label = 48 }: { length: number; width: number; label?:number }) {
  return <g data-end="" stroke="var(--end-line)" fill="var(--end-line)">
    <path d={`M${length} -80V${width + 40}`} strokeWidth={7} />
    <text transform={`translate(${length + 24} ${width / 2}) rotate(90)`} textAnchor="middle" fontSize={Math.min(label, width / 12)} fontWeight={600} stroke="none">
      Cuối sơ đồ {meters(length)} m</text>
  </g>
}
