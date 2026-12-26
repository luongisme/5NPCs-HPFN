import { expect, test } from "vitest"
import { orders } from "../../demo/orders"
import { assumptions, calculate, scenarios } from "./costModel"
import { defaults } from "./layout"
import type { OptionDetail } from "../../lib/api"

const order = orders[0], a = assumptions(defaults)
const detail = {
  name: "A", key: "A", width: order.width, mode: "free", edited: false,
  proposed: { table_len: null, max_sets: null, max_plies: 80 },
  metrics: { markers: 1, spreads: 2, total_m: 252.64, avg_m: 1.2632, per_size_m: [], efficiency: 80, waste_m: 50.528, minutes: 1 },
  markers: [{ marker_id: 1, spreads: [60, 40], length_m: 2.526, efficiency: 80, ratio: [{ size: "S", sets: 2 }], placements: [] }],
} satisfies OptionDetail

test("dùng tổng chưa làm tròn và đúng số bàn máy trả, đầu bàn và dự phòng chỉ cộng khi dự toán", () => {
  const plan = scenarios(order, detail)
  const c = calculate(plan, 200, { ...a, endLoss: 20 }, 2.6, true)!
  expect(c.metrics.tables).toBe(2)
  expect(c.metrics.fabric).toBe(252.64)
  expect(c.metrics.spread).toBeCloseTo(254.64)
  expect(c.buy).toBeCloseTo(254.64 * 1.03)
  expect(c.allocation.reduce((n, v) => n + v)).toBeCloseTo(1)
  expect(c.gain).toBeCloseTo(c.quote - c.cost)
  const cm = calculate(plan, 200, { ...a, share: 0 }, 2.6, false)!
  expect(cm.gain).toBeCloseTo(200 * a.quoteLabor - cm.labor)
})

test("R3.11e bỏ trống số lớp, tổng số bàn khớp từng dòng", () => {
  const plan = scenarios(order, { ...detail, proposed: { ...detail.proposed, max_plies: null },
    markers: [{ ...detail.markers[0], spreads: [30, 30, 40] }], metrics: { ...detail.metrics, spreads: 3 } })
  const c = calculate(plan, 200, a, 2.6, true)!
  expect(c.sheets.map(s => s.tables)).toEqual([3])
  expect(c.metrics.tables).toBe(c.sheets.reduce((n, s) => n + s.tables, 0))
})

test("thiếu phương án, giá bằng 0 hoặc đơn trống thì không ước tính", () => {
  expect(scenarios(order)).toBeNull()
  const plan = scenarios(order, detail)
  expect(calculate(plan, 200, a, 0, true)).toBeNull()
  expect(calculate(plan, 0, a, 2.6, true)).toBeNull()
})
