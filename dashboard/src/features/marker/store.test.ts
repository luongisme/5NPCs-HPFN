import { beforeEach, expect, test } from "vitest"
import { orderOf, pieces } from "../../demo/orders"
import type { Order } from "../../lib/plan"
import file228 from "../../../../data/sample/228.json"
import { findProblems, isValid, lengthOf, pliesLimit } from "./layout"
import {
  activeMarker, addMarker, approve, changeFabric, changeSettings, choosePlan, dragBy, drop, firstState, getState, importOrder, isOriginalOrder,
  isStale, nest, orderedOf, planMetrics, readyRuns, redo, reopen, requestReview, run, runQueue, saveHand, select, setColors, setState, startDrag,
  statusOf, stopJob, tablesOf, tick, undo, undoToast,
} from "./store"

const marker = () => activeMarker(getState())
const statuses = () => getState().markers.map(statusOf)
const length = () => lengthOf(pieces, marker().items)
beforeEach(() => setState(firstState()))

test("mọi sơ đồ ghi sẵn đều hợp lệ và đủ chi tiết", () => {
  for (const m of getState().markers) for (const { items, placed } of m.runs) {
    expect(placed).toBe(items.length)
    expect(isValid(findProblems(pieces, items, m.settings))).toBe(true)
  }
})

test("hai phương án cắt đúng số lượng đặt, mỗi bàn không quá 80 lớp", () => {
  const { markers } = getState(), { ordered, recorded, cutting } = orderOf("228")
  for (const plan of ["A", "B"] as const) {
    for (const size of ["S", "M", "L", "XL"] as const) {
      expect(cutting!.plans[plan].reduce((sum, [i, plies]) => sum + recorded[i].ratio[size] * plies, 0)).toBe(ordered[size])
    }
  }
  const [a, b] = (["A", "B"] as const).map(plan => planMetrics(markers, "228", plan, markers[0].settings))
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
  expect(isStale(marker())).toBe(false)
  changeSettings({ direction: 2 })
  expect(isStale(marker())).toBe(true)
  expect(isValid(findProblems(pieces, marker().items, marker().settings))).toBe(false)
})

test("đơn V3207-BLUE đủ số lượng đặt, đổi phương án của 228 không đụng tới nó", () => {
  const mine = () => getState().markers.filter(m => m.code === "V3207-BLUE"), { ordered } = orderOf("V3207-BLUE")
  for (const size of ["S", "M", "L", "XL"] as const) {
    expect(mine().reduce((sum, m) => sum + m.ratio[size] * m.plies, 0)).toBe(ordered[size])
  }
  choosePlan("B")
  expect(mine().map(m => m.plies)).toEqual([100, 40])
})

test("hàng chờ chạy lần lượt từng sơ đồ, dừng thì tới sơ đồ kế", () => {
  expect(statuses().slice(3, 6)).toEqual(["queued", "queued", "queued"])
  runQueue()
  expect(statuses().slice(3, 6)).toEqual(["running", "queued", "queued"])
  tick(100)
  expect(statuses().slice(3, 6)).toEqual(["done", "running", "queued"])
  tick(20)
  stopJob("m5")
  expect(getState().markers[4].runs.at(-1)).toMatchObject({ kind: "auto", seconds: 20 })
  expect(statuses().slice(3, 6)).toEqual(["done", "done", "running"])
  expect(marker().id).toBe("m1")
})

test("sửa sơ đồ đang chờ chạy thì nó rời hàng chờ", () => {
  setState({ id: "m5" })
  select([marker().items[0].id])
  run("turn")
  expect(marker()).toMatchObject({ queued: false, dirty: true })
})

test("gửi duyệt, duyệt, rồi lưu bản khác thì phải duyệt lại", () => {
  expect(statusOf(marker())).toBe("done")
  requestReview()
  expect(statusOf(marker())).toBe("review")
  approve(marker().run!)
  expect(statusOf(marker())).toBe("approved")
  run("compact")
  saveHand()
  expect(statusOf(marker())).toBe("done")
  undo()
  reopen()
  expect(statusOf(marker())).toBe("done")
})

test("không duyệt bản chưa lưu hoặc đã đổi cài đặt vải", () => {
  select([marker().items[0].id])
  run("tray")
  requestReview()
  expect(marker().review).toBeNull()
  undo()
  changeSettings({ gap: 2 })
  requestReview()
  expect(marker().review).toBeNull()
})

