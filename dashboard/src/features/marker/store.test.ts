import { beforeEach, expect, test, vi, afterEach } from "vitest"
import { orderOf, pieces, orders, samples } from "../../demo/orders"
import { findProblems, isValid, lengthOf } from "./layout"
import {
  activeMarker, changeFabric, dragBy, drop, firstState, getState, selectedRun, importOrder, isBusy, nudge, openPast, placeOne,
  backToFile, isChanged, redo, rememberOrder, run, select, setOrdered, setPrice, setState, startDrag, undo, undoToast,
} from "./store"
import { onFabric } from "./pointer"
import { nest } from "./server"
import { watchResults } from "./motion"

const marker = () => activeMarker(getState())
const length = () => lengthOf(pieces, marker().items)
beforeEach(() => {
  orders.splice(0, orders.length, ...samples)
  setState(firstState())
})
afterEach(() => vi.unstubAllGlobals())

test("chưa chạy thì không cần sơ đồ, mỗi đơn có cài đặt riêng", () => {
  expect(marker()).toBeUndefined()
  expect(isBusy(getState())).toBe(true)
  changeFabric("228", { width: 1450 })
  expect(getState().settings["V3207-BLUE"].width).toBe(1500)
  expect(getState().settings["228"].width).toBe(1450)
})

test("nhập cỡ số và cỡ khác, không tạo sơ đồ giả", () => {
  const code = importOrder("mới", { W: 1250, order: { "38": 7 }, pieces: ["38", "9", "2XL"].map(size =>
    ({ size, id: "T", quantity: 1, vertices: [[0, 0], [10, 0], [0, 20]] })) })
  expect(orderOf(code).sizes).toEqual(["2XL", "9", "38"])
  expect(getState().markers).toHaveLength(0)
  expect(getState().settings[code].width).toBe(1250)
})

test("về đơn gốc chỉ khôi phục dữ liệu có trong file", () => {
  const code = importOrder("thiếu", { W: 1500, order: { S: 0 }, pieces: samples[0].source.filter(p => p.size === "S") })
  setOrdered(code, { S: 20 })
  expect(isChanged(code)).toBe(false)
  changeFabric(code, { width: 1430 })
  expect(isChanged(code)).toBe(true)
  backToFile(code)
  expect(getState().ordered[code]).toEqual({ S: 20 })
  expect(isChanged(code)).toBe(false)
})

test("đổi số lượng và hoàn tác", () => {
  const restore = setOrdered("228", { S: 2, XXXL: 1 })
  expect(orderOf("228").sizes).toEqual(["S", "XXXL"])
  restore()
  expect(getState().ordered["228"]).toEqual(samples[0].ordered)
})

test("chốt đơn vào lịch sử, chốt lại đúng đơn cũ thì không thêm dòng", () => {
  rememberOrder("228")
  setOrdered("228", { S: 1, M: 2, L: 3, XL: 0 })
  rememberOrder("228")
  setOrdered("228", { S: 245, M: 245, L: 190, XL: 130 })
  rememberOrder("228")
  expect(getState().past.map(p => p.ordered.S)).toEqual([245, 1])
  setOrdered("228", { S: 0, M: 0, L: 0, XL: 0 })
  rememberOrder("228")
  expect(getState().past).toHaveLength(2)
})

test("mở lại đơn cũ trả về đúng số lượng, vải và giá, hoàn tác được", () => {
  setPrice("228", 95_000)
  rememberOrder("228")
  const [old] = getState().past
  setPrice("228", null)
  changeFabric("228", { width: 1400, direction: 2 })
  setOrdered("228", { S: 1, M: 0, L: 0, XL: 0 })
  expect(openPast(old)).toBe("228")
  expect(getState().prices["228"]).toBe(95_000)
  expect(getState().settings["228"]).toMatchObject({ width: 1500, direction: 0 })
  undoToast()
  expect(getState().prices["228"]).toBeUndefined()
  expect(getState().settings["228"]).toMatchObject({ width: 1400, direction: 2 })
  expect(getState().ordered["228"].S).toBe(1)
})


