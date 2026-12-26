import type { Pieces } from "./layout"
import { sizes, type Ratio, type Size } from "../../lib/plan"

export const planNames = { A: "Tối ưu vải", B: "Tối ưu khuôn cắt" } as const
export type PlanKey = keyof typeof planNames

/** Một sơ đồ trong phương án: `plies` lớp, mỗi lớp dài `length` mm. */
export type Sheet = { marker: string; ratio: Ratio; plies: number; length: number }
export type Metrics = {
  sheets: number
  tables: number
  plies: number
  sets: number
  /** Mét vải tính tới cuối sơ đồ, và mét vải trải gồm cả đầu bàn. */
  fabric: number
  spread: number
  efficiency: number
  waste: number
  perSet: number
  perSize: Partial<Ratio>
}

/** Chia số lớp thành từng bàn trải không quá `max` lớp. */
export function splitPlies(plies: number, max: number) {
  const tables: number[] = []
  for (let left = plies; left > 0; left -= max) tables.push(Math.min(left, max))
  return tables
}

export function sizeAreas(pieces: Pieces): Ratio {
  const areas: Ratio = { S: 0, M: 0, L: 0, XL: 0 }
  for (const { size, area, quantity } of pieces.values()) areas[size] += area * quantity
  return areas
}

export function measure(sheets: Sheet[], pieces: Pieces, width: number, maxPlies: number, endLoss: number): Metrics {
  const areas = sizeAreas(pieces)
  const total = (value: (sheet: Sheet) => number) => sheets.reduce((sum, sheet) => sum + value(sheet) * sheet.plies, 0)
  const count = (size: Size) => total(s => s.ratio[size])
  const area = (size: Size) => count(size) * areas[size] / width / 1000
  const used = sizes.reduce((sum, size) => sum + area(size), 0)
  const sets = sizes.reduce((sum, size) => sum + count(size), 0)
  const fabric = total(s => s.length) / 1000, spread = total(s => s.length + endLoss) / 1000
  return {
    sheets: sheets.length,
    tables: sheets.reduce((sum, s) => sum + splitPlies(s.plies, maxPlies).length, 0),
    plies: total(() => 1),
    sets, fabric, spread,
    efficiency: used / fabric * 100,
    waste: fabric - used,
    perSet: spread / sets,
    // Vải của cả đơn chia cho từng cỡ theo diện tích chi tiết.
    perSize: Object.fromEntries(sizes.filter(count).map(size => [size, spread * area(size) / used / count(size)])),
  }
}
