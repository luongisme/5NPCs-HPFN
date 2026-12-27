import { expect, test } from "vitest"
import type { Marker, OptionDetail, PlanRow } from "../../lib/api"
import { insights } from "./insights"
import { cuttingTable } from "./usage"

const limits = { max_plies: 80, max_sets: null, table_len: 8000 }
const row: PlanRow = { plan_id: "a", name: "", order_name: "228", order_key: "original", mode: "free",
  created: "", rank: 1, parent_id: null, pinned: false, limits, proposed: limits, max_minutes: 5,
  state: "done", elapsed_s: 300, best: "A", efficiency: 80, total_m: 20, markers: 2, spreads: 3 }
const one: Marker = { marker_id: 1, spreads: [1, 2], length_m: 4, efficiency: 75,
  ratio: [{ size: "S", sets: 2 }, { size: "M", sets: 1 }], placements: [] }
const two: Marker = { ...one, marker_id: 2, spreads: [4], length_m: 2, efficiency: 87.5, ratio: [{ size: "M", sets: 3 }] }
const detail: OptionDetail = { key: "B", mode: "free", name: "B", width: 1500, edited: false, proposed: limits,
  markers: [one, two], metrics: { markers: 2, spreads: 3, total_m: 20, efficiency: 80, avg_m: 0.952,
    per_size_m: [], waste_m: 4, minutes: 5 } }
const other: PlanRow = { ...row, plan_id: "b", mode: "one", total_m: 32.3 }
const input = { row, detail, rows: [row, other], manual: 22, price: 50000, threshold: 0.125 }

test("2 m × 50.000 đồng, hai chiều bớt 12,3 m, 3/4 vải thừa, hai bàn mỏng, ngưỡng 12,5%", () => {
  const lines = insights(input)
  expect(lines).toHaveLength(5)
  expect(lines[0]).toMatchObject({ kind: "saved", value: "2,000 m", action: "Duyệt phương án này", tone: "good" })
  expect(lines[0].text).toMatch(/100.000 đ.*ghép tay trừ lùi/)
  expect(lines[1]).toMatchObject({ kind: "direction", value: "12,3 m", action: "Chỉ khóa một chiều khi vải có tuyết", tone: "good" })
  expect(lines[1].text).toContain("bớt")
  expect(lines[2]).toMatchObject({ kind: "waste", value: "3,000 m", action: "Xem lại sơ đồ này trước khi trải" })
  expect(lines[2].text).toMatch(/Sơ đồ 1.*75,0 %/)
  expect(lines[3]).toMatchObject({ kind: "thin", value: "2 bàn", action: "Gộp hoặc tăng lớp nếu xưởng cho phép" })
  expect(lines[4]).toMatchObject({ kind: "price", value: "12,5 %", action: "Chốt giá vải trước khi ký đơn" })
})

test("bỏ từng nhận xét khi thiếu mốc, dữ liệu sơ đồ hoặc ngưỡng", () => {
  expect(insights({ ...input, manual: undefined })).toHaveLength(4)
  expect(insights({ ...input, manual: 19 })).toHaveLength(4)
  expect(insights({ ...input, rows: [row] })).toHaveLength(4)
  expect(insights({ ...input, detail: { ...detail, metrics: { ...detail.metrics, waste_m: 0 } } })).toHaveLength(4)
  expect(insights({ ...input, detail: { ...detail, markers: [two] } })).toHaveLength(4)
  expect(insights({ ...input, threshold: null })).toHaveLength(4)
  expect(insights({ ...input, manual: undefined, rows: [], detail: { ...detail, markers: [] }, threshold: null })).toEqual([])
})

test("chỉ so cùng tên, đơn, phút và giới hạn, nói rõ khi tốn thêm", () => {
  const rows = [{ ...other, order_name: "khác" }, { ...other, order_key: "edited" }, { ...other, max_minutes: 1 },
    { ...other, limits: { ...limits, max_sets: 5 } }]
  expect(insights({ ...input, rows })).toHaveLength(4)
  const effect = insights({ ...input, rows: [{ ...other, total_m: 18 }] })[1]
  expect(effect.text).toContain("tốn thêm")
  expect(effect.value).toBe("2,0 m")
  expect(effect.tone).toBe("bad")
})

test("từng bàn nhân số bộ với lớp, cộng dồn đúng từng cỡ", () => {
  const ordered = [{ size: "S", quantity: 6 }, { size: "M", quantity: 15 }]
  const table = cuttingTable(detail, ordered)
  expect(table.rows.map(r => r.total)).toEqual([3, 9, 21])
  expect(table.rows[1].cut).toEqual({ S: 4, M: 2 })
  expect(table.totals).toEqual({ S: 6, M: 15 })
  expect(table.matches).toBe(true)
  expect(cuttingTable(detail, [{ size: "S", quantity: 21 }]).matches).toBe(false)
})