async function single() {
  const code = importOrder("vuông", { W: 1500, order: { S: 100 }, pieces: [
    { size: "S", id: "R1", quantity: 1, vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] },
  ] })
  const answers = [{ order_id: "base", warnings: [] }, { nest_id: "n" }, { state: "done", elapsed_s: 5, marker: {
    marker_id: 1, ratio: [{ size: "S", sets: 1 }], spreads: [], length_m: 0.06, efficiency: 5.3333,
    placements: [{ set_id: 1, size: "S", piece_id: "R1", copy: 0, angle: 180, tx: 60, ty: 80, locked: false }],
  } }]
  vi.stubGlobal("fetch", async () => Response.json(answers.shift()))
  await nest(code, { S: 1 })
}

test("trả về khay rồi đặt lại", async () => {
  await single()
  select([marker().items[0].id])
  run("tray")
  expect(length()).toBe(0)
  placeOne("R1", "S")
  expect(length()).toBe(60)
})

test("kéo dừng ở 8 m, hoàn tác và làm lại", async () => {
  await single()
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

test("khóa thì không kéo và không trả về khay được", async () => {
  await single()
  select([marker().items[0].id])
  run("lock")
  expect(startDrag()).toBeNull()
  run("tray")
  expect(marker().items.every(i => i.placed)).toBe(true)
})

test("R6 chỉ Nén phát tín hiệu, kéo, nhích, xoay và hoàn tác không phát lại", async () => {
  await single()
  const receive = vi.fn(), unwatch = watchResults(receive)
  try {
    select([marker().items[0].id])
    const drag = startDrag()!
    dragBy(drag, 100, 0)
    drop(drag)
    nudge(1, 0)
    run("turn")
    expect(receive).not.toHaveBeenCalled()
    run("compact")
    expect(receive.mock.calls[0][0].items).toBe(marker().items)
    expect(receive.mock.calls[0][0].server).toBeUndefined()
    undo()
    redo()
    expect(receive).toHaveBeenCalledOnce()
  } finally { unwatch() }
})

test("nén không làm hỏng sơ đồ", async () => {
  await single()
  const before = length()
  run("compact")
  expect(length()).toBeLessThanOrEqual(before)
  expect(isValid(findProblems(pieces, marker().items, marker().settings))).toBe(true)
})

test("từ gốc dưới trái, kéo lên 50 mm rồi áp sát mép trên", async () => {
  const { butt } = await import("./store")
  const { toSvg } = await import("./exportMarker")
  await single()
  const m = marker()
  expect(toSvg(selectedRun(m)!)).toContain("M60.0 1420.0L0.0 1420.0L0.0 1500.0")
  select([m.items[0].id])
  const drag = startDrag()!
  dragBy(drag, 0, 50)
  drop(drag)
  expect(marker().items[0].ty).toBe(130)
  butt(0, 1)
  expect(marker().items[0].ty).toBeCloseTo(1500, 0)
})

test("con trỏ 2D và khay dùng chung gốc dưới trái sau khi đổi tỉ lệ", () => {
  class ScreenPoint {
    x: number
    y: number
    constructor(x: number, y: number) { this.x = x; this.y = y }
    matrixTransform() { return { x: this.x * 2, y: this.y * 2 } }
  }
  vi.stubGlobal("DOMPoint", ScreenPoint)
  const svg = { dataset: { width: "1500" }, getScreenCTM: () => ({ inverse: () => ({}) }) } as unknown as SVGSVGElement
  expect(onFabric(svg, { clientX: 25, clientY: 750 })).toEqual([50, 0])
  expect(onFabric(svg, { clientX: 25, clientY: 725 })).toEqual([50, 50])
})
