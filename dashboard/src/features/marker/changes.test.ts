import { expect, test } from "vitest"
import type { PlanRow, ServerOrder } from "../../lib/api"
import { changeRows } from "./changes"

const limits = { max_plies: 80, table_len: 8000, max_sets: null }
const row: PlanRow = { plan_id: "a", order_key: "original", order_name: "228", name: "", mode: "free",
  limits, proposed: limits, max_minutes: 5, best: "A", efficiency: 82, total_m: 830, created: "",
  state: "done", pinned: false, rank: null, markers: 1, spreads: 1, parent_id: null, elapsed_s: 300 }
const order: ServerOrder = { order_id: "original", width: 1500, table_len: null, warnings: [], pieces: [],
  order: [{ size: "S", quantity: 400 }, { size: "M", quantity: 410 }] }
const metrics = { total_m: 810, efficiency: 84 }
const narrow = { ...row, plan_id: "b", order_key: "narrow", total_m: 891 }
const orders = new Map([["narrow", { ...order, width: 1450 }]])

test("khổ khác chỉ giữ lần tốt nhất cùng số phút, hàng đầu lấy phương án đang chọn", () => {
  const rows = changeRows(row, order, metrics, [row, { ...narrow, efficiency: 80 }, narrow,
    { ...narrow, max_minutes: 10, efficiency: 91 }, { ...row, plan_id: "same" }], orders)
  expect(rows).toHaveLength(2)
  expect(rows[0]).toMatchObject({ label: "Bản đang chọn", total: 810, efficiency: 84, perUnit: 1 })
  expect(rows[1]).toMatchObject({ label: "Khổ 145 cm", efficiency: 82, tone: "text-bad" })
  expect(rows[1].delta).toBeCloseTo(0.1)
  expect(rows[1].percent).toBeCloseTo(10)
})

test("tổng mét tăng nhưng mỗi sản phẩm dùng ít vải hơn thì tô xanh", () => {
  const more = { ...order, order: [{ size: "S", quantity: 490 }, { size: "M", quantity: 410 }] }
  const rows = changeRows(row, order, metrics, [{ ...narrow, total_m: 855 }], new Map([["narrow", more]]))
  expect(rows[1]).toMatchObject({ label: "Số lượng 900 sản phẩm", total: 855, perUnit: 0.95, tone: "text-good" })
  expect(rows[1].delta).toBeCloseTo(-0.05)
  expect(rows[1].percent).toBeCloseTo(-5)
})

test("đổi cả khổ và chiều, không đoán khi chưa có đơn", () => {
  const rows = changeRows(row, order, metrics, [{ ...narrow, mode: "one" }, { ...narrow, order_key: "missing" }], orders)
  expect(rows.map(r => r.label)).toEqual(["Bản đang chọn", "Khổ 145 cm, Một chiều cả sơ đồ"])
})

test("phân biệt cơ cấu cỡ dù tổng không đổi", () => {
  const resized = { ...order, order: [{ size: "S", quantity: 410 }, { size: "M", quantity: 400 }] }
  const rows = changeRows(row, order, metrics, [narrow], new Map([["narrow", resized]]))
  expect(rows[1].label).toContain("S 410")
})

test("cùng cơ cấu cỡ theo thứ tự khác vẫn chỉ là một yêu cầu", () => {
  const sizes = [{ size: "A1", quantity: 400 }, { size: "A2", quantity: 410 }]
  const original = { ...order, order: sizes }
  const reordered = { ...order, order: sizes.toReversed() }
  expect(changeRows(row, original, metrics, [narrow], new Map([["narrow", reordered]]))).toHaveLength(1)
})

test("giữ năm thay đổi chênh lệch lớn nhất theo trị tuyệt đối, kể cả khi giảm", () => {
  const trials = [1, 2, 3, 4, 5, -6].map(n => ({ ...row, plan_id: String(n), total_m: 810 + n * 10,
    limits: { ...limits, table_len: Math.abs(n) * 1000 } }))
  const result = changeRows(row, order, metrics, trials, new Map())
  expect(result.map(r => r.total)).toEqual([810, 750, 860, 850, 840, 830])
  expect(result[1].label).toBe("Bàn dài 6 m")
})