test("sơ đồ tự tạo bắt đầu trống và giác tạm được", async () => {
  const id = addMarker("V3207-BLUE", { S: 0, M: 1, L: 0, XL: 0 }, 10)
  setState({ id })
  expect(marker()).toMatchObject({ code: "V3207-BLUE", name: "SD-03", plies: 10 })
  expect(statusOf(marker())).toBe("new")
  await nest()
  expect(marker().runs[0]).toMatchObject({ kind: "auto", placed: 18 })
  expect(isValid(findProblems(pieces, marker().items, marker().settings))).toBe(true)
})

test("duyệt bản khác thì bản đó lên màn giác, hoàn tác về bản đang chỉnh dở", () => {
  const [draft, planned] = marker().runs
  select([marker().items[0].id])
  run("lock")
  approve(draft.id)
  expect(marker()).toMatchObject({ run: draft.id, dirty: false, items: draft.items })
  expect(statusOf(marker())).toBe("approved")
  undo()
  expect(marker()).toMatchObject({ run: planned.id, dirty: true })
  expect(statusOf(marker())).toBe("done")
})

test("chỉ so sánh các bản đủ chi tiết và còn đúng cài đặt vải", () => {
  const ready = () => readyRuns(marker()).length
  expect(ready()).toBe(2)
  select([marker().items[0].id])
  run("tray")
  saveHand()
  expect(marker().runs).toHaveLength(3)
  expect(ready()).toBe(2)
  changeSettings({ gap: 2 })
  expect(ready()).toBe(0)
  approve(marker().runs[0].id)
  expect(marker().review).toBeNull()
  changeSettings({ gap: 0, width: 1600 })
  expect(ready()).toBe(0)
})

test("đổi vải ở bước đơn hàng áp cho mọi sơ đồ của mã, đổi lại thì lần duyệt cũ còn hiệu lực", () => {
  const approved = () => getState().markers.find(m => m.id === "m7")!
  expect(statusOf(approved())).toBe("approved")
  const { width } = approved().settings
  expect(changeFabric("V3207-BLUE", { width: width - 20 })).toBe(true)
  expect(getState().markers.filter(m => m.settings.width === width - 20).map(m => m.code)).toEqual(["V3207-BLUE", "V3207-BLUE"])
  expect(statusOf(approved())).toBe("done")
  changeFabric("V3207-BLUE", { width })
  expect(statusOf(approved())).toBe("approved")
})

test("đổi vải thì dừng các sơ đồ đang chạy và đang chờ của mã đó, đổi số lớp tối đa thì không", async () => {
  runQueue()
  await expect.poll(statuses).toContain("running")
  changeFabric("228", { maxPlies: 60 })
  expect(statuses()).toContain("running")
  changeFabric("228", { direction: 1 })
  expect(statuses().filter(s => s === "running" || s === "queued")).toEqual([])
  expect(getState().markers.every(m => m.job === null)).toBe(true)
})

const file: Order = { ...(file228 as unknown as Order), W: 1450, order: { S: 10, M: 20 } }

test("nhập file có rập đã biết thì thay số lượng và khổ vải của mã đó, hoàn tác được", () => {
  expect(importOrder("don-moi", file)).toBe("m1")
  expect(orderedOf(getState().colors["228"])).toEqual({ S: 10, M: 20, L: 0, XL: 0 })
  expect(isOriginalOrder("228", getState().colors["228"])).toBe(false)
  expect(marker().settings.width).toBe(1450)
  undoToast()
  expect(isOriginalOrder("228", getState().colors["228"])).toBe(true)
  expect(marker().settings.width).toBe(1500)
})

test("nhập file có rập mới thì thêm một mã hàng với sơ đồ trống", () => {
  const id = importOrder("ma-moi", { ...file, pieces: file.pieces.slice(0, 3) })
  expect(getState().markers.at(-1)).toMatchObject({ id, code: "ma-moi", name: "SD-01", ratio: { S: 1, M: 1, L: 0, XL: 0 }, plies: 10, run: null })
  expect(getState().markers.at(-1)!.settings.width).toBe(1450)
  expect(orderedOf(getState().colors["ma-moi"])).toEqual({ S: 10, M: 20, L: 0, XL: 0 })
})

test("cộng số lượng của các màu", () => {
  const amounts = { S: 1, M: 2, L: 3, XL: 0 }, restore = setColors("228", [{ name: "Đen", amounts }, { name: "Xanh", amounts }])
  expect(orderedOf(getState().colors["228"])).toEqual({ S: 2, M: 4, L: 6, XL: 0 })
  restore()
  expect(isOriginalOrder("228", getState().colors["228"])).toBe(true)
})
