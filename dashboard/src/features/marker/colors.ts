import { sizeFillVar, sizeStrokeVar } from "../../components/Controls"
import { sizes, type Size } from "../../lib/plan"

/** Cùng màu cỡ với các trang khác. */
export const sizeColors = Object.fromEntries(sizes.map(size =>
  [size, { fill: sizeFillVar(size, [...sizes]), line: sizeStrokeVar(size, [...sizes]) }])) as Record<Size, { fill: string; line: string }>
