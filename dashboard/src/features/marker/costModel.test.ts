import { expect, test } from "vitest"
import { orders } from "../../demo/orders"
import { sizes } from "../../lib/plan"
import { assumptions, calculate, scenarios } from "./costModel"
import { defaults, findProblems, isValid } from "./layout"

const order = orders[0], a = assumptions(defaults)
const grid = scenarios(order, order.ordered, defaults)
const plan = grid.cells.find(c => c.width === order.width && !c.estimated)!

test("mọi ô khả thi giữ đúng từng cỡ, đủ rập, tổng tỷ trọng tiền vải bằng 1", () => {
  for (const o of orders) {
    const ordered = { ...o.ordered, S: o.ordered.S + 3 }
    for (const q of [o.ordered, ordered]) {
      const { cells } = scenarios(o, q, { ...defaults, width: o.width })
      expect(cells.length).toBeGreaterThan(0)
      for (const cell of cells) {
        const c = calculate(cell, o, 0, a, 2.6, true)
        if (!c) continue
        expect(c.allocation.reduce((n, v) => n + v)).toBeCloseTo(1)
        for (const k of sizes) expect(c.sheets.reduce((n, s) => n + s.ratio[k] * s.plies, 0)).toBe(q[k])
        for (const sheet of c.sheets) {
          expect(sheet.items.every(i => i.placed)).toBe(true)
          expect(isValid(findProblems(o.pieces, sheet.items, { ...defaults, width: c.width }))).toBe(true)
        }
      }
    }
  }
})

test("FOB, gia công, giá loại trừ, giới hạn bàn và đơn trống", () => {
  const c = calculate(plan, order, 0, a, 2.6, true)!
  expect(c.metrics.sets).toBe(810)
  expect(c.gain).toBeCloseTo(c.quote - c.cost)
  expect(c.buy).toBeCloseTo(c.metrics.spread * 1.03)
  const cm = calculate(plan, order, 0, { ...a, share: 0 }, 2.6, false)!
  expect(cm.gain).toBeCloseTo(810 * a.quoteLabor - c.labor)
  expect(calculate(plan, order, 0, a, 0, true)).toBeNull()
  expect(calculate(plan, order, 0, { ...a, maxLength: 1 }, 2.6, true)).toBeNull()
  expect(scenarios(order, { S: 0, M: 0, L: 0, XL: 0 }, defaults).cells).toHaveLength(0)
})
