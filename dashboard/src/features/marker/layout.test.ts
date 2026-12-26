import { expect, test } from "vitest"
import { defaults, emptyItems, findProblems, findSpot, isValid, lengthOf, slideDistance, toPiece, turn, type Settings } from "./layout"

const pieces = new Map([
  toPiece({ id: "A", size: "S", quantity: 2, vertices: [[0, 0], [300, 0], [300, 500], [0, 500]] }, "A"),
].map(p => [p.key, p]))
const settings: Settings = { ...defaults, width: 1000, maxLength: 1000 }
const ratio = { S: 2, M: 0, L: 0, XL: 0 }
const at = (tx: number, ty: number) => ({ placed: true, tx, ty })
const [a, b, c, d] = emptyItems(pieces, ratio)

test("đủ chi tiết theo tỉ lệ cỡ, chia theo bộ", () => {
  expect([a, b, c, d].map(i => i.set)).toEqual([1, 1, 2, 2])
})

test("báo chồng lấn, ra ngoài khổ và quá chiều dài", () => {
  const problems = findProblems(pieces, [{ ...a, ...at(0, 0) }, { ...b, ...at(200, 0) }, { ...c, ...at(0, 600) }, { ...d, ...at(800, 0) }], settings)
  expect(problems.overlaps).toBe(1)
  expect(problems.overlapping).toEqual(new Set([a.id, b.id]))
  expect(problems.outside).toEqual(new Set([c.id, d.id]))
})

test("chiều vải: tự do, theo bộ, cả sơ đồ", () => {
  const items = [{ ...a, ...at(0, 0) }, { ...b, ...at(300, 0) }, turn(pieces, { ...c, ...at(0, 500) }), turn(pieces, { ...d, ...at(300, 500) })]
  const valid = (direction: 0 | 1 | 2) => isValid(findProblems(pieces, items, { ...settings, direction }))
  expect([valid(0), valid(1), valid(2)]).toEqual([true, true, false])
})

test("xoay giữ nguyên tâm, xoay hai lần về chỗ cũ", () => {
  const item = { ...a, ...at(120, 40) }
  expect(turn(pieces, item)).toMatchObject({ angle: 180, tx: 420, ty: 540 })
  expect(turn(pieces, turn(pieces, item))).toEqual(item)
})

test("trượt dừng khi chạm hoặc hết chiều dài", () => {
  const items = [{ ...a, ...at(0, 0) }, { ...b, ...at(500, 0) }]
  expect(slideDistance(pieces, items, [items[1]], settings, -1, 0)).toBeCloseTo(200, 0)
  expect(slideDistance(pieces, items, [items[1]], settings, 1, 0)).toBeCloseTo(200, 0)
})

test("tìm chỗ trống tới khi hết chiều dài", () => {
  let items = [a, b, c, d]
  for (const item of items) {
    const spot = findSpot(pieces, items, item, settings)!
    items = items.map(i => i.id === spot.id ? spot : i)
  }
  expect(isValid(findProblems(pieces, items, settings))).toBe(true)
  expect(lengthOf(pieces, items)).toBeCloseTo(600)
  expect(findSpot(pieces, items, { ...a, id: 0 }, { ...settings, maxLength: 899 })).toBeNull()
})

test("bộ đánh số liên tục qua cỡ, bản sao bắt đầu lại ở từng bộ", () => {
  const list = ["M", "S"].map(size => toPiece({ id: "R1", size, quantity: 2, vertices: [] }, "Túi"))
  const all = emptyItems(new Map(list.map(p => [p.key, p])), { S: 2, M: 1 })
  expect(all.map(i => [i.set, i.copy])).toEqual([[3, 0], [3, 1], [1, 0], [1, 1], [2, 0], [2, 1]])
})
