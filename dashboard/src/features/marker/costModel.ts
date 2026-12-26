import type { DemoOrder } from "../../demo/orders"
import { sizes, type Ratio, type Size } from "../../lib/plan"
import { measure, type Sheet } from "./cutplan"
import { emptyItems, findProblems, isValid, lengthOf, setsPerPly, shapeOf, usableWidth, type Item, type Settings } from "./layout"
import { checkPattern } from "./pattern"
import { placeRecorded } from "./store"

type Batch = { ratio: Ratio; plies: number; recording?: number }
type Layout = Sheet & { items: Item[]; perimeter: number; estimated: boolean }

export function assumptions(s: Settings) {
  return {
    rate: 26230, quoteMeters: 0.95, quotePrice: 2.6, quoteLabor: 250, sale: 8, other: 5, share: 50,
    wage: 1290, crew: 2, setup: 15, spreading: 40, cutting: 6.7, tolerance: 1,
    reserve: s.reserve, maxLength: s.maxLength, maxPlies: s.maxPlies, endLoss: s.endLoss,
  }
}
export type Inputs = ReturnType<typeof assumptions>

function grouped(ordered: Ratio, groups: Size[][]): Batch[] {
  const left = { ...ordered }, batches: Batch[] = []
  for (const group of groups) {
    let active = group.filter(k => left[k])
    while (active.length) {
      const plies = Math.min(...active.map(k => left[k])), ratio = { S: 0, M: 0, L: 0, XL: 0 }
      for (const k of active) { ratio[k] = 1; left[k] -= plies }
      batches.push({ ratio, plies })
      active = active.filter(k => left[k])
    }
  }
  return batches
}

// Ước lượng bảo thủ bằng khung bao, không thay thế kết quả giác của máy.
function pack(order: DemoOrder, items: Item[], settings: Settings) {
  const columns: { x: number; y: number }[] = []
  const width = usableWidth(settings), gap = settings.gap
  let end = 0
  const boxes = items.map(item => {
    const { left, top, right, bottom } = shapeOf(order.pieces, item).box
    return { item, left, top, length: right - left, height: bottom - top }
  })
  for (const { item, left, top, length, height } of boxes.sort((a, b) => b.length - a.length)) {
    if (height > width) return false
    let column = columns.find(c => c.y + height <= width)
    if (!column) {
      column = { x: end, y: 0 }
      columns.push(column)
      end += length + gap
    }
    item.tx = column.x - left
    item.ty = column.y - top
    item.placed = true
    column.y += height + gap
  }
  return true
}

export function scenarios(order: DemoOrder, ordered: Ratio, settings: Settings) {
  const widths = [...new Set([1450, 1500, 1600, settings.width])].sort((a, b) => a - b)
  const rows: { name: string; batches: Batch[] }[] = []
  if (setsPerPly(ordered) && checkPattern(order.pieceList, ordered, { ...settings, width: Math.max(...widths), maxLength: Infinity }).every(c => c.ok)) {
    const plans = order.cutting?.plans ?? { A: order.recorded.map((r, i) => [i, r.plies ?? 0] as const) }
    for (const [key, plan] of Object.entries(plans)) {
      const batches = plan.map(([recording, plies]) => ({ recording, plies, ratio: order.recorded[recording].ratio }))
      if (sizes.every(k => batches.reduce((n, b) => n + b.ratio[k] * b.plies, 0) === ordered[k]))
        rows.push({ name: "Phương án " + key, batches })
    }
    rows.push({ name: "Ghép đủ cỡ", batches: grouped(ordered, [[...sizes]]) },
      { name: "Ghép từng đôi", batches: grouped(ordered, [["S", "M"], ["L", "XL"]]) },
      { name: "Mỗi cỡ riêng", batches: grouped(ordered, sizes.map(k => [k])) })
  }
  const perimeter = new Map(order.pieceList.map(({ key, points }) => [key, points.reduce((sum, [x, y], i) => {
    const [a, b] = points[(i + 1) % points.length]
    return sum + Math.hypot(x - a, y - b) / 1000
  }, 0)]))
  const cells = rows.flatMap(({ name, batches }) => widths.map(width => {
    const config = { ...settings, width, maxLength: Infinity }
    const sheets: Layout[] = []
    for (const { ratio, plies, recording } of batches) {
      let n = 0
      const items = emptyItems(order.pieces, ratio, () => ++n)
      const recorded = recording !== undefined && !config.gap && placeRecorded(order.code, items, order.recorded[recording].planned)
      const original = recorded && recorded.every(i => i.placed) && isValid(findProblems(order.pieces, recorded, config))
      if (!original && !pack(order, items, config)) break
      const placed = original && recorded ? recorded : items
      sheets.push({ marker: String(sheets.length + 1), ratio, plies, items: placed, estimated: !original,
        length: lengthOf(order.pieces, placed), perimeter: items.reduce((sum, i) => sum + perimeter.get(i.piece)!, 0) })
    }
    return { id: name + width, name, width, sheets, fits: sheets.length === batches.length,
      estimated: sheets.some(s => s.estimated) || width !== order.width }
  }))
  return { widths, rows, cells }
}

export function calculate(cell: ReturnType<typeof scenarios>["cells"][number], order: DemoOrder, margin: number, a: Inputs, price: number, fob: boolean) {
  if (!price || !cell.fits || cell.sheets.some(s => s.length > a.maxLength)) return null
  const useful = cell.width - 2 * margin
  const metrics = measure(cell.sheets, order.pieces, useful, a.maxPlies, a.endLoss)
  const cut = cell.sheets.reduce((n, s) => n + Math.ceil(s.plies / a.maxPlies) * s.perimeter, 0)
  const minutes = metrics.tables * a.setup + metrics.spread / a.spreading + cut / a.cutting
  const buy = metrics.spread * (1 + a.reserve / 100), area = buy * cell.width / 1000
  const fabric = buy * price * a.rate, labor = minutes * a.crew * a.wage, cost = fabric + labor
  const quoteFabric = a.quoteMeters * a.quotePrice * a.rate * metrics.sets
  const quote = quoteFabric + a.quoteLabor * metrics.sets
  const gain = (quoteFabric - fabric) * (fob ? 1 : a.share / 100) + a.quoteLabor * metrics.sets - labor
  const profit = (a.sale - a.other) * a.rate * metrics.sets - cost
  const net = (metrics.fabric - metrics.waste) * useful / cell.width
  const gaps = metrics.waste * useful / cell.width
  const allocation = [net, gaps, buy - metrics.spread, metrics.spread - net - gaps].map(m => m / buy)
  return { ...cell, metrics, minutes, buy, area, price, cost, fabric, labor, quote, gain, profit, allocation }
}
export type Scenario = NonNullable<ReturnType<typeof calculate>>
