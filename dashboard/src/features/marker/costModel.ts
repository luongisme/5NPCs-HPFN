import type { OptionDetail } from "../../lib/api"
import { keyOf, type DemoOrder } from "../../demo/orders"
import type { Settings } from "./layout"

export function assumptions(s: Settings) {
  return {
    rate: 26230, quoteMeters: 0.95, quotePrice: 2.6, quoteLabor: 250, sale: 8, other: 5, share: 50,
    wage: 1290, crew: 2, setup: 15, spreading: 40, cutting: 6.7,
    reserve: s.reserve, endLoss: s.endLoss,
  }
}
export type Inputs = ReturnType<typeof assumptions>

// Mỗi bàn cắt theo đúng đường bao và số lớp của phương án đã lưu.
function sheetsOf(detail: OptionDetail) {
  return detail.markers.map(m => ({
    marker: m.marker_id, ratio: Object.fromEntries(m.ratio.map(r => [r.size, r.sets])),
    plies: m.spreads.reduce((a, b) => a + b, 0), length: m.length_m * 1000, tables: m.spreads.length,
  }))
}

function cutLength(order: DemoOrder, detail: OptionDetail) {
  const perimeter = new Map(order.pieceList.map(({ key, points }) => [key, points.reduce((sum, [x, y], i) => {
    const [a, b] = points[(i + 1) % points.length]
    return sum + Math.hypot(x - a, y - b) / 1000
  }, 0)]))
  return detail.markers.reduce((sum, m) => sum + m.spreads.length * m.placements.reduce((length, p) =>
    length + perimeter.get(keyOf(order.code, { size: p.size, id: p.piece_id }))!, 0), 0)
}

export function scenarios(order: DemoOrder, detail?: OptionDetail) {
  if (!detail || detail.metrics.total_m == null || detail.metrics.spreads == null || detail.metrics.waste_m == null
    || detail.metrics.efficiency == null || detail.markers.some(m => m.length_m == null)) return null
  const sheets = sheetsOf(detail)
  const plies = sheets.reduce((sum, s) => sum + s.plies, 0)
  return { name: detail.name, width: detail.width, sheets, plies, cut: cutLength(order, detail), saved: detail.metrics }
}

export function calculate(cell: ReturnType<typeof scenarios>, sets: number, a: Inputs, price: number, fob: boolean) {
  if (!cell || !price || !sets) return null
  const { saved, cut } = cell
  const metrics = { sets, tables: saved.spreads, fabric: saved.total_m, waste: saved.waste_m,
    efficiency: saved.efficiency, spread: saved.total_m + cell.plies * a.endLoss / 1000 }
  const minutes = metrics.tables * a.setup + metrics.spread / a.spreading + cut / a.cutting
  const buy = metrics.spread * (1 + a.reserve / 100), area = buy * cell.width / 1000
  const fabric = buy * price * a.rate, labor = minutes * a.crew * a.wage, cost = fabric + labor
  const quoteFabric = a.quoteMeters * a.quotePrice * a.rate * metrics.sets
  const quote = quoteFabric + a.quoteLabor * metrics.sets
  const gain = (quoteFabric - fabric) * (fob ? 1 : a.share / 100) + a.quoteLabor * metrics.sets - labor
  const profit = (a.sale - a.other) * a.rate * metrics.sets - cost
  const net = metrics.fabric - metrics.waste
  const gaps = metrics.waste
  const allocation = [net, gaps, buy - metrics.spread, metrics.spread - net - gaps].map(m => m / buy)
  return { ...cell, metrics, minutes, buy, area, price, cost, fabric, labor, quote, gain, profit, allocation }
}
