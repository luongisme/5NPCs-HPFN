import { expect, test } from "vitest"
import { samples } from "../../demo/orders"
import type { OptionDetail } from "../../lib/api"
import { defaults } from "../marker/layout"
import * as page from "../marker/costModel"
// @ts-expect-error The standalone Node server is plain JavaScript.
import * as bot from "../../../../ai/cost.mjs"

const order = samples[0]
const { size, id, vertices } = order.source[0]
const detail: OptionDetail = {
  key: "A", name: "A", width: order.width, mode: "one", edited: false,
  proposed: { max_plies: 60, max_sets: 4, table_len: 5000 },
  metrics: { markers: 1, spreads: 2, total_m: 98, waste_m: 18, efficiency: 81.63, avg_m: 0.98, per_size_m: [], minutes: 0 },
  markers: [{ marker_id: 1, spreads: [60, 40], length_m: 0.98, efficiency: 81.63, ratio: [{ size, sets: 1 }],
    placements: [{ set_id: 1, size, piece_id: id, copy: 1, angle: 0, tx: 0, ty: 0, locked: false }] }],
}

test.each([null, 85000])("FOB khớp trang chi phí ở giá %s đ/m", dong => {
  const inputs = page.assumptions(defaults)
  const price = dong ? dong / inputs.rate : inputs.quotePrice
  const expected = page.calculate(page.scenarios(order, detail), 100, inputs, price, true)!
  expect(Math.sign(expected.profit)).toBe(dong ? -1 : 1)
  expect(bot.assumptions()).toEqual(inputs)
  const cell = bot.scenarios({ pieces: [{ size, id, vertices }] }, detail)
  const result = bot.calculate(cell, 100, bot.assumptions(), price)
  for (const key of ["profit", "gain", "fabric", "labor", "buy"] as const) expect(result[key]).toBe(expected[key])
})
