import { beforeEach, expect, test } from "vitest"
import { ordered, pieces, recorded } from "../../demo/order228"
import { findProblems, isValid, lengthOf, pliesLimit } from "../../lib/marker"
import {
  activeMarker, changeSettings, choosePlan, dragBy, drop, firstState, getState, nest, planMetrics, redo, run, select,
  setState, startDrag, tablesOf, tick, undo,
} from "./store"

const marker = () => activeMarker(getState())
const length = () => lengthOf(pieces, marker().items)
beforeEach(() => setState(firstState()))

test("mọi sơ đồ ghi sẵn đều hợp lệ và đủ chi tiết", () => {
  for (const m of getState().markers) for (const { items, placed } of m.runs) {
    expect(placed).toBe(items.length)
    expect(isValid(findProblems(pieces, items, m.settings))).toBe(true)
  }
})

test("hai phương án cắt đúng số lượng đặt, mỗi bàn không quá 80 lớp", () => {
  const { markers } = getState()
  for (const plan of ["A", "B"] as const) {
    for (const size of ["S", "M", "L", "XL"] as const) {
      expect(recorded.plans[plan].reduce((sum, [i, plies]) => sum + recorded.markers[i].ratio[size] * plies, 0)).toBe(ordered[size])
    }
  }
  const [a, b] = (["A", "B"] as const).map(plan => planMetrics(markers, plan, markers[0].settings))
  expect(a).toMatchObject({ sheets: 6, tables: 8, sets: 810 })
  expect(b).toMatchObject({ sheets: 3, tables: 5, sets: 810 })
  expect(a.fabric).toBeCloseTo(705.7, 1)
  expect(b.fabric).toBeCloseTo(707.4, 1)
  expect(Math.max(...tablesOf(markers[0]))).toBe(pliesLimit)
})

test("chọn phương án thì đổi số lớp, sơ đồ không có trong phương án thì chuyển sang sơ đồ khác", () => {
  setState({ id: "m4" })
  choosePlan("B")
  expect(marker().id).toBe("m1")
  expect(getState().markers.slice(0, 3).map(m => m.plies)).toEqual([190, 55, 25])
})

test("kéo dừng ở 8 m, hoàn tác và làm lại", () => {
  const before = length()
  select([marker().items[0].id])
  const drag = startDrag()!
  dragBy(drag, 99_999, 0)
  drop(drag)
  expect(length()).toBeCloseTo(8000)
  undo()
  expect(length()).toBe(before)
  redo()
  expect(length()).toBeCloseTo(8000)
})

test("khóa thì không kéo và không trả về khay được", () => {
  select([marker().items[0].id])
  run("lock")
  expect(startDrag()).toBeNull()
  run("tray")
  expect(marker().items.every(i => i.placed)).toBe(true)
})

test("nén không làm hỏng sơ đồ", () => {
  const before = length()
  run("compact")
  expect(length()).toBeLessThanOrEqual(before)
  expect(isValid(findProblems(pieces, marker().items, marker().settings))).toBe(true)
})

test("giác tự động phát lại bản ghi, hoàn tác về sơ đồ cũ", async () => {
  const before = length()
  await nest()
  tick(60)
  expect(marker()).toMatchObject({ job: null, dirty: false })
  expect(marker().runs.at(-1)).toMatchObject({ kind: "auto", number: 2, seconds: 100 })
  expect(length()).toBeLessThan(before)
  undo()
  expect(length()).toBe(before)
})

test("đổi cài đặt vải thì nhắc giác lại, đổi mục tiêu thì không", () => {
  changeSettings({ goal: 90 })
  expect(marker().stale).toBe(false)
  changeSettings({ direction: 2 })
  expect(marker().stale).toBe(true)
  expect(isValid(findProblems(pieces, marker().items, marker().settings))).toBe(false)
})
