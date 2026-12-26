import { expect, test } from "vitest"
import { defaults, fabricOf } from "./layout"
import { addPast, dayName, type PastOrder } from "./pastOrders"

const order: PastOrder = { at: 1, code: "228", name: "Quần jean", ordered: { S: 1, M: 0, L: 0, XL: 0 }, fabric: fabricOf(defaults), price: null }

test("giữ 30 đơn mới nhất", () => {
  const past = Array.from({ length: 40 }, (_, i) => i).reduce<PastOrder[]>((list, i) => addPast(list, { ...order, at: i, price: i + 1 }), [])
  expect(past).toHaveLength(30)
  expect(past[0].at).toBe(39)
})

test("gom theo ngày, kể cả khi sang tháng mới", () => {
  const now = new Date(2027, 0, 1, 0, 5).getTime()
  expect(dayName(new Date(2027, 0, 1, 0, 1).getTime(), now)).toBe("Hôm nay")
  expect(dayName(new Date(2026, 11, 31, 23, 50).getTime(), now)).toBe("Hôm qua")
  expect(dayName(new Date(2026, 11, 26).getTime(), now)).toBe("26/12/2026")
})
