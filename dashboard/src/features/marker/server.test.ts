import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { importFile, OrderStep } from "./OrderStep"
import { OrderPicker } from "./OrderPicker"
import { AskButton, OrderHistory, openHistory } from "./OrderHistory"
import { openImported } from "./importBatch"
import * as orderTable from "../../lib/orderTable"
import { Fabric } from "./Fabric"
import { normsCsv, usage } from "./usage"
import { Inspector } from "./Inspector"
import { SolidInspector } from "./SolidInspector"
import { RunView } from "./RunView"
import { Progress } from "./CutPlans"
import { appliedEfficiency, watchResults } from "./motion"
import { findProblems } from "./layout"
import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { orderOf, orders, pieces, samples } from "../../demo/orders"
import { fromPlacements, toPlacements } from "./placements"
import { saveEdit, renest } from "./editing"
import { runLog } from "./runLog"
import { Compare, Handover, ServerLinks } from "./Compare"
import * as savedPlans from "./savedPlans"
import { historyAction, pinnedFirst, canContinue, runHistory } from "./planHistory"
import { lookAt } from "./scene"
import { listPlans, pinPlan, type PlanRow, type Key, type PlanStatus, type OptionDetail } from "../../lib/api"
import {
  activeMarker, changeFabric, changeSettings, firstState, getState, importOrder, isBusy, nudge, openMarker, openOrder, selectedRun,
  run, setAngle, undo, select, setLimits, setMinutes, setOrdered, setSingle, setState, signature, tablesOf,
} from "./store"
import { choosePlan, dismissPlan, nest, readyOrder, restorePlan, resumePlan, startPlan, stopJob } from "./server"
import { approvedPlan, approvePlan, chosenPlan, choosePlan as pickPlan } from "./chosen"
import { sizeColors } from "./colors"

const code = "228", plan = "d9e05754ec6d73d7"
const proposed = { max_plies: 80, max_sets: 4, table_len: 8000 }
const row = { plan_id: plan, mode: "free", state: "done", best: "A", pinned: false, max_minutes: 1, limits: { ...proposed, max_sets: null } } as PlanRow
// GET /plans/d9e05754ec6d73d7/options/A, 27-12-2026. Chỉ giữ vị trí đầu.
const metrics = { avg_m: 1.0657924375, efficiency: 83.74802104959576, markers: 3, minutes: 1.001436845,
  per_size_m: [{ m: 0.7472672499999999, size: "XS" }, { m: 1.0786297500000002, size: "XL" }, { m: 1.358643, size: "XXXL" }],
  spreads: 3, total_m: 255.79018500000004, waste_m: 41.570967023400065 }
const placement = { angle: 0 as const, copy: 0, locked: false, piece_id: "BK", set_id: 1, size: "XXXL", tx: 612.731, ty: 184.815 }
const sheet = { efficiency: 82.3151314436537, length_m: 2.717286, marker_id: 1,
  placements: [{ ...placement, size: "S" }], ratio: [{ size: "S", sets: 2 }], spreads: [60, 40] }
const detail = (key: Key = "A", tx = placement.tx): OptionDetail => ({
  key, name: key, mode: "free", width: 1500, edited: false, proposed, metrics,
  markers: [{ ...sheet, placements: [{ ...sheet.placements[0], tx }] }],
})
const status = (state: PlanStatus["state"] = "done", best: Key | null = "A"): PlanStatus => ({
  state, best, step: state === "failed" ? "Không thể giác." : "Đang giác", queue_place: 2, elapsed_s: 42, proposed,
  options: (["A", "B", "C"] as const).map(key => ({ key, name: key, valid: true, edited: false,
    markers: 8, spreads: 9, total_m: 999, efficiency: key === "B" ? 71 : 90 })),
})
const order = () => ({ order_id: "base", width: 1500, table_len: null, warnings: [],
  order: [{ size: "S", quantity: 245 }], pieces: orderOf(code).source })
const created = { plan_id: plan }, nested = { nest_id: "n" }
const result = { state: "done", marker: { ...sheet, spreads: [] }, elapsed_s: 8 }
const fail = (n: number) => new Response(JSON.stringify({ error: "Lỗi " + n }), { status: n })
const requests: { path: string; body?: Record<string, unknown> }[] = []
const replies: unknown[] = []
const marker = () => activeMarker(getState())
const work = () => getState().work[code]
beforeEach(() => {
  vi.useFakeTimers()
  pickPlan(code, undefined)
  approvePlan(code, undefined)
  for (const r of runLog.read()) runLog.remove(r.id)
  orders.splice(0, orders.length, ...samples.map(o => ({ ...o, base: { ...o.base } })))
  setState(firstState())
  requests.length = replies.length = 0
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    requests.push({ path: url.replace("/api/final", ""), body: init.body && JSON.parse(String(init.body)) })
    if (!replies.length) throw Error("Thiếu phản hồi")
    const reply = await replies.shift()
    if (reply instanceof Error) throw reply
    return reply instanceof Response ? reply : Response.json(reply)
  })
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

test("228 dùng đúng đơn gốc một lần, không phát lại, số liệu và hai bàn theo máy", async () => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  await readyOrder(code)
  expect(requests.map(r => r.path)).toEqual(["/orders", "/plans", "/plans/" + plan, "/plans/" + plan + "/options/A"])
  expect(requests[0].body).toMatchObject({ W: 1500, order: { S: 245, M: 245, L: 190, XL: 130 } })
  expect(requests[1].body).toMatchObject({ mode: "free", limits: { ...proposed, max_sets: null }, max_minutes: 5 })
  expect(work().detail?.metrics).toEqual(metrics)
  expect(marker()).toMatchObject({ id: plan + "-1", plies: 100 })
  expect(selectedRun(marker())).toMatchObject({ efficiency: sheet.efficiency, length: sheet.length_m * 1000 })
  expect(marker().items[0]).toMatchObject({ tx: 612.731, ty: 184.815, angle: 0 })
  expect(tablesOf(marker())).toEqual([60, 40])
})

test("145 cm, ba cỡ dương, hai cỡ ước tính và bộ nhớ đơn biến thể", async () => {
  changeFabric(code, { width: 1450 })
  setOrdered(code, { S: 0, XL: 120, XXXL: 60, XS: 60 })
  const base = order(), extra = ["XS", "XXXL"].map(size => ({ ...base.pieces[0], size }))
  replies.push(base, { ...base, order_id: "v", pieces: [...base.pieces, ...extra] })
  expect((await readyOrder(code)).order_id).toBe("v")
  expect((await readyOrder(code)).order_id).toBe("v")
  expect(requests).toHaveLength(2)
  expect(requests[0].body?.W).toBe(1500)
  expect(requests[1]).toEqual({ path: "/orders/base/variant", body: { width: 1450, order: [
    { size: "XS", quantity: 60 }, { size: "XL", quantity: 120 }, { size: "XXXL", quantity: 60 },
  ] } })
  expect(orderOf(code).pieceList.filter(p => p.estimated).map(p => p.size)).toEqual(["XS", "XXXL"])
  expect(new Set(["XS", "XXXL", "3XL", "38", "40", "XL"].map(k => sizeColors[k].fill)).size).toBe(6)
  const other = importOrder("khác", { W: 1410, order: { S: 9 }, pieces: base.pieces })
  expect(other).toBe("khác")
  replies.push(base)
  await readyOrder(other)
  expect(requests[2]).toEqual({ path: "/orders", body: { W: 1410, order: { S: 9 }, pieces: base.pieces } })
})

test.each([[1, "set"], [2, "one"]] as const)("chiều %i và giới hạn trống", async (direction, mode) => {
  changeFabric(code, { direction })
  setLimits(code, { table_len: null, max_plies: null, max_sets: 7 })
  replies.push(order(), created, status("stopped", null))
  await startPlan(code, 60)
  expect(requests[1].body).toMatchObject({ mode, max_minutes: 60, limits: { table_len: 8000, max_plies: 80, max_sets: 7 } })
  expect(requests).toHaveLength(3)
})

test.each([["gợi ý", null, 1, 5], ["tự nhập", { S: 2, M: 0 }, 500, 300]] as const)("giác riêng %s và giác lại", async (_, ratio, seconds, expected) => {
  setLimits(code, { max_sets: 4, table_len: null })
  replies.push(order(), nested, result, nested, result)
  await nest(code, ratio, seconds)
  expect(requests[1].body).toEqual({ order_id: "base", mode: "free", max_sets: 4, ratio: ratio && sheet.ratio, table_len: 8000, seconds: expected })
  expect(selectedRun(marker())!.settings.maxSeconds).toBe(expected)
  expect(marker().settings.maxSeconds).toBe(getState().settings[code].maxSeconds)
  expect(tablesOf(marker())).toEqual([])
  await nest()
  expect(requests[3].body?.ratio).toEqual(sheet.ratio)
  expect(runLog.read().filter(r => r.kind !== "draft")).toHaveLength(2)
})

test.each(["variant", "plans", "nest"])("404 khi tạo %s tải lại gốc và tạo biến thể đúng một lần", async kind => {
  changeFabric(code, { width: 1450 })
  const v = { ...order(), order_id: "v" }
  replies.push(order(), ...kind === "variant" ? [] : [v], fail(404), { ...order(), order_id: "new" }, v)
  if (kind === "plans") { replies.push(created, status(), detail()); await startPlan(code) }
  else if (kind === "nest") { replies.push(nested, result); await nest(code, null) }
  else await readyOrder(code)
  expect(requests.filter(r => r.path === "/orders")).toHaveLength(2)
  expect(requests.filter(r => r.path.endsWith("/variant")).map(r => r.path)).toEqual(["/orders/base/variant", "/orders/new/variant"])
  if (kind !== "variant") expect(requests.filter(r => r.path === "/" + kind)).toHaveLength(2)
})

test.each(["plan", "option", "nest"])("404 khi đọc %s không tải lại", async kind => {
  replies.push(order(), kind === "nest" ? nested : created, ...kind === "option" ? [status()] : [], fail(404))
  if (kind === "nest") await nest(code, null)
  else await startPlan(code)
  expect(work().error).toBe("Lỗi 404")
  expect(requests.filter(r => r.path === "/orders")).toHaveLength(1)
})

test.each([0, 400, 404, 429, "failed"])("lỗi %s giữ sơ đồ trước", async error => {
  replies.push(order(), nested, result)
  await nest(code, null)
  const before = marker()
  if (error === "failed") replies.push(created, { ...status("failed", null), options: [] })
  else if (error === 404) replies.push(fail(404), order(), fail(404))
  else replies.push(error ? fail(Number(error)) : Error())
  await startPlan(code)
  expect(work().error).toBe(error === "failed" ? "Không thể giác." : error ? "Lỗi " + error : "Không kết nối được máy chủ.")
  expect(marker().items).toBe(before.items)
  expect(isBusy(getState())).toBe(false)
})

test("một vòng lặp, không có phương án thì không đọc, theo best dù đã chọn khác, dừng giữ kết quả", async () => {
  replies.push(order(), created, { ...status("queued", null), options: [] }, status("running", "B"), detail("B"))
  await startPlan(code)
  expect(requests).toHaveLength(3)
  expect(work().curve).toEqual([])
  await vi.advanceTimersByTimeAsync(1000)
  expect(work().detail?.key).toBe("B")
  const before = marker().items
  select([before[0].id])
  run("tray")
  expect(marker().items).toBe(before)
  replies.push(detail("C"), {}, status("stopped", "B"), detail("C"))
  await choosePlan("C")
  await stopJob()
  await vi.advanceTimersByTimeAsync(3000)
  expect(work().curve.at(-1)).toEqual([42, 71])
  expect(work().detail?.key).toBe("C")
  expect(requests.filter(r => r.path === "/plans/" + plan)).toHaveLength(3)
  expect(isBusy(getState())).toBe(false)
})

test("lựa chọn đến muộn không ghi đè cùng mã sơ đồ", async () => {
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), detail(), late.promise, detail("C", 300))
  await startPlan(code)
  const b = choosePlan("B")
  await choosePlan("C")
  late.resolve(detail("B", 200))
  await b
  expect(marker().items[0].tx).toBe(300)
  expect(work().detail?.key).toBe("C")
})

test("mở mã khác không ngắt lượt chạy hoặc chuyển trang", async () => {
  replies.push(order(), created, status("running", null), status(), detail())
  await startPlan(code)
  openOrder("V3207-BLUE")
  await vi.advanceTimersByTimeAsync(1000)
  expect(getState().code).toBe("V3207-BLUE")
  expect(getState().markers[0].id).toBe(plan + "-1")
})

test("đơn cũ trả lời muộn không thay biến thể mới", async () => {
  const late = Promise.withResolvers<ReturnType<typeof order>>()
  replies.push(order(), late.promise, { ...order(), order_id: "latest" })
  changeFabric(code, { width: 1400 })
  const first = readyOrder(code).catch(() => null)
  await vi.advanceTimersByTimeAsync(0)
  changeFabric(code, { width: 1600 })
  await readyOrder(code)
  late.resolve(order())
  await first
  expect((await readyOrder(code)).order_id).toBe("latest")
})

test.each([1, 7, 99])("tải lại sơ đồ %i theo phương án tốt nhất, thiếu thì lấy đầu tiên", async n => {
  const b = detail("B")
  replies.push(order(), [row], status("done", "B"), { ...b, markers: [sheet, { ...sheet, marker_id: 7 }] })
  await restorePlan(plan, n)
  expect(marker().id).toBe(plan + "-" + (n === 7 ? 7 : 1))
  expect(requests.map(r => r.path)).toEqual(["/plans/" + plan + "/order", "/plans?sort=new", "/plans/" + plan, "/plans/" + plan + "/options/B"])
})

test("mở lại kế hoạch lấy tên đơn đã lưu, không lấy mã kế hoạch", async () => {
  replies.push(order(), [{ ...row, order_name: "V3207" }], status(), detail())
  await restorePlan(plan, 1)
  expect(getState().code).toBe("V3207")
})

test("chặn gửi trùng khi kế hoạch đang gửi", async () => {
  const late = Promise.withResolvers<typeof created>()
  replies.push(order(), late.promise, status(), detail())
  const first = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  await startPlan(code)
  late.resolve(created)
  await first
  expect(marker().id).toBe(plan + "-1")
  expect(requests.filter(r => r.path === "/orders")).toHaveLength(1)
  expect(requests.filter(r => r.path === "/plans")).toHaveLength(1)
})

test("thay số lượng giữa hai lượt đọc không nhận sơ đồ của đơn cũ", async () => {
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), late.promise)
  const first = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  setOrdered(code, { S: 9 })
  late.resolve(detail())
  await first
  expect(marker()).toBeUndefined()
  expect(work().busy).toBe(false)
})

test("phương án vắng mặt không được gọi, đổi kế hoạch không giữ lựa chọn cũ", async () => {
  const s = status()
  replies.push(order(), created, { ...s, options: s.options.slice(0, 2) }, detail(), detail("B"), { plan_id: "p2" }, status(), detail())
  await startPlan(code)
  await choosePlan("C")
  expect(requests.some(r => r.path.endsWith("/C"))).toBe(false)
  await choosePlan("B")
  await startPlan(code)
  expect(work().detail?.key).toBe("A")
  expect(marker().id).toBe("p2-1")
})

test("mở cùng kế hoạch đang chạy không tạo vòng đọc thứ hai", async () => {
  replies.push(order(), [row], status("running", null), status(), detail())
  await Promise.all([restorePlan(plan, 1), restorePlan(plan, 1)])
  await restorePlan(plan, 1)
  await vi.advanceTimersByTimeAsync(2000)
  expect(requests.filter(r => r.path.endsWith("/order"))).toHaveLength(1)
  expect(requests.filter(r => r.path.endsWith(plan))).toHaveLength(2)
})

test("mở đơn có cỡ ước tính dùng lại mã đã lưu, không tải rập ước tính", async () => {
  const base = order()
  replies.push({ ...base, warnings: ["Cỡ XS được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt."],
    order: [...base.order, { size: "XS", quantity: 8 }], pieces: [...base.pieces, { ...base.pieces[0], size: "XS" }] },
    [row], status(), detail(), nested, result)
  await restorePlan(plan, 1)
  await nest()
  expect(requests.slice(4).map(r => r.path)).toEqual(["/nest", "/nest/n"])
  expect(orderOf(getState().code).source.some(p => p.size === "XS")).toBe(false)
})

test("giới hạn máy đề xuất không thay giá trị trống gửi lên", async () => {
  setLimits(code, { table_len: null, max_plies: null, max_sets: null })
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  expect(getState().limits[code]).toEqual({ max_plies: null, max_sets: null, table_len: null })
  expect(marker().settings.maxLength).toBe(8000)
  expect(marker().settings.maxPlies).toBe(80)
})

test.each([[9000, 100], [null, null]])("kế hoạch cũ bàn %s, %s lớp chạy lại ở mức tối đa", async (table_len, max_plies) => {
  setLimits(code, { table_len, max_plies })
  replies.push(order(), created, status(), detail(), nested, result)
  await startPlan(code)
  expect(requests[1].body).toMatchObject({ limits: { max_plies: 80, table_len: 8000 } })
  expect(getState().limits[code]).toMatchObject(table_len ? { max_plies: 80, table_len: 8000 } : { max_plies, table_len })
  expect(work().signature).toBe(signature(code))
  setLimits(code, { table_len, max_plies })
  await nest(code, null, 5)
  expect(requests.at(-2)!.body).toMatchObject({ table_len: 8000 })
})

test("đơn đã đổi được ghi rõ, gửi tên riêng và quay về đơn gốc được", async () => {
  const { isChanged, backToFile } = await import("./store")
  const html = () => renderToStaticMarkup(createElement(OrderStep, { whole: false, askPrice: false, header: buttons => buttons }))
  const before = getState().ordered[code]
  expect(isChanged(code)).toBe(false)
  expect(html()).not.toContain("Về đơn gốc")
  setOrdered(code, { S: 245, M: 245, L: 190, XL: 100, XXL: 0 })
  expect(isChanged(code)).toBe(true)
  setOrdered(code, { ...before, XXL: 120 })
  changeFabric(code, { width: 1450 })
  expect(html()).toContain("khổ 150 → 145 cm, cỡ XXL 0 → 120.")
  replies.push({ ...order(), order_id: "base" }, { ...order(), order_id: "next", width: 1450 }, created, status("stopped", null))
  await startPlan(code)
  expect(requests.find(r => r.path === "/plans")!.body).toMatchObject({ order_name: "228, đã đổi" })
  backToFile(code)
  expect(getState().ordered[code]).toEqual(before)
  expect(getState().settings[code].width).toBe(1500)
  expect(isChanged(code)).toBe(false)
})

test("chỉ báo đúng giới hạn đã hạ, giữ nguyên số trong mức", async () => {
  setLimits(code, { table_len: 9000, max_plies: 45 })
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  expect(requests[1].body).toMatchObject({ limits: { max_plies: 45, table_len: 8000 } })
  expect(getState().toast?.text ?? JSON.stringify(getState().toast)).toContain("Đã hạ bàn xuống mức tối đa 8 m.")
})

test("giác tự động không gán bàn của bản kế hoạch cho kết quả giác riêng", async () => {
  replies.push(order(), created, status(), detail(), nested, result)
  await startPlan(code)
  await nest()
  expect(tablesOf(marker())).toEqual([])
  expect(runLog.read().filter(r => r.kind !== "draft")).toHaveLength(2)
  undo()
  expect(tablesOf(marker())).toEqual([60, 40])
})

test("giới hạn nhập tay không vượt 80 lớp và bàn 8 m, xóa trống trở về mức tối đa", async () => {
  const { capLimit } = await import("./layout")
  expect([100, 80, 45, null].map(v => capLimit("max_plies", v))).toEqual([80, 80, 45, 80])
  expect([10000, 8000, 6200, null].map(v => capLimit("table_len", v))).toEqual([8000, 8000, 6200, 8000])
  expect([200, null].map(v => capLimit("max_sets", v))).toEqual([200, null])
  const html = renderToStaticMarkup(createElement(OrderStep, { whole: false, askPrice: false, header: buttons => buttons }))
  for (const text of ['max="80"', 'max="8"', "Tối đa 80 lớp và bàn dài 8 m."]) expect(html).toContain(text)
})

test("đơn chưa có sơ đồ, thêm cỡ ước tính, chỉnh khổ và xóa giới hạn", () => {
  changeFabric(code, { width: 1450 })
  setLimits(code, { max_plies: null, table_len: null })
  setOrdered(code, { S: 0, XS: 7, XL: 5 })
  const html = renderToStaticMarkup(createElement(OrderStep, { whole: false, askPrice: false, header: buttons => buttons }))
  for (const text of ["Thêm cỡ", "Cỡ XS", "Xóa cỡ XS", "Xóa cỡ S", "rập ước tính", "Theo file: 150 cm", "Bộ tối đa / sơ đồ",
    "Lập kế hoạch cắt", "Giác một sơ đồ", "Máy gợi ý", "Mẫu"]) expect(html).toContain(text)
  expect(html.match(/placeholder="Máy đề xuất"/g)).toHaveLength(3)
  expect(html).not.toContain("Xóa cỡ XL")
  expect(html).not.toContain("Thiếu cỡ")
})

test.each(["2D", "3D"])("%s dùng thẻ từ trạng thái và chỉ số chi tiết từ máy", async mode => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  const problems = findProblems(pieces, marker().items, marker().settings)
  const html = renderToStaticMarkup(mode === "2D" ? createElement(Inspector, { problems }) : createElement(SolidInspector))
  for (const text of ["Phương án", "A · A", "B · B", "C · C", "90,00 %", "999,000 m", "8 sơ đồ", "9 bàn",
    "83,75 %", "255,790 m", "Bàn 1 · 60 lớp", "Bàn 2 · 40 lớp"]) expect(html).toContain(text)
})

test("hàng chờ không có best hiển thị gạch ngang", async () => {
  replies.push(order(), created, status("queued", null))
  await startPlan(code)
  const html = renderToStaticMarkup(createElement(Progress))
  expect(html).toContain("Vị trí chờ 2")
  expect(html).toContain("Tốt nhất –")
  expect(html).toContain("Dừng, giữ kết quả")
})

test("chọn lại kế hoạch cũ trong cùng phiên giữ phương án theo mã kế hoạch", async () => {
  replies.push(order(), created, status(), detail(), detail("B"), { plan_id: "new" }, status(), detail(),
    order(), [row], status(), detail("B"))
  await startPlan(code)
  await choosePlan("B")
  await startPlan(code)
  await restorePlan(plan, 1)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/B")
})

test("máy từ chối giác riêng giữ nguyên bản trước", async () => {
  replies.push(order(), nested, result, nested, { state: "failed", marker: null, error: "Vải quá hẹp." })
  await nest(code, null)
  const first = marker()
  await nest()
  expect(work().error).toBe("Vải quá hẹp.")
  expect(marker()).toBe(first)
})

test.each(["failed", "404", "stopped"])("kế hoạch thay thế %s chưa có phương án giữ cả số liệu cũ", async reason => {
  replies.push(order(), created, status(), detail(), { plan_id: "next" },
    reason === "404" ? fail(404) : { ...status(reason === "failed" ? "failed" : "stopped", null), options: [] })
  await startPlan(code)
  const old = marker()
  await startPlan(code)
  expect(marker()).toBe(old)
  expect(work().detail?.metrics).toEqual(metrics)
  expect(work().planId).toBe(plan)
  if (reason !== "stopped") expect(work().error).toBe(reason === "404" ? "Lỗi 404" : "Không thể giác.")
})

test("cỡ ước tính từ tệp không tham gia so rập hay tải lên", async () => {
  const src = order().pieces
  const extra = { ...src[0], size: "XS" }
  const target = importOrder("mẫu", { W: 1500, order: { S: 1, XS: 3 }, pieces: [...src, extra], estimated: ["XS"] })
  replies.push(order(), { ...order(), pieces: [extra] })
  await readyOrder(target)
  expect(requests[0].body?.pieces).toEqual(src)
  expect(requests[1].path).toBe("/orders/base/variant")
})

test("phản hồi cuối của best không hủy lựa chọn mới đang tải", async () => {
  const first = Promise.withResolvers<OptionDetail>(), newer = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), first.promise, newer.promise)
  const pending = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  const choice = choosePlan("C")
  first.resolve(detail())
  await pending
  newer.resolve(detail("C", 444))
  await choice
  expect(work().detail?.key).toBe("C")
  expect(marker().items[0].tx).toBe(444)
})

// POST /check, kế hoạch d9e05754ec6d73d7, sơ đồ 1, 27-12-2026
const ok = { efficiency: 82.31513144365371, incomplete_sets: [], length_m: 2.717286, ok: true, problems: [] }
const lock = () => { select([marker().items[0].id]); run("lock") }
const exportsHtml = () => renderToStaticMarkup(createElement(Handover, { dirty: marker().dirty, run: selectedRun(marker())! }))

test("vị trí khứ hồi kể cả bản sao đảo thứ tự, giữ mã rập gốc", () => {
  const placed = [1, 0].flatMap(copy => [1, 2, 3].map(set_id => ({ ...placement, copy, set_id, size: set_id === 3 ? "M" : "S" })))
  const items = fromPlacements(code, placed)
  expect(toPlacements(items)).toEqual(placed)
  expect(toPlacements(items.map((i, n) => n === 3 ? { ...i, placed: false } : i))).toEqual(placed.filter((_, n) => n !== 3))
})

test.each([400, 409])("PUT %i giữ bản chỉnh, số liệu và địa chỉ phía máy", async error => {
  replies.push(order(), created, status(), detail(), ok, new Response(JSON.stringify({ error: "Sơ đồ 1 chồng lấn" }), { status: error }))
  await startPlan(code)
  const url = "/api/final/plans/" + plan + "/options/A/export"
  expect(exportsHtml()).not.toContain(url)
  expect(exportsHtml()).toContain("Đang kiểm tra phiên bản")
  lock()
  await vi.advanceTimersByTimeAsync(300)
  await Promise.all([saveEdit(), saveEdit()])
  expect(requests.filter(r => r.path.endsWith("/markers/1"))).toHaveLength(1)
  expect(work().error).toBe("Sơ đồ 1 chồng lấn")
  expect(work().detail?.metrics).toEqual(metrics)
  expect(marker().dirty && marker().items[0].locked).toBe(true)
  expect(exportsHtml()).not.toContain(url)
  expect(exportsHtml()).toContain("Lưu bản chỉnh trước")
})

test("kiểm tra sau 300 ms, bỏ kết quả cũ, bản riêng chỉ lưu khi máy đồng ý", async () => {
  const late = Promise.withResolvers<typeof ok>()
  replies.push(order(), nested, result, late.promise, { ...ok, ok: false, incomplete_sets: [{ set_id: 2, size: "M", missing: ["FRP"] }] }, ok)
  await nest(code, null)
  lock()
  await vi.advanceTimersByTimeAsync(299)
  expect(requests.at(-1)?.path).toBe("/nest/n")
  await vi.advanceTimersByTimeAsync(1)
  run("lock")
  nudge(1, 0)
  await vi.advanceTimersByTimeAsync(300)
  late.resolve(ok)
  await vi.advanceTimersByTimeAsync(0)
  expect(requests.filter(r => r.path === "/check")).toHaveLength(2)
  expect(renderToStaticMarkup(createElement(Inspector, { problems: findProblems(pieces, marker().items, marker().settings) }))).toContain("Bộ 2 (M) thiếu FRP")
  await saveEdit()
  expect(marker().dirty).toBe(true)
  lock()
  await vi.advanceTimersByTimeAsync(300)
  await saveEdit()
  expect(runLog.read().filter(r => r.kind !== "draft")).toHaveLength(2)
  expect(exportsHtml()).toContain("Sơ đồ này (JSON)")
  expect(exportsHtml()).not.toContain("/export")
})

test("giác lại giữ bàn, chặn sửa và lưu đúng phương án, hoàn tác sau PUT phải lưu lại", async () => {
  const locked = { ...sheet.placements[0], locked: true }
  const updated = { ...detail(), metrics: { ...metrics, total_m: 270 }, markers: [{ ...sheet, placements: [locked] }] }
  replies.push(order(), created, status(), detail(), nested, { ...result, marker: { ...result.marker, placements: [locked] } }, ok, updated)
  await startPlan(code)
  lock()
  const old = marker()
  const pending = renest(400)
  run("lock")
  await renest()
  await pending
  expect(requests.filter(r => r.path === "/renest").map(r => r.body)).toEqual([{ plan_id: plan, placements: [locked], seconds: 300, ratio: sheet.ratio }])
  expect(marker()).toMatchObject({ dirty: true, ratio: old.ratio, spreads: old.spreads, id: old.id })
  await vi.advanceTimersByTimeAsync(300)
  await saveEdit()
  expect(work().detail?.metrics.total_m).toBe(270)
  expect(work().status?.options[0].total_m).toBe(270)
  expect(getState().choices[plan]).toBe("A")
  expect(selectedRun(marker())).toMatchObject({ planId: plan, option: "A", kind: "hand" })
  expect(marker().dirty).toBe(false)
  undo()
  expect(marker().dirty).toBe(true)
})

test.each([0, 1, 2] as const)("góc từng rập khi chiều %i", async direction => {
  setAngle(code, "BK", 0)
  changeFabric(code, { direction })
  replies.push(order(), created, status(), { ...detail(), mode: ["free", "set", "one"][direction] })
  await startPlan(code)
  expect(requests[1].body?.angles).toEqual(direction ? [] : ["S","M","L","XL"].map(size => ({ id: "BK", size, angle: 0 })))
  if (!direction) {
    select([marker().items[0].id])
    run("turn")
    expect(marker().items[0].angle).toBe(0)
    await nest(code, null)
    expect(requests).toHaveLength(4)
  }
})

test("trục y của máy hướng lên trên màn hình 3D", () => {
  const a = lookAt({ yaw: 0, pitch: Math.PI / 3, zoom: 1 }, 3000, 1500, 10, 2)
  expect(a[5]).toBeGreaterThan(0)
})

test.each(["width", "quantity", "direction", "limits", "angle"])("tách khỏi kế hoạch khi đổi %s", async field => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  if (field === "width") changeFabric(code, { width: 1440 })
  if (field === "quantity") setOrdered(code, { M: 1, S: 1 })
  if (field === "direction") changeFabric(code, { direction: 1 })
  if (field === "limits") setLimits(code, { max_sets: 7 })
  if (field === "angle") setAngle(code, "FRP", 180)
  const variant = field === "width" || field === "quantity"
  if (variant) replies.push({ ...order(), order_id: "variant" })
  replies.push(ok, nested, result, ok)
  lock()
  await vi.advanceTimersByTimeAsync(300)
  await renest(1)
  await vi.advanceTimersByTimeAsync(300)
  await saveEdit()
  const calls = requests.filter(r => ["/check", "/renest"].includes(r.path))
  expect(calls).toHaveLength(3)
  for (const { body } of calls) {
    expect(body).toMatchObject({ order_id: variant ? "variant" : "base", mode: field === "direction" ? "set" : "free" })
    expect(body).not.toHaveProperty("plan_id")
  }
  expect(calls[1].body?.seconds).toBe(5)
  expect(requests.some(r => r.path.includes("/markers/"))).toBe(false)
})

test("ghim giữ thứ tự và dùng đúng đường dẫn", async () => {
  const pinned = { ...row, pinned: true }
  replies.push([row, pinned, row, pinned], pinned)
  expect(pinnedFirst(await listPlans())).toEqual([pinned, pinned, row, row])
  await pinPlan(plan, true)
  expect(requests).toEqual([{ path: "/plans?sort=new" }, { path: "/plans/" + plan, body: { pinned: true } }])
})

test.each(["queued", "running", "failed", "stopped", "done"] as const)("chạy tiếp %s cần phương án", state => {
  expect(canContinue({ ...row, state }, false)).toBe(false)
  expect(canContinue({ ...row, state }, true)).toBe(!["queued", "running"].includes(state))
})

test("chạy tiếp không gửi hai lần", async () => {
  replies.push(created)
  await Promise.all([historyAction(row, "continue"), historyAction(row, "continue")])
  expect(requests.map(r => r.path)).toEqual(["/plans/" + plan + "/continue"])
})

test.each([0, 1, 2] as const)("chạy lại theo rập đơn gốc và thiết lập đang mở %i", async direction => {
  changeFabric(code, { direction, minutes: 7 })
  setLimits(code, { table_len: null, max_sets: null, max_plies: null })
  setAngle(code, "R1", 180)
  replies.push({ ...order(), pieces: ["S","M"].map(size => ({ size, id: "R1" })) }, { plan_id: "next" })
  expect((await historyAction(row, "rerun"))?.plan_id).toBe("next")
  expect(requests.at(-1)).toEqual({ path: "/plans/" + plan + "/rerun", body: {
    mode: ["free", "set", "one"][direction], max_minutes: 7, limits: { table_len: 8000, max_sets: null, max_plies: 80 },
    angles: direction ? [] : ["S","M"].map(size => ({ size, id: "R1", angle: 180 })),
  } })
})

// Kết xuất tĩnh không chạy effect tải danh sách. Cấp kết quả sau khi tải như trên trình duyệt.
function savedForRender(rows: PlanRow[] = [], result: Partial<savedPlans.CostPlan> = {}) {
  return vi.spyOn(savedPlans, "useCostPlan").mockReturnValue({
    rows, read: savedPlans.planReader(), loading: false, error: "", ...result,
  })
}

test("chi phí trống giải thích thiếu phương án hoặc số lượng và mở đúng đơn", async () => {
  const mock = savedForRender()
  const { default: Economics } = await import("./Economics")
  const { markerHash, orderId } = await import("./place")
  const render = () => renderToStaticMarkup(createElement(Economics, { header: x => x }))
  const html = render()
  expect(html).toContain("Đơn này chưa có kế hoạch đã lưu.")
  expect(html).toContain("Hãy lập kế hoạch cắt trước.")
  expect(html).toContain('href="' + markerHash(orderId(code), { step: "order" }) + '">Mở đơn hàng</a>')
  setOrdered(code, { S: 0 })
  expect(render()).toContain("Đơn này chưa có kế hoạch đã lưu.")
  mock.mockRestore()
})

test("chi phí lấy tổng vải đã lưu, không tạo khổ thử", async () => {
  const { default: Economics } = await import("./Economics")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  const rows = [{ ...row, order_name: code, order_key: "original", created: "2026-12-26T10:00:00Z" }]
  replies.push(status(), order(), detail(), detail("B"), detail("C"))
  const resolved = await savedPlans.resolveCostPlan({ rows, open: plan, width: 1500, ordered: { S: 245 } }, savedPlans.planReader())
  const mock = savedForRender(rows, resolved)
  const html = renderToStaticMarkup(createElement(Economics, { header: x => x }))
  mock.mockRestore()
  expect(html).toContain("255,790 m")
  expect(html).toContain("Ước tính")
  expect(html).not.toMatch(/145 cm|160 cm|minh họa|Số ví dụ/)
})

test("đổi đơn khi bản riêng đã được kiểm tra cần chờ kiểm tra mới", async () => {
  replies.push(order(), nested, result, ok, { ...order(), order_id: "new" }, { ...ok, ok: false })
  await nest(code, null)
  lock()
  await vi.advanceTimersByTimeAsync(300)
  setOrdered(code, { S: 4 })
  await saveEdit()
  expect(marker().dirty).toBe(true)
  await vi.advanceTimersByTimeAsync(300)
  expect(requests.at(-1)?.body?.order_id).toBe("new")
  expect(marker().validation?.result?.ok).toBe(false)
})

test("không giác lại khi còn chi tiết trong khay", async () => {
  const d = detail()
  d.markers[0].placements.push({ ...sheet.placements[0], set_id: 2 })
  replies.push(order(), created, status(), d)
  await startPlan(code)
  lock()
  select([marker().items[1].id])
  run("tray")
  await renest()
  expect(requests.some(r => r.path === "/renest")).toBe(false)
  expect(getState().toast?.text).toContain("khay")
  expect(marker().items[0].locked).toBe(true)
})

test.each(["sai khóa", "thiếu", "lỗi"])("giác lại %s giữ bản trước", async kind => {
  const data = { ...result, marker: { ...result.marker, placements: kind === "thiếu" ? [] : [{ ...placement, size: "S", tx: 0 }] } }
  replies.push(order(), created, status(), detail(), nested, kind === "lỗi" ? fail(400) : data)
  await startPlan(code)
  lock()
  const before = marker()
  await renest()
  expect(marker().items).toBe(before.items)
  expect(work().error).toBeTruthy()
  expect(work().busy).toBe(false)
})

test("mở lại kế hoạch của đơn chưa dùng thì vào chính đơn đó, đơn đã sửa thì giữ nguyên", () => {
  const { code, base, ordered } = samples[0], file = { ...base, order: ordered }
  expect(importOrder(code, file, true)).toBe(code)
  changeFabric(code, { direction: 2 })
  expect(importOrder(code, file, true)).toBe(code + " (2)")
  expect(getState().settings[code].direction).toBe(2)
})

test("kế hoạch mở lại dùng giới hạn gốc, góc do máy kiểm tra", async () => {
  replies.push(order(), status(), detail(), ok)
  await restorePlan(plan, 1, row)
  lock()
  await vi.advanceTimersByTimeAsync(300)
  expect(getState().limits[getState().code]).toEqual(row.limits)
  expect(requests.at(-1)?.body).toEqual({ plan_id: plan, ratio: sheet.ratio, placements: [{ ...sheet.placements[0], locked: true }] })
})

test("không có JSON cho phương án chưa hợp lệ, báo cáo mở riêng", async () => {
  const s = status()
  s.options[0].valid = false
  replies.push(order(), created, s, detail())
  await startPlan(code)
  const html = exportsHtml() + renderToStaticMarkup(createElement(ServerLinks, { plan, option: "A", valid: s.options[0].valid }))
  expect(html).not.toContain("/export")
  expect(html).toContain("/report")
  expect(html).toContain('target="_blank"')
  for (const label of ["PLT", "DXF", "SVG", "CSV", "Duyệt"]) expect(html).toContain(label)
})

test("góc cưỡng bức 180 độ cho cả hai cỡ, tắt khi đổi chế độ vải", async () => {
  const src = order()
  setAngle(code, "FRP", 180)
  replies.push({ ...src, pieces: src.pieces.filter(p => p.size === "S" || p.size === "M") }, created, status(), detail())
  await startPlan(code)
  expect(requests[1].body?.angles).toEqual(["S", "M"].map(size => ({ size, id: "FRP", angle: 180 })))
  const render = () => renderToStaticMarkup(createElement(OrderStep, { whole: false, askPrice: false, header: x => x }))
  expect(render()).toContain("Góc FRP")
  expect(render()).toContain("Góc đã đặt chỉ áp dụng")
  for (const direction of [1, 2] as const) {
    changeFabric(code, { direction })
    expect(render()).not.toContain("Góc FRP")
  }
})

test("đổi thứ tự khi giác lại, bảo toàn mã nội bộ và nhóm", () => {
  const p = sheet.placements[0], start = [p, { ...p, copy: 1, locked: true }]
  const items = fromPlacements(code, start).map(i => ({ ...i, group: 7 }))
  const next = fromPlacements(code, [start[1], { ...p, tx: 101 }], items)
  expect(next).toEqual([{ ...items[0], tx: 101 }, items[1]])
  expect(() => fromPlacements(code, [p, p], items)).toThrow()
})

test("chiều dài, định mức, giới hạn lấy từ chi tiết, thiếu số không thay bằng không", async () => {
  const d = detail()
  d.proposed = { table_len: 6800, max_plies: null, max_sets: 3 }
  replies.push(order(), created, status(), d)
  await startPlan(code)
  const html = renderToStaticMarkup(createElement(Inspector, { problems: findProblems(pieces, marker().items, marker().settings) }))
  for (const text of ["2,717 m", "1,066 m/sp", "0,747 m/sp", "41,571 m", "1,00 phút", "6,800 m", ">–<"]) expect(html).toContain(text)
  expect(html).not.toMatch(/8,000 m|mục tiêu|Khoảng cách|Biên mỗi bên/)
})

const orderHtml = () => renderToStaticMarkup(createElement(OrderStep, { whole: true, askPrice: false, header: x => x }))
const problems = () => findProblems(pieces, marker().items, marker().settings)
const inspector = () => renderToStaticMarkup(createElement(Inspector, { problems: problems() }))
const two = (key: Key = "A") => ({ ...detail(key), markers: [sheet, { ...sheet, marker_id: 2 }] })
const queued = { ...status("queued", null), options: [] }
const field = (html: string, label: string) => {
  const row = html.split("</label>").find(part => part.includes(label + "</span>"))
  const value = row?.match(/<input [^>]*value="([^"]*)"/)?.[1]
  if (!value) throw Error("Thiếu giá trị " + label)
  return Number(value)
}

test("góc từng mảnh ẩn ban đầu, mở sẵn khi đã đặt góc kể cả 0 độ", () => {
  const closed = orderHtml()
  expect(closed).toMatch(/aria-expanded="false"[^>]*>Đặt góc từng mảnh/)
  expect(closed).toMatch(/<label [^>]*hidden=""[^>]*>Góc FRP<select/)
  setAngle(code, "FRP", 0)
  const expanded = orderHtml()
  expect(expanded).toMatch(/aria-expanded="true"[^>]*>Đặt góc từng mảnh/)
  expect(expanded).toMatch(/<label (?![^>]*hidden)[^>]*>Góc FRP<select/)
})

test.each([{ spreads: [] }, { spreads: [10] }])("R3.1 mỗi lần giác giữ số lớp riêng $spreads", async ({ spreads }) => {
  vi.stubGlobal("location", { hash: "" })
  await importFile(jsonFile("R1", 1500), code, true)
  const sample = { ...sheet, length_m: 0.06, ratio: [{ size: "S", sets: 1 }], efficiency: 5.3333,
    placements: [{ ...placement, size: "S", piece_id: "R1", angle: 180, tx: 60, ty: 80 }] }
  replies.push({ ...order(), pieces: small.pieces, order: [{ size: "S", quantity: 100 }] }, created, status(),
    { ...detail(), markers: [sample] }, nested, { ...result, marker: { ...sample, spreads } })
  await startPlan(getState().code)
  await nest()
  const runs = runLog.read(), [chosen, other] = runs
  expect(runs).toHaveLength(2)
  expect(usage(other).total).toBe(6)
  expect(usage(chosen).total).toBe(spreads.length ? 0.6 : undefined)
  const mock = savedForRender()
  const html = renderToStaticMarkup(createElement(Compare))
  mock.mockRestore()
  expect(html).toContain("Tổng vải trải</th><td>–</td><td>–</td><td>–</td>")
  expect(normsCsv(other)).toContain('"Vải cần (m)";"6,0"')
  expect(normsCsv(chosen)).toContain('"Vải cần (m)";"' + (spreads.length ? "0,6" : "–") + '"')
})

test.each([0, 1, 2] as const)("R3.2 đổi thiết lập rồi chọn B, màn hình khớp yêu cầu chiều %i", async direction => {
  vi.stubGlobal("location", { hash: "#giac/" + plan + "-1" })
  changeFabric(code, { width: 1450, direction: direction === 0 ? 2 : 0 })
  const old = { width: 1450, mode: direction === 0 ? "one" : "free" }
  replies.push(order(), { ...order(), width: 1450 }, created, status(), { ...detail(), ...old }, { ...two("B"), ...old })
  await startPlan(code)
  changeFabric(code, { width: 1610, direction })
  setOrdered(code, { S: 81 })
  setLimits(code, { max_plies: 45, table_len: 6200, max_sets: 6 })
  setMinutes(code, 9)
  await choosePlan("B")
  changeSettings({ maxSeconds: 37 })
  openMarker(plan + "-2")
  setState({ tab: "run" })
  const html = inspector(), form = orderHtml()
  expect(html).toContain("Theo cài đặt cũ: khổ 145 cm")
  expect(html).toContain("161 cm")
  const modes = ["Hai chiều", "Một chiều theo bó", "Một chiều cả sơ đồ"]
  const selected = modes.findIndex(name => html.includes(">" + name + "</span>"))
  expect(selected).toBe(direction)
  const width = field(form, "Khổ vải") * 10, quantity = field(form, "Cỡ S")
  const max_plies = field(form, "Số lớp mỗi bàn"), table_len = field(form, "Dài bàn tối đa") * 1000
  const max_sets = field(form, "Bộ tối đa / sơ đồ"), max_minutes = field(form, "Thời gian lập kế hoạch")
  const seconds = field(html, "Thời gian tối đa")
  expect([width, quantity, max_plies, table_len, max_sets, max_minutes, seconds]).toEqual([1610, 81, 45, 6200, 6, 9, 37])
  expect(field(form, "Thời gian giác riêng")).toBe(seconds)
  replies.push({ ...order(), width: 1610, order_id: "v" }, nested, result, { plan_id: "next" }, queued)
  await nest()
  expect(inspector()).not.toContain("Theo cài đặt cũ")
  undo()
  expect(inspector()).toContain("Theo cài đặt cũ: khổ 145 cm")
  setAngle(code, "BK", 180)
  if (!direction) expect(orderHtml()).toContain('value="180" selected=""')
  await startPlan(code)
  const mode = ["free", "set", "one"][selected]
  expect(requests[6].body).toEqual({ width, order: [{ size: "S", quantity }] })
  expect(requests[7].body).toEqual({ order_id: "v", mode, seconds, table_len, max_sets, ratio: sheet.ratio })
  expect(requests[9].body).toEqual({ order_id: "v", order_name: code + ", đã đổi", mode, max_minutes,
    limits: { max_plies, max_sets, table_len },
    angles: direction ? [] : order().pieces.filter(p => p.id === "BK").map(p => ({ size: p.size, id: "BK", angle: 180 })) })
})

test("R3.2 số giây theo đơn khi chuyển sơ đồ", async () => {
  replies.push(order(), created, status(), two(), nested, result)
  await startPlan(code)
  changeSettings({ maxSeconds: 23 })
  openMarker(plan + "-2")
  await nest()
  expect(requests[4].body?.seconds).toBe(23)
  undo()
  openMarker(plan + "-1")
  changeSettings({ maxSeconds: 49 })
  openMarker(plan + "-2")
  expect(marker().settings.maxSeconds).toBe(49)
})

test("R3.2 thời gian đã gửi không đổi khi sửa trong lúc chờ", async () => {
  const late = Promise.withResolvers<typeof created>()
  replies.push(order(), late.promise, status(), detail(), detail("B"))
  setMinutes(code, 4)
  const pending = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  setMinutes(code, 8)
  late.resolve(created)
  await pending
  await choosePlan("B")
  expect(requests[1].body?.max_minutes).toBe(4)
  expect(marker().settings.minutes).toBe(8)
  expect(selectedRun(marker())!.settings.minutes).toBe(4)
  expect(inspector()).toContain("Theo cài đặt cũ")
})

test("R3.2 mở lại rồi đổi thời gian, B giữ thời gian của kế hoạch", async () => {
  replies.push(order(), status(), detail(), detail("B"))
  await restorePlan(plan, 1, row)
  setMinutes(getState().code, 7)
  await choosePlan("B")
  expect(marker().settings.minutes).toBe(7)
  expect(selectedRun(marker())!.settings.minutes).toBe(row.max_minutes)
})

test.each([false, true])("R3.2 chặn cỡ đã bỏ, có khóa %s", async locked => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  if (locked) lock()
  setOrdered(code, { S: 0, M: 1 })
  const before = marker()
  if (locked) await renest()
  else await nest()
  expect(getState().toast?.text).toBe("Đơn không còn cỡ S, hãy lập kế hoạch mới")
  expect(marker()).toBe(before)
  expect(requests).toHaveLength(4)
})

// Mẫu POST /orders trong final-ui-api, chỉ thay khổ và số lượng theo từng ca.
const small = { order: { S: 100 }, pieces: [{ size: "S", id: "R1", quantity: 1, vertices: [[0, 0], [60, 0], [60, 80], [0, 80]] }] }
const jsonFile = (name: string, width?: number) => new File([JSON.stringify({ ...small, W: width })], name + ".json")

test("hai ô nhận nhiều file, thả cả lượt và mở đơn đầu tiên còn thiếu", async () => {
  vi.stubGlobal("location", { hash: "" })
  const before = getState().ordered[code]
  for (const html of [orderHtml(), renderToStaticMarkup(createElement(OrderPicker))]) {
    expect(html).toMatch(/<input (?=[^>]*type="file")[^>]*multiple=""/)
  }
  const a = new File([JSON.stringify({ ...small, W: 1500, order: { S: 10 } })], "a.json")
  const b = new File([JSON.stringify({ pieces: [...small.pieces, { ...small.pieces[0], size: "M" }] })], "b.json")
  const files = { 0: a, 1: b, 2: new File(["!"], "c.json"), 3: new File(["S,M\n3,5"], "b.csv"), length: 4 }
  const pending = importFile(files, code, true)
  files.length = 0
  await pending
  const state = getState()
  expect(orders.slice(samples.length).map(o => o.code)).toEqual(["a", "b"])
  expect(state.code).toBe("b")
  expect(location.hash).toBe("#giac/order-b/ca-ma/don")
  expect(state.settings.a.width).toBe(1500)
  expect(state.settings.b.width).toBe(0)
  expect(state.ordered.a).toEqual({ S: 10 })
  expect(state.ordered.b).toEqual({ S: 3, M: 5 })
  expect(state.ordered[code]).toBe(before)
  expect(state.imports).toEqual([
    { name: "a.json", code: "a" }, { name: "b.json", code: "b" },
    { name: "c.json", error: expect.stringContaining("JSON") }, { name: "b.csv", code: "b" },
  ])
  const html = orderHtml()
  expect(html.indexOf("Đơn vừa nhập")).toBeLessThan(html.indexOf('id="order-title"'))
  expect(html).toContain('aria-label="Đóng danh sách đơn vừa nhập"')
  expect(html).toMatch(/<button [^>]*aria-current="true"[^>]*>[^]*?b\.json[^]*?8 sản phẩm[^]*?2 cỡ[^]*?Thiếu khổ vải/)
  expect(html).toMatch(/c\.json[^]*?Không đọc được[^]*?JSON/)
  expect(html).toContain("Chưa có khổ vải")
  changeFabric("b", { width: 1430 })
  expect(orderHtml()).not.toContain("Thiếu khổ vải")
  expect(orderHtml().match(/Đủ dữ liệu</g)).toHaveLength(3)
  openImported("a", true)
  expect(getState().code).toBe("a")
  expect(location.hash).toBe("#giac/order-a/ca-ma/don")
  expect(orderHtml()).toMatch(/<button [^>]*aria-current="true"[^>]*><strong [^>]*>a\.json/)
})

test("file a không có order cho nhập tay, không báo đơn đổi, chưa nhập thì chặn cả hai lệnh", async () => {
  vi.stubGlobal("location", { hash: "" })
  await importFile(new File([JSON.stringify({ W: 1500, pieces: small.pieces })], "a.json"), code, false)
  expect(getState().code).toBe("a")
  expect(location.hash).toBe("#giac/order-a/don")
  expect(getState().ordered.a).toEqual({ S: 0 })
  expect(orderHtml()).toContain("Chưa có số lượng đặt")
  await startPlan("a")
  await nest("a", null)
  expect(requests).toHaveLength(0)
  setOrdered("a", { S: 20 })
  expect(orderHtml()).not.toContain("Đơn đã đổi")
  expect(orderHtml()).toContain("Đủ dữ liệu để giác")
  await importFile(new File([JSON.stringify({ W: 1500, pieces: small.pieces })], "a.json"), "a", false)
  expect(getState().ordered[getState().code]).toEqual({ S: 0 })
  expect(getState().ordered.a).toEqual({ S: 20 })
})

test("ghép bảng XLSX với cỡ riêng của đúng đơn sau khi đọc trang tính", async () => {
  vi.stubGlobal("location", { hash: "" })
  const sheet = new File([], "áo.hè.XLSX")
  const json = new File([JSON.stringify({ W: 1400, pieces: [{ ...small.pieces[0], size: "FREE" }] })], "áo.hè.json")
  const read = vi.spyOn(orderTable, "readTable").mockResolvedValueOnce([["FREE"], ["11"]])
  try {
    await importFile([sheet, jsonFile("a", 1400), json], code, false)
    expect(read).toHaveBeenCalledWith(sheet)
    expect(getState().ordered["áo.hè"]).toEqual({ FREE: 11 })
    expect(getState().ordered.a).toEqual({ S: 100 })
    expect(getState().imports[0]).toEqual({ name: sheet.name, code: "áo.hè" })
  } finally { read.mockRestore() }
})

test("hai JSON trùng tên và nội dung vẫn có hai đơn riêng", async () => {
  vi.stubGlobal("location", { hash: "" })
  await importFile([jsonFile("a", 1400), jsonFile("a", 1400)], code, false)
  expect(getState().imports).toEqual([{ name: "a.json", code: "a" }, { name: "a.json", code: "a (2)" }])
  setOrdered("a", { S: 77 })
  expect(getState().ordered["a (2)"]).toEqual({ S: 100 })
})

test("bảy ô cỡ của file, cột CSV ghi đè đúng cả bảy cỡ", async () => {
  vi.stubGlobal("location", { hash: "" })
  const sizes = ["XS", "S", "M", "L", "XL", "2XL", "4XL"]
  const pieces = sizes.map(size => ({ ...small.pieces[0], size }))
  const order = Object.fromEntries(sizes.map(size => [size, 10]))
  await importFile(new File([JSON.stringify({ W: 1500, pieces, order })], "đủ.json"), code, false)
  const html = orderHtml()
  for (const size of sizes) expect(field(html, "Cỡ " + size)).toBe(10)
  await importFile(new File(["XS,S,M,L,XL,2XL,4XL\n1,2,3,4,5,6,7"], "đủ.csv"), "đủ", false)
  expect(getState().ordered["đủ"]).toEqual({ XS: 1, S: 2, M: 3, L: 4, XL: 5, "2XL": 6, "4XL": 7 })
  expect(field(orderHtml(), "Cỡ 4XL")).toBe(7)
})

test("CSV trước JSON thắng số lượng gốc, bảng lẻ báo lỗi riêng, mở JSON đầu khi đã đủ", async () => {
  vi.stubGlobal("location", { hash: "" })
  const before = getState().ordered[code]
  await importFile([new File(["S\n8"], "b.csv"), jsonFile("a", 1400), new File(["S\n3"], "lẻ.csv"), jsonFile("b", 1500)], code, false)
  expect(getState().ordered[code]).toBe(before)
  expect(getState().ordered.a).toEqual({ S: 100 })
  expect(getState().ordered.b).toEqual({ S: 8 })
  expect(getState().imports[2]).toEqual({ name: "lẻ.csv", error: expect.stringContaining("JSON") })
  expect(getState().code).toBe("a")
  expect(location.hash).toBe("#giac/order-a/don")
})

test("bảng cho đơn đang chạy có dòng lỗi và không đổi đơn", async () => {
  vi.stubGlobal("location", { hash: "" })
  await importFile(jsonFile("a", 1500), code, true)
  replies.push(order(), created, queued)
  await startPlan("a")
  const ticket = getState().work.a.ticket
  await importFile([jsonFile("a", 1500), new File(["S\n3"], "a.csv"), jsonFile("b", 1430)], "a", false)
  expect(getState().imports[1]).toEqual({ name: "a.csv", error: expect.stringContaining("Đơn đang chạy") })
  expect(getState().work.a).toMatchObject({ ticket, busy: true })
  expect(getState().ordered.a).toEqual({ S: 100 })
  expect(getState().settings.b.width).toBe(1430)
})

test("trạng thái theo đơn đang sửa và thay danh sách khi nhập lượt mới", async () => {
  vi.stubGlobal("location", { hash: "" })
  const file = new File([JSON.stringify({ pieces: small.pieces })], "thiếu.json")
  await importFile([file, jsonFile("b", 1500)], code, false)
  expect(orderHtml()).toContain("Thiếu khổ vải và số lượng")
  changeFabric("thiếu", { width: 1430 })
  expect(orderHtml()).toContain("Thiếu số lượng")
  setOrdered("thiếu", { S: 10 })
  openOrder("b")
  expect(orderHtml()).not.toContain("Thiếu số lượng")
  expect(orderHtml()).toContain("thiếu.json")
  await importFile([new File(["!"], "lỗi.json"), new File(["!"], "lỗi.xlsx")], "b", false)
  expect(orderHtml()).not.toContain("thiếu.json")
  expect(orderHtml().match(/Không đọc được/g)).toHaveLength(2)
  expect(getState().code).toBe("b")
})

test("lượt chậm không nhập cả phần đã đọc khi có lần chọn mới", async () => {
  vi.stubGlobal("location", { hash: "" })
  const slow = Promise.withResolvers<string>(), file = new File([], "cũ.csv")
  vi.spyOn(file, "text").mockReturnValue(slow.promise)
  const pending = importFile([jsonFile("cũ", 1500), file], code, true)
  expect(file.text).toHaveBeenCalledOnce()
  await importFile(jsonFile("mới", 1450), code, false)
  const latest = getState(), hash = location.hash
  slow.resolve("S\n3")
  await pending
  expect(getState()).toBe(latest)
  expect(location.hash).toBe(hash)
  expect(orders.slice(samples.length).map(o => o.code)).toEqual(["mới"])
})

test("lịch sử đứng cạnh trò chuyện từ 1024 px, các trang khác từ 1600 px", () => {
  const render = (onChat?: () => void) => renderToStaticMarkup(createElement(OrderHistory, { onChat, onClose: vi.fn() }))
  expect(render(vi.fn())).toContain("min-[1024px]:sticky")
  expect(render()).toContain("min-[1600px]:sticky")
  expect(render()).not.toContain("min-[1024px]:sticky")
})

test("hỏi về kế hoạch từ lịch sử chỉ trong trò chuyện, không hỏi khi chưa xong", () => {
  vi.stubGlobal("location", { hash: "#npc-bot" })
  const onChat = vi.fn(), onClose = vi.fn(), rows = [row]
  const props = { row, rows, onClose, onChat }
  expect(AskButton({ ...props, onChat: undefined })).toBeNull()
  for (const state of ["queued", "running"] as const) {
    expect(AskButton({ ...props, row: { ...row, state } })?.props.disabled).toBe(true)
  }
  const button = AskButton(props)!
  expect(button.props.children).toBe("Hỏi về đơn này")
  button.props.onClick()
  expect(onChat).toHaveBeenCalledWith({ plan: row, list: rows })
  expect(onClose).toHaveBeenCalledOnce()
  expect(location.hash).toBe("#npc-bot")
})

test("mở lại đơn trong trò chuyện giữ địa chỉ, ngoài trò chuyện về bước đơn hàng", async () => {
  const { orderNow } = await import("./store")
  vi.stubGlobal("location", { hash: "#npc-bot" })
  const onChat = vi.fn(), onClose = vi.fn(), saved = orderNow("9968")
  openHistory(saved, { onChat, onClose })
  expect(getState().code).toBe("9968")
  expect(onChat).toHaveBeenCalledWith({ code: "9968" })
  expect(onClose).toHaveBeenCalledOnce()
  expect(location.hash).toBe("#npc-bot")
  openHistory(saved, { onClose })
  expect(location.hash).toBe("#giac/order-9968/don")
})

test.each(["json", "csv", "lỗi"])("R3.3 bỏ lượt đọc chậm %s sau lần chọn cuối", async kind => {
  vi.stubGlobal("location", { hash: "" })
  const slow = Promise.withResolvers<string>(), file = new File([], kind === "csv" ? "cũ.csv" : "cũ.json")
  vi.spyOn(file, "text").mockReturnValue(slow.promise)
  const pending = importFile(file, code, true)
  await importFile(jsonFile("mới", 1370), code, true)
  const latest = getState(), hash = location.hash
  slow.resolve(kind === "csv" ? "S,M\n3,5" : kind === "json" ? await jsonFile("cũ", 1610).text() : "!")
  await pending
  expect(getState() === latest).toBe(true)
  expect(location.hash).toBe(hash)
  expect(getState().settings[latest.code].width).toBe(1370)
})

test("R3.4 thiếu khổ, chặn cả hai lệnh đến khi nhập", async () => {
  vi.stubGlobal("location", { hash: "" })
  await importFile(jsonFile("không khổ"), code, true)
  const name = getState().code, html = orderHtml()
  expect(html).toContain("File không có khổ vải, hãy nhập")
  expect(html.includes("Rập rộng hơn khổ vải")).toBe(false)
  expect(html).toMatch(/Khổ vải<\/span>[^]*?<input [^>]*aria-invalid="true"[^>]*value=""/)
  for (const label of ["Lập kế hoạch cắt", "Giác một sơ đồ"]) {
    expect(html).toMatch(new RegExp('<button [^>]*disabled=""[^>]*>(?:<svg[^]*?</svg>)?' + label))
  }
  await startPlan(name)
  await nest(name, null)
  expect(requests).toHaveLength(0)
  changeFabric(name, { width: 1430 })
  expect(orderHtml()).not.toContain("File không có khổ")
  replies.push({ ...order(), width: 1430 }, created, queued)
  await startPlan(name)
  expect(requests[0].body?.W).toBe(1430)
  expect(requests[1].path).toBe("/plans")
  changeFabric(name, { width: 1480 })
  replies.push({ ...order(), width: 1480 })
  await readyOrder(name)
  expect(requests.at(-1)).toMatchObject({ path: "/orders/base/variant", body: { width: 1480 } })
})

test.each(["đang tải", "xếp hàng"])("R3.6 đổi sang sơ đồ 2 khi %s", async phase => {
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), [row], ...phase === "xếp hàng" ? [queued, status(), two()] : [status(), late.promise])
  const first = restorePlan(plan, 1)
  await vi.advanceTimersByTimeAsync(0)
  const second = restorePlan(plan, 2)
  late.resolve(two())
  await Promise.all([first, second])
  await vi.advanceTimersByTimeAsync(1000)
  expect(marker().id).toBe(plan + "-2")
  expect(requests.filter(r => r.path.endsWith("/order"))).toHaveLength(1)
})

test("R3.7 chặn thay kế hoạch khi B đang tải, thất bại vẫn sửa và giác được", async () => {
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), detail(), late.promise, { plan_id: "next" }, { ...queued, state: "failed" }, nested, result)
  await startPlan(code)
  const pending = choosePlan("B")
  await startPlan(code)
  expect(requests).toHaveLength(5)
  late.resolve(detail("B"))
  await pending
  await startPlan(code)
  expect(work().detail?.key).toBe("B")
  expect(work().loading).toBeUndefined()
  expect(getState().choices[plan]).toBe("B")
  expect(isBusy(getState())).toBe(false)
  select([marker().items[0].id])
  nudge(1, 0)
  expect(marker().dirty).toBe(true)
  undo()
  await nest()
  expect(runLog.read().filter(r => r.kind !== "draft")).toHaveLength(3)
})

test.each(["thử lại", "bỏ", "sửa đơn"])("R3.8 mất kết nối, %s", async action => {
  const failures = () => [Error(), fail(500), Error(), fail(503)]
  replies.push(order(), created, ...failures(), queued, ...failures(), Error())
  await startPlan(code)
  await vi.advanceTimersByTimeAsync(8000)
  expect(work().busy).toBe(true)
  await vi.advanceTimersByTimeAsync(5000)
  expect(work().busy).toBe(false)
  expect(requests).toHaveLength(12)
  for (const html of [renderToStaticMarkup(createElement(Progress)), orderHtml()]) {
    for (const text of ["Mất kết nối với máy tính toán", "Thử lại", "Bỏ theo dõi"]) expect(html).toContain(text)
  }
  if (action === "thử lại") {
    replies.push(status(), detail())
    await resumePlan()
    expect(marker().id).toBe(plan + "-1")
    expect(requests.slice(12).map(r => r.path)).toEqual(["/plans/" + plan, "/plans/" + plan + "/options/A"])
  } else {
    if (action === "bỏ") dismissPlan()
    setOrdered(code, { S: 11 })
    expect(getState().ordered[code]).toEqual({ S: 11 })
    await resumePlan()
    expect(work().error).toBeUndefined()
    expect(requests).toHaveLength(12)
  }
})

test.each(["đơn", "lượt trước", "lượt hiện tại"])("Bỏ theo dõi trả địa chỉ về %s và hủy yêu cầu mở", async keep => {
  address("#giac/order-228/ca-ma")
  const prior = "abcdef1234567890"
  replies.push(order())
  if (keep === "lượt trước") {
    replies.push({ plan_id: prior }, status(), detail())
    await startPlan(code)
  }
  replies.push(created)
  if (keep === "lượt hiện tại") replies.push(status("running"), detail())
  replies.push(...Array.from({ length: 5 }, () => fail(503)))
  await startPlan(code)
  await vi.advanceTimersByTimeAsync(5000)
  await restorePlan(plan, 1)
  expect(await pageAt(location.hash)).toContain("Bỏ theo dõi")
  dismissPlan()
  const target = keep === "đơn" ? "order-228" : (keep === "lượt trước" ? prior : plan) + "-1"
  expect(location.hash).toBe("#giac/" + target + "/ca-ma")
  expect(work().wanted).toBeUndefined()
  expect(await pageAt(location.hash)).not.toContain("Đang mở kế hoạch…")
})

test("Bỏ theo dõi khi khôi phục mất kết nối trước phương án đầu", async () => {
  address("#giac/" + plan + "-1/ca-ma")
  replies.push(order(), [row], ...Array.from({ length: 5 }, () => fail(503)))
  await restorePlan(plan, 1)
  await vi.advanceTimersByTimeAsync(5000)
  expect(await pageAt(location.hash)).toContain("Bỏ theo dõi")
  dismissPlan()
  expect(location.hash).toBe("#giac/order-" + getState().code + "/ca-ma")
  expect(await pageAt(location.hash)).not.toContain("Đang mở kế hoạch…")
})

test("R3.8 quá tải khi đọc kế hoạch thay thế, bỏ theo dõi vẫn giữ bản cũ", async () => {
  replies.push(order(), created, status(), detail(), { plan_id: "next" }, ...Array.from({ length: 5 }, () => fail(429)))
  await startPlan(code)
  const old = marker()
  await startPlan(code)
  await vi.advanceTimersByTimeAsync(5000)
  expect(work().error).toBe("Mất kết nối với máy tính toán")
  dismissPlan()
  expect(work().planId).toBe(plan)
  expect(marker()).toBe(old)
  expect(isBusy(getState())).toBe(false)
})

test("R3.8 mất kết nối sau kết quả đầu, giữ nút thử lại đến khi bỏ theo dõi", async () => {
  replies.push(order(), created, status("running"), detail(), ...Array.from({ length: 5 }, () => Error()))
  await startPlan(code)
  await vi.advanceTimersByTimeAsync(5000)
  const old = marker()
  await choosePlan("B")
  expect(requests).toHaveLength(9)
  expect(renderToStaticMarkup(createElement(Progress))).toContain("Thử lại")
  dismissPlan()
  expect(work().error).toBeUndefined()
  expect(marker()).toBe(old)
  expect(work().detail?.key).toBe("A")
})

test.each([false, true])("R3.9 giữ tỉ lệ, gợi ý và giây sau 429, tự động %s", async automatic => {
  setSingle(code, { sets: { S: 7 }, automatic })
  changeFabric(code, { maxSeconds: 51 })
  openOrder("V3207-BLUE")
  expect(orderHtml()).not.toContain("Số bộ cỡ S")
  openOrder(code)
  replies.push(order(), fail(429))
  await nest(code, automatic ? null : { S: 7 })
  expect(requests[1].body).toMatchObject({ seconds: 51, ratio: automatic ? null : [{ size: "S", sets: 7 }] })
  expect(work().error).toBe("Lỗi 429")
  const html = orderHtml()
  expect(html).toContain('value="51"')
  expect(html.includes('checked=""/>Máy gợi ý')).toBe(automatic)
  setSingle(code, { automatic: false })
  expect(orderHtml()).toMatch(/Số bộ cỡ S<\/span>[^]*?<input [^>]*value="7"/)
})

test("R3.10 tên đơn 121 ký tự giữ đủ 120 ký tự Unicode khi gửi", async () => {
  const name = "A".repeat(119) + "🧵B"
  const key = importOrder(name, samples[0].base, true)
  replies.push(order(), created, queued)
  await startPlan(key)
  expect(requests[1].body?.order_name).toBe(name.slice(0, -1))
  expect(orderHtml()).toContain(name)
})

test("R3.11a lỗi chọn B trả đánh dấu về A", async () => {
  replies.push(order(), created, status(), detail(), fail(400))
  await startPlan(code)
  await choosePlan("B")
  expect(work().detail?.key).toBe("A")
  expect(getState().choices[plan]).toBe("A")
  expect(work().error).toBe("Lỗi 400")
})

test("R3.11b lỗi mở lại đến sau khi thay đơn cùng mã", async () => {
  const late = Promise.withResolvers<Response>()
  replies.push(late.promise)
  const pending = restorePlan(plan, 1)
  importOrder("đơn mới", { ...samples[0].base, W: 1420 })
  late.resolve(fail(404))
  await pending
  expect(work().error).toBeUndefined()
  expect(getState().settings["đơn mới"].width).toBe(1420)
  expect(getState().settings[code].width).toBe(1500)
})

test("R3.11c chỉ đặt cỡ ước tính, tải một bộ thật rồi đổi đơn", async () => {
  const src = order().pieces, extra = { ...src[0], size: "XS" }
  const target = importOrder("mẫu", { W: 1500, order: { XS: 3 }, pieces: [...src, extra], estimated: ["XS"] })
  replies.push(order(), { ...order(), pieces: [extra] })
  await readyOrder(target)
  expect(requests[0].body?.order).toEqual({ [src[0].size]: 1 })
  expect(requests[0].body?.pieces).toEqual(src)
  expect(requests[1]).toEqual({ path: "/orders/base/variant", body: { width: 1500, order: [{ size: "XS", quantity: 3 }] } })
  expect(getState().ordered[target].XS).toBe(3)
})

test.each(["2D", "3D"])("R3.11d %s giữ chiều dài máy trả tới khi sửa", async mode => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  setState({ solidTab: "layers" })
  const render = () => renderToStaticMarkup(mode === "3D" ? createElement(SolidInspector) : createElement(Fabric, {
    problems: problems(), surfaces: { svg: { current: null }, tray: { current: null } }, zoom: 1, onZoom: () => {}, onMeasure: () => {},
  }))
  const label = mode === "3D" ? "163,0 m" : "Cuối sơ đồ 2,717 m"
  expect(render().includes(label)).toBe(true)
  select([marker().items[0].id])
  nudge(1, 0)
  expect(render()).not.toContain(label)
})

test("R6 chỉ báo khi làm mới cùng phương án, bỏ qua lần đầu và best khác", async () => {
  const receive = vi.fn(), unwatch = watchResults(receive)
  try {
    const next = status("running")
    next.options[0].efficiency = 95
    const refreshed = detail("A", 400)
    refreshed.markers[0].efficiency = 83.86
    replies.push(order(), created, status("running"), detail(), next, refreshed, status("done", "B"), detail("B", 300))
    await startPlan(code)
    expect(receive).not.toHaveBeenCalled()
    expect(appliedEfficiency.get(marker().items)?.value).toBe(sheet.efficiency)
    await vi.advanceTimersByTimeAsync(1000)
    expect(receive).toHaveBeenCalledWith({ id: marker().id, option: "A", items: marker().items, server: refreshed.markers[0] })
    expect(appliedEfficiency.get(marker().items)?.value).toBe(83.86)
    await vi.advanceTimersByTimeAsync(1000)
    expect(marker().option).toBe("B")
    replies.push(detail("A"))
    await choosePlan("A")
    expect(receive).toHaveBeenCalledOnce()
  } finally { unwatch() }
})

test("R6 giác tự động và giác lại báo hiệu suất máy dù bản chỉnh chưa lưu", async () => {
  replies.push(order(), nested, result, nested, result)
  await nest(code, null)
  setState({ solidTab: "layers" })
  expect(renderToStaticMarkup(createElement(SolidInspector))).toMatch(/disabled=""[^>]*>Trải vải/)
  const receive = vi.fn(), unwatch = watchResults(receive)
  try {
    await nest()
    expect(receive).toHaveBeenCalledOnce()
    expect(receive.mock.calls[0][0].items).toBe(marker().items)
    lock()
    const updated = { ...result.marker, efficiency: 84.33, placements: [{ ...sheet.placements[0], locked: true }] }
    replies.push(nested, { ...result, marker: updated })
    await renest()
    expect(marker().dirty).toBe(true)
    expect(appliedEfficiency.get(marker().items)?.value).toBe(84.33)
    expect(receive).toHaveBeenCalledTimes(2)
    expect(receive.mock.calls[1][0].server).toEqual(updated)
  } finally { unwatch() }
})

const drafts = () => runLog.read().filter(r => r.kind === "draft")

test("R4.1 bản nháp qua đổi phương án, kế hoạch mới, tiếp, chạy lại, thử lại, nhập, đổi đơn, tải lại và 409", async () => {
  const original = detail()
  original.markers[0].placements[0].ty = 0
  replies.push(order(), created, status(), original)
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  const draft = drafts()[0]
  const check = () => expect(drafts().find(r => r.id === draft.id)?.items[0].ty).toBe(10)
  check()
  replies.push(detail("B"))
  await choosePlan("B")
  check()
  replies.push({ plan_id: "second" }, status(), detail())
  await startPlan(code)
  check()
  replies.push(created, order(), status(), original)
  await historyAction(row, "continue")
  await restorePlan(plan, 1, row, true)
  check()
  replies.push(order(), { plan_id: "third" }, order(), status(), detail())
  const next = await historyAction(row, "rerun")
  await restorePlan("third", 1, next)
  check()
  setState({ work: { ...getState().work, [getState().code]: { ...getState().work[getState().code], paused: {} } } })
  replies.push(status(), detail())
  await resumePlan()
  check()
  importOrder("Lot-B", samples[0].base)
  check()
  openOrder("V3207-BLUE")
  check()
  setState(firstState())
  check()
  replies.push(original, status(), fail(409))
  const { openLogged, planOwner } = await import("./store")
  await openLogged(draft)
  expect(planOwner(marker())).toBe(plan)
  await saveEdit()
  expect(work().error).toBe("Lỗi 409")
  check()
  replies.push({ ...original, markers: [{ ...sheet, placements: toPlacements(marker().items) }] })
  await saveEdit()
  expect(runLog.get(draft.id)).toEqual(draft)
  expect(selectedRun(marker())).toMatchObject({ kind: "hand", owner: marker().session })
  expect(marker().run).not.toBe(draft.id)
})

test("R4.1 tự động và từng phương án có bản nháp riêng", async () => {
  replies.push(order(), created, status(), detail(), nested, result, detail("B"), detail())
  await startPlan(code)
  lock()
  await nest()
  lock()
  await choosePlan("B")
  lock()
  await choosePlan("A")
  expect(marker().dirty).toBe(true)
  const layouts = drafts().map(d => d.layout)
  expect(new Set(layouts).size).toBe(3)
})

test("R4.2 Lot-A và Lot-B trùng rập, phân biệt tên, khổ và số lượng", async () => {
  const lot = { ...samples[0].base, order: { S: 100 } }
  const a = importOrder("Lot-A", lot)
  replies.push(order(), created, status(), detail())
  await startPlan(a)
  lock()
  const before = marker()
  changeFabric(a, { direction: 2 })
  const file = { ...lot, order: { S: 80 } }
  const b = importOrder("Lot-B", file)
  expect([a, b]).toEqual(["Lot-A", "Lot-B"])
  expect(importOrder("Lot-B", lot)).toBe("Lot-B (2)")
  expect(importOrder("Lot-B", { ...lot, W: 1490 })).toBe("Lot-B (3)")
  expect(importOrder("Lot-B", structuredClone(file))).toBe(b)
  replies.push(order(), { plan_id: "b" }, queued)
  await startPlan(b)
  expect(requests.at(-2)?.body?.order_name).toBe("Lot-B")
  openOrder(a)
  expect(marker().items).toBe(before.items)
  expect(getState().settings[a].direction).toBe(2)
  expect(drafts()[0].code).toBe(a)
})

test.each([200, 400, 409])("R4.6 lưu khi tạm dừng %i rồi chọn phương án", async http => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  setState({ work: { ...getState().work, [code]: { ...work(), paused: {}, error: "Mất kết nối" } } })
  lock()
  replies.push(http === 200 ? detail() : fail(http))
  await saveEdit()
  expect(marker().dirty).toBe(http !== 200)
  const html = renderToStaticMarkup(createElement(Progress))
  for (const text of ["Thử lại", "Bỏ theo dõi"]) expect(html).toContain(text)
  expect(drafts().length).toBe(http === 200 ? 0 : 1)
  dismissPlan()
  replies.push(detail("B"))
  await choosePlan("B")
  expect(work().detail?.key).toBe("B")
})

test("R4.6 xóa dài bàn trở lại giới hạn đề xuất", async () => {
  setLimits(code, { table_len: null })
  replies.push(order(), created, status(), { ...detail(), proposed: { ...proposed, table_len: 6930 } })
  await startPlan(code)
  expect(marker().settings.maxLength).toBe(6930)
  setLimits(code, { table_len: 5000 })
  expect(marker().settings.maxLength).toBe(5000)
  setLimits(code, { table_len: null })
  expect(marker().settings.maxLength).toBe(6930)
  expect(getState().limits[code].table_len).toBeNull()
})

test("R4.8 Đo chặn chọn, công cụ, hoàn tác, giác và phương án đến khi chọn V", async () => {
  const { startTool } = await import("./tools")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  lock()
  const before = marker()
  startTool("ruler")
  expect(getState().selection.size).toBe(0)
  select([before.items[0].id])
  run("lock")
  undo()
  await nest()
  await choosePlan("B")
  expect(requests).toHaveLength(4)
  expect(marker()).toBe(before)
  expect(getState().selection.size).toBe(0)
  startTool("select")
  undo()
  expect(marker().items[0].locked).toBe(false)
})

test("R4.9 XS, XXL, XXXL từ JSON đến kế hoạch và so sánh", async () => {
  vi.stubGlobal("location", { hash: "" })
  const sizes = ["XS", "XXL", "XXXL"], pieces = sizes.map(size => ({ ...small.pieces[0], size }))
  await importFile(new File([JSON.stringify({ W: 1500, pieces, order: { XS: 2, XXL: 3, XXXL: 4 } })], "size.json"), code, true)
  for (const size of sizes) expect(orderHtml()).toContain("Cỡ " + size)
  const data = { ...sheet, ratio: sizes.map(size => ({ size, sets: 1 })),
    placements: sizes.map((size, i) => ({ ...placement, piece_id: "R1", size, set_id: i + 1, tx: 60 * i, ty: 0 })) }
  replies.push({ ...order(), pieces }, created, status(), { ...detail(), markers: [data] })
  await startPlan("size")
  expect(requests[0].body?.order).toEqual({ XS: 2, XXL: 3, XXXL: 4 })
  const mock = savedForRender()
  const html = renderToStaticMarkup(createElement(Compare))
  mock.mockRestore()
  for (const size of sizes) expect(html).toContain(size + "×1")
})

test.each(["continue", "rerun"] as const)("R4.6 %s trả lời khi đã chuyển trang, chỉ mở từ thông báo", async action => {
  vi.stubGlobal("location", { hash: "#giac" })
  const { runHistory } = await import("./planHistory")
  const late = Promise.withResolvers<typeof created>()
  if (action === "rerun") replies.push(order())
  replies.push(late.promise)
  const close = vi.fn()
  const pending = runHistory(row, action, close)
  await vi.advanceTimersByTimeAsync(0)
  if (action === "continue") openOrder("V3207-BLUE")
  else location.hash = "#npc-bot"
  late.resolve(created)
  await pending
  expect(close).not.toHaveBeenCalled()
  expect(getState().toast?.action).toBe("Mở")
  expect(location.hash).toBe(action === "continue" ? "#giac" : "#npc-bot")
})

test.each(["busy", "loading", "paused", "width", "size"])("R4.5 lý do chặn %s chặn lệnh, các nút giác đã ẩn", async field => {
  const { blockedReason } = await import("./store")
  const { MarkerActions } = await import("./Marker")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  if (field === "width") changeFabric(code, { width: 0 })
  else if (field === "size") setOrdered(code, { M: 2 })
  else setState({ work: { ...getState().work, [code]: { ...work(), [field]: true } } })
  const reason = blockedReason("nest")
  expect(reason).toBeTruthy()
  expect(renderToStaticMarkup(createElement(MarkerActions))).not.toMatch(/Giác (tự động|lại)/)
  await nest()
  expect(getState().toast?.text).toBe(reason)
  expect(requests).toHaveLength(4)
})

test.each(["khác", "lỗi", "đúng"])("R4.4 đối chiếu phiên bản %s trước khi xuất hoặc mở nháp", async kind => {
  const { currentOption } = await import("./runLog")
  const { openLogged, planOwner } = await import("./store")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  lock()
  const draft = drafts()[0]
  const response = () => kind === "lỗi" ? fail(500) : kind === "khác" ? detail("A", 22) : detail()
  replies.push(response(), response(), status())
  expect(!!await currentOption(draft)).toBe(kind === "đúng")
  await openLogged(draft)
  expect(!!planOwner(marker())).toBe(kind === "đúng")
  expect(marker().items[0].locked).toBe(true)
})

test("R4.7 logo, nhóm đã chạy có cả kế hoạch đang chạy, đã xong và nháp", async () => {
  const { Logo } = await import("../../App")
  const { LogList } = await import("./Runs")
  const { entries } = await import("./comparison")
  expect(renderToStaticMarkup(createElement(Logo))).toContain('href="/gioi-thieu/" aria-label="Về trang giới thiệu"')
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  lock()
  const all = entries(runLog.read(), [{ ...row, order_name: "Đơn 1" }, { ...row, plan_id: "running", order_name: "Đơn 2", best: null, state: "running" }])
  const html = renderToStaticMarkup(createElement(LogList, { all, limit: 100, more: vi.fn(), error: "" }))
  for (const label of ["Đơn 1", "Đơn 2", "Đang chạy", "Mở bản nháp", "150 cm", "Hai chiều"]) expect(html).toContain(label)
})

test("R4.1 khôi phục rập ước tính, góc, nhóm, khóa và khay sau khi mất đơn đang mở", async () => {
  const { openLogged } = await import("./store")
  const src = order().pieces
  const extra = { ...src.find(p => p.id === "BK")!, size: "XS" }
  const target = importOrder("Ước tính", { W: 1420, order: { XS: 3 }, pieces: [...src, extra], estimated: ["XS"] })
  setAngle(target, "BK", 0)
  const data = { ...sheet, ratio: [{ size: "XS", sets: 3 }], placements: [1, 2, 3].map(set_id => ({ ...placement, set_id, size: "XS" })) }
  replies.push(order(), { ...order(), pieces: [extra] }, created, status(), { ...detail(), width: 1420, markers: [data] })
  await startPlan(target)
  select(marker().items.slice(0, 2).map(i => i.id))
  run("group")
  run("lock")
  select([marker().items[2].id])
  run("tray")
  const draft = structuredClone(drafts()[0])
  orders.splice(0, orders.length, ...samples)
  pieces.delete(draft.items[0].piece)
  setState(firstState())
  replies.push(fail(404))
  await openLogged(draft)
  expect(marker().items).toEqual(draft.items)
  expect(marker().items[0].group).toBeGreaterThan(0)
  expect(marker().items[0].locked).toBe(true)
  expect(marker().items[2].placed).toBe(false)
  expect(pieces.get(draft.items[0].piece)?.estimated).toBe(true)
  expect(marker().settings).toMatchObject({ width: 1420, forced: { BK: 0 } })
  expect(getState().ordered[target].XS).toBe(3)
  expect(marker().detached).toBe(true)
})

test("R4.1 sửa sau hoàn tác chỉ cập nhật một bản nháp", async () => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  const draft = drafts()[0]
  undo()
  nudge(0, 2)
  expect(drafts().map(r => r.id)).toEqual([draft.id])
  expect(drafts()[0].items[0].ty).toBe(placement.ty + 20)
})

test("R4.3 so sánh sau khi đổi chiều lần thứ ba, không có sơ đồ mở", async () => {
  replies.push(order(), nested, result, nested, result)
  await nest(code, null)
  changeFabric(code, { direction: 2 })
  await nest()
  changeFabric(code, { direction: 1, width: 1630 })
  setState({ id: "", markers: [] })
  const mock = savedForRender()
  const html = renderToStaticMarkup(createElement(Compare))
  mock.mockRestore()
  expect(html).toContain("Lần 1 · Hai chiều · khổ 150 cm")
  expect(html).toContain("Lần 2 · Một chiều cả sơ đồ · khổ 150 cm")
  expect(html).not.toContain("163 cm")
})

test("R4.4 xuất theo bản chọn, không lấy từ bản tự động đang mở", async () => {
  const { Exports } = await import("./Compare")
  const { entries } = await import("./comparison")
  const { forServer } = await import("./exportMarker")
  const { toContest } = await import("../../lib/exportFile")
  replies.push(order(), created, status(), detail(), nested, result)
  await startPlan(code)
  await nest()
  const [whole] = entries([], [{ ...row, best: "B" }])
  const html = renderToStaticMarkup(createElement(Exports, { entry: whole }))
  for (const suffix of ["export", "report"]) expect(html).toContain("/plans/" + plan + "/options/B/" + suffix)
  expect(html).not.toContain("Sơ đồ này (JSON)")
  const [auto] = entries([selectedRun(marker())!], [])
  const single = renderToStaticMarkup(createElement(Exports, { entry: auto }))
  expect(single).toContain("Sơ đồ này (JSON)")
  expect(single).not.toContain("/options/")
  const run = runLog.read().find(r => r.kind === "plan")!
  const file = forServer(run)
  const json = JSON.parse(toContest({ markers: [file.marker] }, file.pieces))
  expect(json.markers[0].spreads).toEqual([60, 40])
  expect(json.placements[0]).toMatchObject({ size: "S", piece_id: "BK", set_id: 1 })
})

test("R4.1 chọn lại bản kế hoạch sau khi giác tự động trả đúng vị trí gốc", async () => {
  const { runHistory } = await import("./planHistory")
  vi.stubGlobal("location", { hash: "#giac/danh-sach" })
  replies.push(order(), created, status(), detail("A", 25), nested, result)
  await startPlan(code)
  await nest()
  expect(marker().items[0].tx).toBe(placement.tx)
  replies.push(status(), detail("A", 25))
  await runHistory(row, "open", vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  expect(marker().items[0].tx).toBe(25)
})

test("R4.1 giác lại phần chưa khóa có kết quả riêng, giữ quyền lưu bản chỉnh của kế hoạch", async () => {
  const locked = { ...sheet.placements[0], locked: true }
  replies.push(order(), created, status(), detail(), nested, { ...result, marker: { ...result.marker, placements: [locked] } })
  await startPlan(code)
  lock()
  await renest()
  const auto = runLog.read().find(r => r.kind === "auto")
  expect(auto?.seconds).toBe(8)
  expect(auto?.layout).not.toBe(marker().layout)
  expect(auto?.planId).toBeUndefined()
  expect(drafts()[0].planId).toBe(plan)
})

test("R4.2 cùng tên và rập thật, đổi rập ước tính phải tách đơn", () => {
  const source = order().pieces
  const file = { W: 1500, order: { XS: 2 }, estimated: ["XS"], pieces: [...source, { ...source[0], size: "XS" }] }
  expect(importOrder("B", file)).toBe("B")
  expect(importOrder("B", { ...file, pieces: [...source, { ...source[1], size: "XS" }] })).toBe("B (2)")
  expect(importOrder("B", { ...file, pieces: [...file.pieces].reverse() })).toBe("B")
})

test("R4.6 sau lưu dùng đề xuất mới kể cả khi xóa giới hạn", async () => {
  setLimits(code, { table_len: null })
  replies.push(order(), created, status(), detail(), { ...detail(), proposed: { ...proposed, table_len: 3840 } })
  await startPlan(code)
  lock()
  await saveEdit()
  expect(marker().settings.maxLength).toBe(3840)
  setLimits(code, { table_len: 4600 })
  setLimits(code, { table_len: null })
  expect(marker().settings.maxLength).toBe(3840)
})

test("trục thời gian chuyển từ giây sang phút ở 120 giây", async () => {
  const { Runs } = await import("./Runs")
  const { updateWork } = await import("./store")
  vi.stubGlobal("innerHeight", 1000)
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  const render = (elapsed_s: number) => {
    updateWork(code, { status: { ...status(), elapsed_s }, curve: [[0, 80], [elapsed_s, 85]] })
    return renderToStaticMarkup(createElement(Runs))
  }
  expect(render(119)).toContain(">119 giây</text>")
  expect(render(120)).toContain(">0 phút</text>")
  expect(render(600)).toContain(">7,5 phút</text>")
  expect(render(1804)).toContain(">22,6 phút</text>")
})

test("nhật ký tách cột kế hoạch đã xong, trạng thái đang chạy và nút mở nháp", async () => {
  const { LogList } = await import("./Runs")
  const { entries } = await import("./comparison")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  lock()
  const createdAt = new Date(2026, 11, 27, 4, 13).toISOString()
  const all = entries(drafts(), [
    { ...row, order_name: "Đơn 1", created: createdAt, efficiency: 86.71, total_m: 691.58, elapsed_s: 91 },
    { ...row, plan_id: "running", order_name: "Đơn 2", created: createdAt, state: "running", best: null },
  ], { [plan]: detail() })
  const html = renderToStaticMarkup(createElement(LogList, { all, limit: 100, more: vi.fn(), error: "" }))
  expect(html).toContain('<table class="data-table run-table"><thead>')
  const rows = html.split("</tr>").slice(1)
  const done = rows.find(r => r.includes("<strong>Đơn 1</strong>"))!
  expect(done).not.toContain("Hoàn tất")
  expect([...done.matchAll(/<td[^>]*>(.*?)<\/td>/g)].map(m => m[1].replace(/<[^>]*>/g, "")).slice(1, 7))
    .toEqual(["Hai chiều", "150 cm", "86,71 %", "691,580 m", "01:31", "04:13 27/12"])
  expect(rows.find(r => r.includes("Đơn 2"))).toContain("Đang chạy")
  expect(rows.find(r => r.includes("Bản nháp"))).toMatch(/<button [^>]*>Mở bản nháp<\/button>/)
})

test("R4.7 nhật ký chỉ hiện 100 bản mới nhất, mở rộng xem bản cũ", async () => {
  const { LogList } = await import("./Runs")
  const { entries } = await import("./comparison")
  const all = entries([], Array.from({ length: 101 }, (_, i) =>
    ({ ...row, plan_id: String(i), order_name: "Kế hoạch số " + i, created: new Date(i * 1000).toISOString() })))
  const render = (limit: number) => renderToStaticMarkup(createElement(LogList, { all, limit, more: vi.fn(), error: "" }))
  expect(render(100)).toContain("Xem thêm")
  expect(render(100)).not.toContain("Kế hoạch số 0")
  expect(render(200)).toContain("Kế hoạch số 0")
  expect(render(200)).not.toContain("Xem thêm")
})

const atY = (ty: number) => {
  const option = detail()
  option.markers[0].placements[0].ty = ty
  return option
}

test("R5.1 mở bản gốc 80 rồi khóa giữ cả bản nháp 120", async () => {
  const { openLogged, redo } = await import("./store")
  replies.push(order(), created, status(), atY(80))
  await startPlan(code)
  const source = selectedRun(marker())!
  select([marker().items[0].id])
  nudge(0, 4)
  const prior = drafts()[0]
  replies.push(atY(80), status())
  await openLogged(source)
  lock()
  expect(runLog.get(prior.id)?.items[0].ty).toBe(120)
  expect(drafts().map(r => r.items[0].ty)).toEqual([80, 120])
  undo()
  expect(marker().items[0].locked).toBe(false)
  redo()
  expect(marker().items[0].locked).toBe(true)
  expect(drafts()).toHaveLength(2)
})

test("R5.3 mở bản cũ đồng bộ khổ, chiều, giới hạn, thời gian với biến thể gửi giác", async () => {
  const { openLogged } = await import("./store")
  vi.stubGlobal("location", { hash: "#giac" })
  changeFabric(code, { width: 1430, direction: 2, maxSeconds: 33, minutes: 7 })
  setLimits(code, { table_len: 6900, max_sets: 7, max_plies: 37 })
  const variant = { ...order(), width: 1430, order_id: "v143" }
  replies.push(order(), variant, nested, result, nested, result, variant, nested, result)
  await nest(code, null)
  const first = selectedRun(marker())!
  changeFabric(code, { width: 1500, direction: 1, maxSeconds: 55, minutes: 11 })
  setLimits(code, { table_len: 5800, max_sets: 3, max_plies: 29 })
  await nest(code, null)
  const sibling = marker()
  await openLogged(first)
  openMarker(sibling.id)
  setState({ tab: "run" })
  expect(marker().settings.width).toBe(1430)
  expect(marker().settings).toEqual(first.settings)
  expect(selectedRun(marker())?.settings.width).toBe(1500)
  const html = inspector()
  expect(html).toContain("Theo cài đặt cũ: khổ 150 cm")
  expect(html).toContain("143 cm")
  expect(html).toContain("Một chiều cả sơ đồ")
  expect(field(html, "Thời gian tối đa")).toBe(33)
  await nest()
  expect(requests.at(-3)?.body?.width).toBe(1430)
  expect(requests.at(-2)?.body).toMatchObject({ order_id: "v143", mode: "one", seconds: 33, table_len: 6900, max_sets: 7 })
})

test.each(["click", "focus", "visibilitychange", "error"] as const)("R5.4 kiểm tra lại lúc %s, lỗi cho thử lại", async trigger => {
  const { watchExports } = await import("./Compare")
  const win = new EventTarget(), doc = Object.assign(new EventTarget(), { visibilityState: "visible" })
  vi.stubGlobal("window", win)
  vi.stubGlobal("document", doc)
  replies.push(order(), created, status(), detail(), status(), detail())
  await startPlan(code)
  const run = selectedRun(marker())!, download = vi.fn(), update = vi.fn()
  const watcher = watchExports(run, update)
  await vi.advanceTimersByTimeAsync(0)
  expect(update).toHaveBeenLastCalledWith("current")
  replies.push(status(), trigger === "error" ? fail(503) : atY(112))
  if (trigger === "focus") win.dispatchEvent(new Event("focus"))
  else if (trigger === "visibilitychange") doc.dispatchEvent(new Event(trigger))
  else await watcher.verify(download)
  await vi.advanceTimersByTimeAsync(0)
  expect(update).toHaveBeenLastCalledWith(trigger === "error" ? "error" : "changed")
  expect(download).not.toHaveBeenCalled()
  replies.push(status(), detail())
  await watcher.verify(download)
  expect(requests.slice(-2).map(r => r.path)).toEqual(["/plans/" + plan, "/plans/" + plan + "/options/A"])
  expect(download).toHaveBeenCalledOnce()
  watcher.dispose()
  win.dispatchEvent(new Event("focus"))
  expect(update).toHaveBeenLastCalledWith("current")
})

test.each(["error", "changed", "report"] as const)("R7 trạng thái kế hoạch %s chặn tải", async version => {
  const { watchExports } = await import("./Compare")
  vi.stubGlobal("window", new EventTarget())
  vi.stubGlobal("document", new EventTarget())
  replies.push(order(), created, status(), detail(), status(), detail())
  await startPlan(code)
  const download = vi.fn(), update = vi.fn()
  const watcher = watchExports(selectedRun(marker())!, update)
  await vi.advanceTimersByTimeAsync(0)
  const planStatus = status()
  if (version === "error") replies.push(fail(503))
  else if (version === "changed") replies.push({ ...planStatus, options: [] })
  else replies.push({ ...planStatus, options: planStatus.options.map(o => ({ ...o, valid: false })) }, detail())
  await watcher.verify(download)
  expect(update).toHaveBeenLastCalledWith(version)
  expect(download).not.toHaveBeenCalled()
  watcher.dispose()
})

async function openSmallMarker() {
  vi.stubGlobal("location", { hash: "#giac" })
  await importFile(jsonFile("Lot", 1500), code, true)
  const data = { ...sheet, length_m: 0.06, ratio: [{ size: "S", sets: 1 }], efficiency: 5.3333,
    placements: [{ ...placement, size: "S", piece_id: "R1", angle: 180, tx: 60, ty: 80 }] }
  replies.push({ ...order(), pieces: small.pieces }, created, status(), { ...detail(), markers: [data] })
  await startPlan("Lot")
  setState({ list: { ...getState().list, open: new Set(["Lot"]) } })
}

test("R5.5 hàng đơn dùng hình, hiệu suất và chiều dài của bản chỉnh", async () => {
  const { MarkerList } = await import("./MarkerList")
  await openSmallMarker()
  const render = () => renderToStaticMarkup(createElement(MarkerList)).split('class="marker-row')[1].split("</tr>")[0]
  expect(render()).toContain("5,33 %")
  expect(render()).toContain("0,060 m")
  select([marker().items[0].id])
  nudge(10, 0)
  const html = render()
  expect(html).toContain("Có bản chỉnh chưa lưu")
  expect(html).toContain("M160.0 80.0")
  expect(html).toContain("2,00 %")
  expect(html).toContain("0,160 m")
})

test("R5.6 lưu 90, hoàn tác, làm lại rồi đổi B về A giữ 90 sạch", async () => {
  const { redo, openLogged } = await import("./store")
  replies.push(order(), created, status(), atY(80), atY(90), detail("B"), atY(90))
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  await saveEdit()
  undo()
  const draft = drafts()[0]
  expect(draft.items[0].ty).toBe(80)
  redo()
  expect(marker().dirty).toBe(false)
  await choosePlan("B")
  await choosePlan("A")
  expect(marker().items[0].ty).toBe(90)
  expect(marker().dirty).toBe(false)
  expect(runLog.get(draft.id)?.kind).toBe("draft")
  replies.push(atY(90), status())
  await openLogged(runLog.get(draft.id)!)
  expect(marker().items[0].ty).toBe(80)
  expect(marker().dirty).toBe(true)
})

test("R5.7 Lot-A (2) ghép đúng đơn khác chiều dù có bản khác mới hơn", async () => {
  const { entries, initialPair } = await import("./comparison")
  const file = { ...samples[0].base, order: { S: 9 } }
  const first = importOrder("Lot-A", file)
  replies.push(order(), nested, result, order(), nested, result, order(), nested, result)
  await nest(first, null)
  const original = selectedRun(marker())!
  await nest(importOrder("Lot-B", { ...file, order: { S: 5 } }), null)
  const wrong = selectedRun(marker())!
  const target = importOrder("Lot-A", { ...file, pieces: [...file.pieces].reverse() }, true)
  expect(target).toBe("Lot-A (2)")
  changeFabric(target, { direction: 2 })
  await nest(target, null)
  const current = selectedRun(marker())!
  const rows = entries([current, wrong, original], [])
  expect(initialPair(rows, undefined, target).other?.code).toBe("Lot-A")
  expect(current.orderIdentity).toBeDefined()
  expect(current.orderIdentity).toEqual(original.orderIdentity)
  expect(current.orderIdentity).not.toEqual(wrong.orderIdentity)
})

test("R7 mở nháp 90 sau khi giác riêng, sửa 120 rồi hoàn tác giác vẫn còn cả hai", async () => {
  const { openLogged } = await import("./store")
  const first = { ...result, marker: { ...atY(80).markers[0], spreads: [] } }
  replies.push(order(), nested, first, nested, result)
  await nest(code, null)
  const original = marker()
  select([original.items[0].id])
  nudge(0, 1)
  const draft = drafts()[0]
  await nest()
  await openLogged(draft)
  expect(drafts()).toEqual([draft])
  select([marker().items[0].id])
  nudge(0, 3)
  const second = marker()
  openMarker(original.id)
  undo()
  expect(drafts().map(r => r.items[0].ty).sort((a, b) => a - b)).toEqual([90, 120])
  expect(marker().session).toBe(original.session)
  expect(second.session).not.toBe(original.session)
  expect(runLog.get(draft.id)?.owner).toBe(original.session)
  expect(runLog.get(second.draftId!)?.owner).toBe(second.session)
})

test("R7 lưu xong rồi sửa, hoàn tác và làm lại không ghi vào bản đã lưu", async () => {
  const { redo } = await import("./store")
  replies.push(order(), created, status(), atY(80), atY(90))
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  const id = marker().draftId!
  await saveEdit()
  const saved = runLog.get(id)!
  expect(saved).toMatchObject({ kind: "hand", owner: marker().session })
  nudge(0, 3)
  undo()
  redo()
  expect(runLog.get(id)).toEqual(saved)
  expect(drafts().map(r => r.items[0].ty)).toEqual([120])
  expect(marker().draftId).not.toBe(id)
})

test("R7 đổi phương án lọc trước khi chọn nháp mới nhất và mở phiên riêng", async () => {
  replies.push(order(), created, status(), atY(80), detail("B"), atY(80))
  await startPlan(code)
  const original = marker().session
  select([marker().items[0].id])
  nudge(0, 1)
  const d = drafts()[0]
  const add = (id: string, ty: number, change = {}) =>
    runLog.put({ ...d, id, items: [{ ...d.items[0], ty }], ...change }, id)
  add("ok", 120)
  add("skip", 130, { resume: false })
  add("layout", 140, { layout: "khác" })
  add("version", 150, { fingerprint: "khác" })
  add("input", 160, { signature: "khác" })
  const before = drafts()
  expect(before.every((r, i) => !i || r.at < before[i - 1].at)).toBe(true)
  await choosePlan("B")
  await choosePlan("A")
  expect(marker().items[0].ty).toBe(120)
  expect(marker().session).not.toBe(original)
  expect(marker().draftId).toBeUndefined()
  expect(drafts()).toEqual(before)
  select([marker().items[0].id])
  nudge(0, 1)
  expect(drafts().slice(1)).toEqual(before)
})

test.each([true, false])("R7 nhật ký tới muộn, đã sửa trước khi khôi phục = %s", async edited => {
  replies.push(order(), created, status(), atY(80))
  const loaded = Promise.withResolvers<void>()
  const wait = vi.spyOn(runLog, "pendingLoad").mockReturnValue(loaded.promise)
  try {
    await startPlan(code)
    const source = selectedRun(marker())!
    if (edited) {
      select([marker().items[0].id])
      nudge(0, 1)
    }
    runLog.put({ ...source, kind: "draft", id: "late", items: [{ ...source.items[0], ty: 120 }] }, "old")
    loaded.resolve()
    await loaded.promise
    expect(marker().items[0].ty).toBe(edited ? 90 : 120)
    expect(marker().dirty).toBe(true)
    expect(marker().draftId).not.toBe("late")
  } finally { wait.mockRestore() }
})

test("R7 nhập lại đơn đang mở không mang mã nháp qua phiên mới", async () => {
  replies.push(order(), nested, result)
  await nest(code, null)
  lock()
  const before = marker(), old = drafts()[0]
  importOrder(code, samples[0].base)
  expect(marker().session).not.toBe(before.session)
  expect(marker().draftId).toBeUndefined()
  undo()
  lock()
  expect(runLog.get(old.id)).toEqual(old)
  expect(marker().draftId).not.toBe(old.id)
})

test("R8 nhập lại tệp khi đang giác, kết quả về muộn không mang phiên cũ trở lại", async () => {
  const first = { ...result, marker: { ...atY(80).markers[0], spreads: [] } }
  replies.push(order(), nested, first, nested, first)
  await nest(code, null)
  select([marker().items[0].id])
  nudge(0, 1)
  const old = marker().session, running = nest()
  importOrder(code, samples[0].base)
  const fresh = marker().session
  expect(fresh).not.toBe(old)
  await running
  expect(marker().session).toBe(fresh)
  undo()
  expect(marker().items[0].ty).toBe(90)
  select([marker().items[0].id])
  nudge(0, 3)
  expect(drafts().map(r => r.items[0].ty).sort((a, b) => a - b)).toEqual([90, 120])
})

test("R8 hoàn tác bản đã lưu rồi đổi khổ, hiệu suất tính theo khổ mới", async () => {
  const { Kpis } = await import("./Kpis")
  const { MarkerList } = await import("./MarkerList")
  await openSmallMarker()
  replies.push(structuredClone(getState().work.Lot.detail))
  select([marker().items[0].id])
  lock()
  await saveEdit()
  undo()
  const shown = () => {
    const problems = findProblems(pieces, marker().items, marker().settings)
    return [renderToStaticMarkup(createElement(Kpis, { problems })), renderToStaticMarkup(createElement(MarkerList))]
  }
  for (const html of shown()) expect(html).toContain("5,33 %")
  changeFabric("Lot", { width: 1600 })
  for (const html of shown()) expect(html).toContain("5,00 %")
})

test("R8 đổi thời gian giác trong lúc chờ nhật ký vẫn khôi phục bản nháp", async () => {
  replies.push(order(), created, status(), atY(80))
  const loaded = Promise.withResolvers<void>()
  const wait = vi.spyOn(runLog, "pendingLoad").mockReturnValue(loaded.promise)
  try {
    await startPlan(code)
    const source = selectedRun(marker())!
    changeFabric(code, { maxSeconds: 55 })
    runLog.put({ ...source, kind: "draft", id: "late", items: [{ ...source.items[0], ty: 120 }] }, "old")
    loaded.resolve()
    await loaded.promise
    expect(marker().items[0].ty).toBe(120)
    expect(marker().settings.maxSeconds).toBe(55)
  } finally { wait.mockRestore() }
})

test("R9 nhãn tăng so với hình đang hiện, không so với bản đã hoàn tác", async () => {
  const { gainOf } = await import("./motion")
  const at = (efficiency: number, locked = false) => ({ ...result, marker: { ...result.marker, efficiency, placements: [{ ...sheet.placements[0], locked }] } })
  const seen: string[] = [], unwatch = watchResults(r => { seen.push(gainOf(marker().items, r.items)) })
  try {
    replies.push(order(), nested, at(80), nested, at(78), nested, at(79), nested, at(79.5))
    await nest(code, null)
    await nest()
    undo()
    await nest()
    await nest()
    expect(seen).toEqual(["", "", "+0,50 điểm"])
    lock()
    replies.push(nested, at(79.8, true), nested, at(79.9, true))
    await renest()
    undo()
    await renest()
    expect(seen.slice(3)).toEqual(["+0,30 điểm", "+0,40 điểm"])
    select([marker().items[0].id])
    lock()
    nudge(1, 0)
    lock()
    const moved = at(82, true)
    moved.marker.placements[0].tx = marker().items[0].tx
    replies.push(nested, moved)
    await renest()
    expect(seen.slice(5)).toEqual([""])
  } finally { unwatch() }
})

test("R9 nhật ký tới muộn không đè lên thao tác hoàn tác", async () => {
  replies.push(order(), created, status(), atY(80))
  const loaded = Promise.withResolvers<void>()
  const wait = vi.spyOn(runLog, "pendingLoad").mockReturnValue(loaded.promise)
  try {
    await startPlan(code)
    const source = selectedRun(marker())!
    select([marker().items[0].id])
    nudge(0, 1)
    undo()
    runLog.put({ ...source, kind: "draft", id: "late", items: [{ ...source.items[0], ty: 120 }] }, "old")
    loaded.resolve()
    await loaded.promise
    expect(marker().items[0].ty).toBe(80)
    expect(marker().dirty).toBe(false)
  } finally { wait.mockRestore() }
})

test("R9 mở nháp chậm không đè lên phương án vừa chọn", async () => {
  const { openLogged } = await import("./store")
  replies.push(order(), created, status(), atY(80))
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  const draft = drafts()[0]
  const waiting = Promise.withResolvers<unknown>()
  replies.push(waiting.promise, detail("B"), status(), status())
  const opening = openLogged(draft)
  await choosePlan("B")
  expect(marker().option).toBe("B")
  waiting.resolve(atY(80))
  await opening
  expect(marker().option).toBe("B")
})

test("R10 máy tự đổi phương án không hủy lượt mở nháp, người dùng chọn thì hủy ngay", async () => {
  const { openLogged } = await import("./store")
  replies.push(order(), created, status(), atY(80))
  await startPlan(code)
  select([marker().items[0].id])
  nudge(0, 1)
  const draft = drafts()[0]
  let waiting = Promise.withResolvers<unknown>()
  replies.push(waiting.promise, status())
  let opening = openLogged(draft)
  setState({ markers: getState().markers.map(m => ({ ...m, option: "B" as const })) })
  waiting.resolve(atY(80))
  expect(await opening).toBeDefined()
  expect(marker().items[0].ty).toBe(90)

  waiting = Promise.withResolvers<unknown>()
  const choice = Promise.withResolvers<unknown>()
  replies.push(waiting.promise, choice.promise, status())
  opening = openLogged(draft)
  const choosing = choosePlan("B")
  waiting.resolve(atY(80))
  expect(await opening).toBeUndefined()
  choice.resolve(detail("B"))
  await choosing
  expect(marker().option).toBe("B")
})

test("R7 trong lúc kéo, hiệu suất và chiều dài cùng theo hình", async () => {
  const { dragBy, startDrag } = await import("./store")
  const { Kpis } = await import("./Kpis")
  const { MarkerList } = await import("./MarkerList")
  await openSmallMarker()
  select([marker().items[0].id])
  dragBy(startDrag()!, 100, 0)
  const problems = findProblems(pieces, marker().items, marker().settings)
  for (const html of [renderToStaticMarkup(createElement(Kpis, { problems })), renderToStaticMarkup(createElement(MarkerList))]) {
    expect(html).toContain("0,160")
    expect(html).toContain("2,00 %")
  }
  expect(drafts()).toEqual([])
})

test("đơn tỉ lệ gửi số nguyên qua variant và giữ nguyên file gốc", async () => {
  const { allocate } = await import("./sizeRatio")
  const counts = allocate(["1", "2", "1,5", "3"], "100")!
  setOrdered(code, Object.fromEntries(orderOf(code).sizes.map((size, i) => [size, counts[i]])))
  replies.push(order(), { ...order(), order_id: "v" }, created, status(), detail())
  await startPlan(code)
  expect(requests[0].body?.order).toEqual({ S: 245, M: 245, L: 190, XL: 130 })
  expect(requests[1]).toEqual({ path: "/orders/base/variant", body: { width: 1500, order: [
    { size: "S", quantity: 13 }, { size: "M", quantity: 27 }, { size: "L", quantity: 20 }, { size: "XL", quantity: 40 },
  ] } })
  expect(requests[2].body).toEqual({ order_id: "v", order_name: "228, đã đổi", mode: "free",
    limits: { ...proposed, max_sets: null }, max_minutes: 5, angles: [] })
})

test.each([true, false])("không ghi đè đơn khi đọc CSV, chạy trước %s", async before => {
  const file = new File(["S,M\n10,20"], "so.csv")
  const deferred = Promise.withResolvers<string>()
  const read = vi.spyOn(file, "text").mockReturnValue(deferred.promise)
  const initial = getState().ordered[code]
  replies.push(order(), created, queued)
  const reading = before ? undefined : importFile(file, code, false)
  await startPlan(code)
  const ticket = work().ticket
  deferred.resolve("S,M\n10,20")
  await (reading ?? importFile(file, code, true))
  expect(read).toHaveBeenCalledTimes(before ? 0 : 1)
  expect(work()).toMatchObject({ planId: plan, ticket, busy: true })
  expect(getState().ordered[code]).toBe(initial)
  expect(getState().toast?.text).toContain("Đơn đang chạy")
})

test("mười đơn mẫu theo thứ tự và khổ 9968", () => {
  expect(samples.map(o => o.code)).toEqual(["228", "V3207-BLUE", "232161", "282626", "44720", "54304", "9968", "IN51", "PPJ-QJM-002-100CT", "Z80252"])
  openOrder("9968")
  expect(field(orderHtml(), "Khổ vải")).toBe(139)
})

test("ẩn nút Dùng khi ô đã bằng đề xuất, vẫn hiện cho ô còn khác", () => {
  const mock = vi.spyOn(savedPlans, "useSavedPlans").mockReturnValue({ loading: false, error: "", rows: [{ ...row, proposed }] })
  try {
    setLimits(code, proposed)
    expect(orderHtml()).toContain("Máy đề xuất 4 bộ")
    expect(orderHtml()).not.toContain(">Dùng</button>")
    setLimits(code, { max_sets: 3 })
    expect(orderHtml().match(/>Dùng<\/button>/g)).toHaveLength(1)
  } finally { mock.mockRestore() }
})

test("đề xuất lấy dòng đầu, ưu tiên kế hoạch mở", async () => {
  const saved = await import("./savedPlans")
  const mock = vi.spyOn(saved, "useSavedPlans").mockReturnValue({ loading: false, error: "", rows: [7, 9].map(max_sets =>
    ({ ...row, proposed: { ...proposed, max_sets } })) })
  try {
    expect(orderHtml()).toContain("Máy đề xuất 7 bộ")
    replies.push(order(), created, status(), detail())
    await startPlan(code)
    expect(orderHtml()).toContain("Máy đề xuất 4 bộ")
    expect(orderHtml()).not.toContain("Máy đề xuất 7 bộ")
  } finally { mock.mockRestore() }
})

async function markerHtml() {
  const { MarkerPage } = await import("./MarkerPage")
  vi.stubGlobal("location", { hash: "#giac/order-" + getState().code })
  return renderToStaticMarkup(createElement(MarkerPage))
}

test("chờ, chạy, có hình, chuyển đơn không mang theo tiến độ", async () => {
  replies.push(order(), created, queued, { ...queued, state: "running", elapsed_s: 102 }, status("running", "B"), two("B"))
  await startPlan(code, 2)
  expect(orderHtml()).toContain("Đơn đang chạy nên phần này tạm khóa.")
  const waiting = await markerHtml()
  // 42 giây chờ tới lượt không tính vào 2 phút chạy.
  expect(waiting).not.toMatch(/aria-valuenow|Còn lại/)
  for (const text of ["Vị trí chờ 2", "Đang chờ tới lượt", "Dừng, giữ kết quả", 'class="sweep"']) expect(waiting).toContain(text)
  await vi.advanceTimersByTimeAsync(1000)
  const running = await markerHtml()
  expect(running).toMatch(/class="paper[^]*?<path/)
  for (const text of ['aria-valuenow="50"', "60 giây"]) expect(running).toContain(text)
  await vi.advanceTimersByTimeAsync(1000)
  const live = await markerHtml()
  for (const text of ["71,00 %", "999,000 m", "marker-drop", "Sơ đồ 2", "Hiệu suất tốt nhất theo thời gian"]) expect(live).toContain(text)
  openOrder("9968")
  const other = await markerHtml()
  expect(other).not.toMatch(/progressbar|Dừng, giữ kết quả|999,000 m/)
  expect(other).toContain("Lập kế hoạch cắt mới")
  expect(work().busy).toBe(true)
})

test("mất kết nối trước phương án đầu vẫn có nút thử lại và bỏ theo dõi", async () => {
  replies.push(order(), created, ...Array.from({ length: 5 }, () => fail(503)))
  await startPlan(code)
  await vi.advanceTimersByTimeAsync(5000)
  const html = await markerHtml()
  for (const text of ["Mất kết nối", "Thử lại", "Bỏ theo dõi"]) expect(html).toContain(text)
  expect(html).not.toContain("Lập kế hoạch cắt mới")
})

test("gửi lại ẩn kết quả cũ, giác riêng chỉ dùng giây của sơ đồ", async () => {
  const { updateWork } = await import("./store")
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  updateWork(code, { busy: true, submitting: true })
  const sending = await markerHtml()
  expect(sending).toContain("progressbar")
  expect(sending).not.toMatch(/aria-valuenow|marker-drop|999,000 m|Dừng, giữ kết quả/)
  setState({ id: "" })
  updateWork(code, { submitting: false, nesting: true, elapsed: 13 })
  const single = await markerHtml()
  expect(single).toContain("87 giây")
  expect(single).not.toMatch(/Tốt nhất|Tổng vải|Dừng, giữ kết quả|marker-drop/)
})

test("màn giác chưa mở kế hoạch hiển thị các lần chạy đã lưu", async () => {
  const saved = await import("./savedPlans")
  const mock = vi.spyOn(saved, "useSavedPlans").mockReturnValue({ loading: false, error: "", rows: [
    { ...row, efficiency: 77, total_m: 241.25, created: "2026-12-27T01:00:00Z" },
  ] })
  try {
    const html = await markerHtml()
    for (const text of ["Đơn này đã chạy 1 lần", "Hai chiều", "77,00 %", "241,250 m", ">Mở<"]) expect(html).toContain(text)
  } finally { mock.mockRestore() }
})

test("ô số áp dụng ngay khi đủ, chờ khi đang gõ và chặn ở trần", async () => {
  const { liveNumber } = await import("./ui")
  expect(["", "1,", "0", "1,25", "6.2", "9"].map(v => liveNumber(v, 0.001, 8))).toEqual([null, null, null, 1.25, 6.2, 8])
  expect(liveNumber("49", 50, 500)).toBeNull()
})

test("kế hoạch thất bại trước sơ đồ vẫn cho thử lại hoặc bỏ qua", async () => {
  replies.push(order(), created, { ...status("failed", null), options: [] })
  await startPlan(code)
  const html = await markerHtml()
  for (const text of ["Không thể giác.", "Thử lại", "Bỏ qua"]) expect(html).toContain(text)
  expect(html).not.toContain("Lập kế hoạch cắt mới")
  replies.push({ plan_id: "second" }, queued)
  work().retry!()
  await vi.advanceTimersByTimeAsync(0)
  expect(work()).toMatchObject({ planId: "second", busy: true, error: undefined })
})

test("thanh bước và bộ chọn dùng chung trên mọi trang", async () => {
  const { Steps } = await import("../../App")
  const { OrderPicker } = await import("./OrderPicker")
  const { markerHash } = await import("./place")
  for (const hash of ["", "#giac", markerHash("m1", { step: "price" }), "#giac/order-228", "#giac/order-228/ban-giao",
    "#giac/danh-sach", "#npc-bot", "#xep", "#lich-su", "#ket-qua", "#don-hang"]) {
    vi.stubGlobal("location", { hash })
    const nav = renderToStaticMarkup(createElement(Steps))
    expect(nav.split("<nav")[1].match(/<a /g)).toHaveLength(5)
    const current = nav.match(/aria-current="step"><span>(\d)/)?.[1]
    expect(current).toBe(hash === "#giac/order-228" ? "2" : hash.endsWith("/ban-giao") ? "5"
      : !hash || hash === "#giac" || hash.endsWith("/gia-vai") ? "1" : undefined)
  }
  const picker = () => renderToStaticMarkup(createElement(OrderPicker))
  expect(picker()).toContain("228 · Quần jean, vải chính")
  expect(picker()).not.toContain("9968 · 9968")
  expect(picker()).toMatch(/Đơn mẫu.*Đơn của bạn.*Tải đơn lên…/)
  replies.push(order(), created, queued)
  await startPlan(code)
  expect(picker()).not.toContain("disabled")
  setState({ tool: "ruler" })
  expect(picker()).toContain("disabled")
})

test("đơn V3207 giữ đúng thứ tự chi tiết tải lên", async () => {
  const name = "V3207-BLUE"
  replies.push({ ...order(), pieces: orderOf(name).source })
  await readyOrder(name)
  const ids = ["FRL", "FRR", "BKTR", "BKR", "LN", "BKYK", "FRPT2", "FRPT2-DX", "FRPK1", "FRPK1-DX",
    "TUITR", "TUING", "FLYD", "FLYC", "NEP", "NEP-DX", "DAP", "COI"]
  expect(requests[0].body).toMatchObject({ W: 1500, order: { S: 200, M: 280, L: 320, XL: 280 },
    pieces: ["S", "M", "L", "XL"].flatMap(size => ids.map(id => ({ size, id }))) })
})

test("khi chạy xem best mới, khi xong vẫn mở phương án đã chọn", async () => {
  setState({ choices: { [plan]: "C" } })
  replies.push(order(), created, status("running", "B"), detail("B"), status("done", "B"), detail("C"))
  await startPlan(code)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/B")
  expect(await markerHtml()).toContain("marker-drop")
  await vi.advanceTimersByTimeAsync(1000)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/C")
  expect(work().detail?.key).toBe("C")
})

test("chọn B trong sơ đồ thắng bản duyệt A và dùng đúng mét B", async () => {
  const b = { ...detail("B"), metrics: { ...metrics, total_m: 710 } }
  replies.push(order(), created, status(), detail(), b)
  await startPlan(code)
  expect(chosenPlan(code)).toBeUndefined()
  approvePlan(code, { planId: plan, option: "A" })
  await choosePlan("B")
  const selected = await savedPlans.resolveCostPlan({ rows: [row], picked: chosenPlan(code), approved: approvedPlan(code),
    width: 1500, ordered: {} }, async () => ({ row, order: order(), status: status(), details: { A: detail(), B: b }, errors: {} }))
  expect(selected.detail?.metrics.total_m).toBe(710)
  expect(chosenPlan(code)).toEqual({ planId: plan, option: "B" })
})

test("mở lại sơ đồ lấy lựa chọn từ so sánh", async () => {
  replies.push(order(), created, status(), detail(), detail("B"))
  await startPlan(code)
  pickPlan(code, { planId: plan, option: "B" })
  await restorePlan(plan, 1)
  expect(work().detail?.key).toBe("B")
})

test.each(["start", "continue", "rerun"])("lượt mới %s bỏ lựa chọn cũ, giữ bản duyệt", async action => {
  replies.push(order(), created, status(), detail())
  await startPlan(code)
  const old = { planId: "0000000000000001", option: "C" } as const
  pickPlan(code, old)
  approvePlan(code, old)
  if (action === "start") {
    replies.push({ plan_id: "new" }, status(), detail())
    await startPlan(code)
  } else {
    if (action === "rerun") replies.push(order())
    replies.push(status(), detail())
    await restorePlan(action === "continue" ? plan : "new", 1, { ...row, order_name: code }, true)
  }
  expect(chosenPlan(code)).toBeUndefined()
  expect(approvedPlan(code)).toMatchObject(old)
})

test.each(["open", "undo", "csv", "size", "original"])("bảo vệ đơn đang chạy từ bên ngoài %s", async action => {
  const { openPast, orderNow, backToFile, updateWork } = await import("./store")
  const past = { ...orderNow(code), ordered: { S: 20 }, price: 45 }
  let revert: (() => void) | undefined
  if (action === "undo") openPast(past)
  if (action === "csv") await importFile(new File(["S,M\n10,20"], "so.csv"), code, false)
  if (action === "size" || action === "original") revert = setOrdered(code, past.ordered)
  if (action === "csv" || action === "undo") revert = getState().toast?.undo
  updateWork(code, { busy: true, planId: plan })
  openOrder("9968")
  const before = getState()
  if (action === "open") expect(openPast(past)).toBeUndefined()
  else if (action === "original") backToFile(code)
  else revert!()
  expect(getState()).toEqual({ ...before, toast: expect.objectContaining({ text: "Đơn đang chạy. Dừng hoặc chờ xong rồi đổi." }) })
})

async function pageAt(hash: string) {
  const { MarkerPage } = await import("./MarkerPage")
  vi.stubGlobal("location", { hash })
  return renderToStaticMarkup(createElement(MarkerPage))
}

test.each(["", "/don", "/don/gia-vai", "/so-sanh", "/chi-phi", "/ban-giao"])("chờ đúng kế hoạch trước khi hiện bước %s", async suffix => {
  const html = await pageAt("#giac/" + plan + "-1" + suffix)
  expect(html).toContain("Đang mở kế hoạch…")
  expect(html).not.toMatch(/810 sản phẩm|228|Đang tải chi phí/)
})

test("mở kế hoạch thất bại báo lý do, thử lại và về danh sách", async () => {
  replies.push(fail(404))
  await restorePlan(plan, 1)
  const html = await pageAt("#giac/" + plan + "-1/don")
  for (const text of ["Không mở được kế hoạch này.", "Lỗi 404", "Thử lại", "#giac/danh-sach"]) expect(html).toContain(text)
  expect(html).not.toContain("810 sản phẩm")
  replies.push(order(), [row], status(), detail())
  await restorePlan(plan, 1)
  expect((await pageAt("#giac/" + plan + "-1/don")).replace(/<[^>]+>/g, "")).toContain("245 sản phẩm")
})

test("mã đơn lạ không mở nhầm đơn mẫu", async () => {
  const html = await pageAt("#giac/order-missing/don")
  expect(html).toContain("Trình duyệt này không có đơn đó.")
  expect(html).toContain("#giac/danh-sach")
  expect(html).not.toContain("228")
  expect(await pageAt("#giac/order-228/don")).toContain("Đơn hàng")
})

test("thanh bước theo kế hoạch đã chọn của đơn tải lên", async () => {
  const { Steps } = await import("../../App")
  const uploaded = importOrder("Lot", samples[0].base)
  vi.stubGlobal("location", { hash: "#giac/order-Lot/so-sanh" })
  pickPlan(uploaded, { planId: plan, option: "B" })
  const nav = renderToStaticMarkup(createElement(Steps))
  for (const step of ["so-sanh", "chi-phi", "ban-giao"]) expect(nav).toContain("#giac/" + plan + "-1/" + step)
})

test("bản sao 228 (2) nhớ tên máy chủ khi mất kế hoạch gốc", async () => {
  replies.push(order(), status(), detail())
  await restorePlan(plan, 1, { ...row, order_name: code })
  const copy = getState().code, source = getState().work[copy]
  expect(copy).toBe("228 (2)")
  const same = { ...row, plan_id: "another", order_name: code }
  const other = { ...row, plan_id: "unrelated", order_name: copy }
  expect(savedPlans.savedRows([same, other], copy, source.planId, source.serverOrderName)).toEqual([same])
})

test.each([false, true])("dừng trước phương án đầu có đường chạy lại, có lượt cũ %s", async previous => {
  vi.stubGlobal("innerHeight", 900)
  replies.push(order())
  if (previous) {
    replies.push({ plan_id: "prior" }, status(), detail())
    await startPlan(code)
  }
  replies.push(created, { ...status("stopped", null), options: [] })
  await startPlan(code)
  const html = await markerHtml()
  for (const text of ["Lần chạy này đã dừng khi chưa có phương án.", "Chạy lại", "Về đơn hàng"]) expect(html).toContain(text)
})

test.each(["A", "B"] as const)("lựa chọn mới hơn thắng lựa chọn cũ trên bản sao có sẵn %s", async key => {
  replies.push(order(), status(), detail(), detail("B"))
  await restorePlan(plan, 1, { ...row, order_name: code })
  const copy = getState().code
  pickPlan(copy, { planId: plan, option: key === "A" ? "B" : "A" })
  openOrder(code)
  pickPlan(code, { planId: plan, option: key })
  await restorePlan(plan, 1)
  expect(getState().work[copy].detail?.key).toBe(key)
  expect(chosenPlan(copy)).toEqual({ planId: plan, option: key })
})

test("liên kết kế hoạch đang chạy không hiện chi phí lượt trước", async () => {
  replies.push(order(), [row], queued)
  await restorePlan(plan, 1)
  expect(await pageAt("#giac/" + plan + "-1/chi-phi")).toContain("Đang mở kế hoạch…")
})

test("đổi lựa chọn khi sơ đồ cũ còn đang tải", async () => {
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), detail(), late.promise)
  await startPlan(code)
  const loading = choosePlan("B")
  pickPlan(code, { planId: plan, option: "C" })
  late.resolve(detail("B"))
  await loading
  expect(chosenPlan(code)?.option).toBe("C")
})

test("bắt đầu chạy bỏ chọn ngay, không xóa lựa chọn mới khi máy trả lời", async () => {
  const old = { planId: plan, option: "C" } as const
  pickPlan(code, old)
  approvePlan(code, old)
  replies.push(order(), created, status(), detail())
  const pending = startPlan(code)
  const atStart = chosenPlan(code)
  const newer = { planId: plan, option: "B" } as const
  pickPlan(code, newer)
  await pending
  expect(atStart).toBeUndefined()
  expect(chosenPlan(code)).toEqual(newer)
  expect(approvedPlan(code)).toMatchObject(old)
})

test("tiếp tục bỏ cả lựa chọn cũ của sơ đồ", async () => {
  replies.push(order(), created, status(), detail(), detail("B"), status(), detail())
  await startPlan(code)
  await choosePlan("B")
  await restorePlan(plan, 1, row, true)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/A")
  expect(chosenPlan(code)).toBeUndefined()
})

test("hoàn tác CSV kiểm tra đơn nhận tệp dù đã chuyển sang đơn đang chạy", async () => {
  const { updateWork, undoToast } = await import("./store")
  const before = getState().ordered[code]
  const pending = importFile(new File(["S,M\n10,20"], "so.csv"), code, false)
  openOrder("9968")
  updateWork("9968", { busy: true, planId: plan })
  await pending
  expect(getState().ordered[code].S).toBe(10)
  undoToast()
  expect(getState().ordered[code]).toEqual(before)
  expect(getState().work["9968"]).toMatchObject({ busy: true, planId: plan })
})

test("thanh bước giữ đích liên kết khi chưa tải xong đơn", async () => {
  const { Steps } = await import("../../App")
  vi.stubGlobal("location", { hash: "#giac/" + plan + "-1/ban-giao" })
  const nav = renderToStaticMarkup(createElement(Steps))
  expect(nav).toContain("#giac/" + plan + "-1/chi-phi")
  expect(nav).not.toContain("order-228")
})

test("lượt nền vừa xong không làm treo liên kết kế hoạch khác", async () => {
  const target = "00fe7f9ecb850e10"
  const pending = Promise.withResolvers<ReturnType<typeof order>>()
  replies.push(order(), created, queued, pending.promise, status(), detail())
  await startPlan(code)
  vi.stubGlobal("location", { hash: "#giac/" + target + "-1/ban-giao" })
  const opening = restorePlan(target, 1)
  await vi.advanceTimersByTimeAsync(1000)
  expect(work().detail?.key).toBe("A")
  replies.push([{ ...row, plan_id: target }], status(), detail())
  pending.resolve(order())
  await opening
  expect(getState().work[getState().code].planId).toBe(target)
  expect(work().planId).toBe(plan)
})

test.each([false, true])("C2 quay lại P khi lượt cũ chưa xong, lỗi %s", async failed => {
  const hash = "#giac/" + plan + "-1"
  address(hash)
  const old = Promise.withResolvers<Response>(), next = Promise.withResolvers<Response>()
  replies.push(old.promise, next.promise)
  const first = restorePlan(plan, 1)
  location.hash = "#giac/order-9968"
  openOrder("9968")
  location.hash = hash
  const second = restorePlan(plan, 1)
  old.resolve(fail(404))
  await first
  expect(requests.filter(r => r.path.endsWith("/order"))).toHaveLength(2)
  expect(getState().restoreFailure).toBeUndefined()
  replies.push([row], status(), detail())
  next.resolve(failed ? fail(503) : Response.json(order()))
  await second
  const html = await pageAt(hash)
  expect(html).not.toContain("Đang mở kế hoạch…")
  if (failed) expect(html).toContain("Thử lại")
  else expect(getState().work[getState().code].detail?.key).toBe("A")
})

test("C2 lượt mới cùng đơn sau khi rời P", async () => {
  address("#giac/" + plan + "-1")
  const old = Promise.withResolvers<Response>()
  replies.push(old.promise, order(), [row], queued)
  const first = restorePlan(plan, 1)
  openOrder("9968")
  openOrder(code)
  const second = restorePlan(plan, 1)
  old.resolve(fail(404))
  await Promise.all([first, second])
  expect(getState().work[getState().code].planId).toBe(plan)
})

test("C3 chạy tiếp bỏ tải B và đọc trạng thái ngay", async () => {
  address("#giac/order-228")
  const late = Promise.withResolvers<OptionDetail>()
  replies.push(order(), created, status(), detail(), late.promise, created, queued)
  await startPlan(code)
  const option = choosePlan("B")
  await runHistory({ ...row, order_name: code }, "continue", vi.fn())
  expect(requests.at(-1)?.path).toBe("/plans/" + plan)
  late.resolve(detail("B"))
  await option
  expect(work()).toMatchObject({ busy: true, status: { state: "queued" }, loading: undefined })
  expect(work().detail?.key).not.toBe("B")
  expect(chosenPlan(code)).toBeUndefined()
})

test("Dừng Q trống không che P khi mở đơn, so sánh, chi phí hoặc bàn giao", async () => {
  const prior = "abcdef1234567890"
  address("#giac/order-228/ca-ma")
  replies.push(order(), { plan_id: prior }, status(), detail(), created, { ...status("stopped", null), options: [] })
  await startPlan(code)
  await startPlan(code)
  await restorePlan(prior, 1)
  expect(work().planId).toBe(prior)
  for (const suffix of ["/so-sanh", "/chi-phi", "/ban-giao", ""]) {
    const html = await pageAt("#giac/order-228" + suffix)
    expect(html).not.toMatch(/Lần chạy này đã dừng|Đang mở kế hoạch/)
    if (!suffix) expect(html).toContain('href="#giac/' + prior + '-1/ca-ma" aria-current="true"')
  }
  expect(await pageAt("#giac/" + plan + "-1")).toContain("Lần chạy này đã dừng")
})

test("C4 trạng thái dừng chỉ thuộc lượt chưa có phương án", async () => {
  const prior = "abcdef1234567890"
  address("#giac/order-228/ca-ma")
  replies.push(order(), { plan_id: prior }, status(), detail(), created, { ...status("stopped", null), options: [] })
  await startPlan(code)
  await startPlan(code)
  expect(await pageAt("#giac/" + plan + "-1")).toContain("Lần chạy này đã dừng")
  await restorePlan(prior, 1)
  vi.stubGlobal("innerHeight", 900)
  expect(await pageAt("#giac/" + prior + "-1")).not.toContain("Lần chạy này đã dừng")
})

test("B1 bản sao không có nguồn không ghép tên trùng", () => {
  const copy = importOrder(code, { ...samples[0].base, W: 1420 })
  expect(copy).toBe("228 (2)")
  expect(savedPlans.savedRows([{ ...row, order_name: copy }], copy)).toEqual([])
})

test("B1 nháp giữ tên máy chủ qua idle và lượt mới", async () => {
  const { openLogged } = await import("./store")
  replies.push(order(), status(), detail())
  await restorePlan(plan, 1, { ...row, order_name: code })
  const copy = getState().code
  lock()
  const draft = drafts()[0]
  setState(firstState())
  replies.push(fail(404))
  await openLogged(draft)
  expect(getState().work[copy].serverOrderName).toBe(code)
  replies.push({ plan_id: "next" }, queued)
  await startPlan(copy)
  expect(requests.find(r => r.path === "/plans")?.body?.order_name).toBe(code)
  expect(getState().work[copy].serverOrderName).toBe(code)
  setOrdered(copy, { S: 20 })
  expect(getState().work[copy].serverOrderName).toBe(code)
})

test("B1 tên nguồn thắng dòng trùng mã kế hoạch", async () => {
  replies.push(order(), status(), detail())
  await restorePlan(plan, 1, { ...row, order_name: code })
  const copy = getState().code
  const same = { ...row, plan_id: "next", order_name: code }
  expect(savedPlans.savedRows([{ ...row, order_name: copy }, same], copy, plan, code)).toEqual([same])
})

test.each([false, true])("C1 Mở giữ C của P, bản sao đã biết %s", async known => {
  address("#giac/order-228")
  const original = { ...row, order_name: code }
  if (known) {
    replies.push(order(), status(), detail())
    await restorePlan(plan, 1, original)
    pickPlan(getState().code, { planId: plan, option: "A" })
    openOrder(code)
  } else replies.push(order())
  const picked = { planId: plan, option: "C" } as const
  pickPlan(code, picked)
  replies.push(status(), detail("C"))
  await runHistory(original, "open", vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/C")
  expect(chosenPlan(getState().code)).toEqual(picked)
  expect(chosenPlan(code)).toEqual(picked)
})

test("C1 từ chối lượt mới giữ lựa chọn", async () => {
  const picked = { planId: plan, option: "C" } as const
  pickPlan(code, picked)
  replies.push(order(), fail(409))
  await startPlan(code)
  expect(chosenPlan(code)).toEqual(picked)
})

test("A1 C3 tiếp tục ở nền không giành địa chỉ và không chờ tải B", async () => {
  address("#giac/order-228")
  const late = Promise.withResolvers<OptionDetail>()
  const accepted = Promise.withResolvers<typeof created>()
  replies.push(order(), created, status(), detail(), late.promise, accepted.promise, queued)
  await startPlan(code)
  const option = choosePlan("B")
  const pending = runHistory({ ...row, elapsed_s: 42, order_name: code }, "continue", vi.fn())
  location.hash = "#giac/order-9968"
  openOrder("9968")
  accepted.resolve(created)
  await pending
  late.resolve(detail("B"))
  await option
  expect(getState().code).toBe("9968")
  expect(location.hash).toBe("#giac/order-9968")
  expect(work()).toMatchObject({ planId: plan, busy: true, status: { state: "queued" } })
  expect(work().detail?.key).not.toBe("B")
})

test("A1 chạy lại đơn khác trong lịch sử giữ nguyên địa chỉ", async () => {
  address("#giac/order-228")
  replies.push(order(), created)
  await runHistory({ ...row, order_name: "9968" }, "rerun", vi.fn())
  expect(location.hash).toBe("#giac/order-228")
  expect(getState().toast?.action).toBe("Mở")
})

test("Mở P chưa chọn dùng A và giữ C riêng cho Q", async () => {
  address("#giac/order-228")
  const q = { planId: "abcdef1234567890", option: "C" } as const
  replies.push(order(), created, status(), detail(), status(), detail())
  await startPlan(code)
  pickPlan(code, q)
  await runHistory({ ...row, order_name: code }, "open", vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  expect(chosenPlan(code)).toBeUndefined()
  expect(chosenPlan(code, q.planId)).toEqual(q)
  expect(work().detail?.key).toBe("A")
  const rows = [{ ...row, plan_id: q.planId }, row]
  replies.push(status(), order(), { ...detail(), metrics: { ...metrics, total_m: 691.58 } }, detail("B"),
    { ...detail("C"), metrics: { ...metrics, total_m: 720.367 } })
  const result = await savedPlans.resolveCostPlan({ rows, picked: chosenPlan(code), open: work().planId,
    preferOpen: true, width: 1500, ordered: { S: 245 } }, savedPlans.planReader())
  expect(result.row?.plan_id).toBe(plan)
  expect(result.detail?.metrics.total_m).toBe(691.58)
})

test("C1 chọn Q rồi mở lại P trong lịch sử vẫn dùng C của P", async () => {
  address("#giac/order-228")
  const picked = { planId: plan, option: "C" } as const
  replies.push(order(), created, status(), detail(), status(), detail("C"))
  await startPlan(code)
  pickPlan(code, picked)
  pickPlan(code, { planId: "abcdef1234567890", option: "B" })
  await runHistory({ ...row, order_name: code }, "open", vi.fn())
  await vi.advanceTimersByTimeAsync(0)
  expect(requests.at(-1)?.path).toBe("/plans/" + plan + "/options/C")
  expect(chosenPlan(code)).toEqual(picked)
})

test("C1 giữ lựa chọn của P cho đến khi máy nhận lượt mới", async () => {
  const picked = { planId: plan, option: "C" } as const
  pickPlan(code, picked)
  const accepted = Promise.withResolvers<typeof created>()
  replies.push(order(), accepted.promise, queued)
  const pending = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  const choice = chosenPlan(code, plan)
  accepted.resolve({ plan_id: "abcdef1234567890" })
  await pending
  expect(choice).toEqual(picked)
  expect(chosenPlan(code, plan)).toBeUndefined()
})

test.each(["", ", đã đổi"])("Giá vải bước 1 theo đơn tải lên khi đổi phút và mở lượt khác%s", async suffix => {
  const { setPrice, orderNow } = await import("./store")
  const { setCostInputs, useCosts } = await import("./costInputs")
  const { assumptions } = await import("./costModel")
  const first = importOrder("Lot-price", samples[0].base)
  setPrice(first, 78_690)
  setMinutes(first, 2)
  const a = { ...detail(), metrics: { ...metrics, total_m: 691.58 } }
  replies.push(order(), created, status(), a, order(), status(), a)
  await startPlan(first)
  await restorePlan("abcdef1234567890", 1, { ...row, order_name: first + suffix })
  const second = getState().code
  expect(second).not.toBe(first)
  function Cost() {
    const { unitPrice, chosen } = useCosts(second, order(), getState().work[second].detail)
    return [unitPrice, Math.round(chosen!.fabric)].join("/")
  }
  expect(renderToStaticMarkup(createElement(Cost))).toBe("3/56053043")
  expect(orderNow(second).price).toBe(78_690)
  expect(orderHtml()).toContain("78.690")
  const { contextFor } = await import("../npcbot/NpcBot")
  expect(contextFor({ ...row, order_name: first + suffix, plan_id: getState().work[second].planId! } as Parameters<typeof contextFor>[0])?.fabric_price).toBe(78_690)
  setPrice(second, 52_460)
  expect(getState().prices[first]).toBe(52_460)
  expect(renderToStaticMarkup(createElement(Cost))).toBe("2/37368695")
  setCostInputs(first, { inputs: assumptions(getState().settings[first]), trialPrice: 3, fob: true })
  expect(renderToStaticMarkup(createElement(Cost))).toBe("3/56053043")
  setPrice(second, null)
  expect(orderNow(first).price).toBeNull()
  setCostInputs(first, { inputs: assumptions(getState().settings[first]), fob: true })
})

test("B1 B2 giữ giá thử khi khôi phục lượt khác của đơn đã đổi", async () => {
  const { setCostInputs, useCosts } = await import("./costInputs")
  const { assumptions } = await import("./costModel")
  replies.push(order(), status(), detail(), order(), status(), detail())
  await restorePlan(plan, 1, { ...row, order_name: code })
  const first = getState().code
  setCostInputs(first, { inputs: assumptions(getState().settings[first]), trialPrice: 3, fob: true })
  await restorePlan("abcdef1234567890", 1, { ...row, order_name: code + ", đã đổi" })
  const second = getState().code
  expect(second).not.toBe(first)
  function Price() {
    return String(useCosts(second, order(), detail()).unitPrice)
  }
  const price = renderToStaticMarkup(createElement(Price))
  setCostInputs(first, { inputs: assumptions(getState().settings[first]), fob: true })
  expect(price).toBe("3")
})

test("C2 không treo địa chỉ lượt vừa nhận khi lỗi đọc và còn bản trước", async () => {
  address("#giac/order-228/ca-ma")
  replies.push(order(), { plan_id: "abcdef1234567890" }, status(), detail(), created, fail(404))
  await startPlan(code)
  await startPlan(code)
  const html = await pageAt(location.hash)
  expect(html).toContain("Thử lại")
  expect(html).not.toContain("Đang mở kế hoạch…")
})

const runningAt = (elapsed_s: number) => ({ ...queued, state: "running", elapsed_s })

test("D1 không biết lúc bắt đầu chỉ hiện Đã qua", async () => {
  replies.push(order(), created, runningAt(42))
  await startPlan(code, 2)
  const html = await markerHtml()
  expect(html).toContain("Đã qua")
  expect(html).toContain("42 giây")
  expect(html).not.toMatch(/aria-valuenow|Còn lại/)
})

test.each([0, 42])("D2 chạy tiếp một phút sau năm phút, thêm %i giây chờ", async extra => {
  address("#giac/order-228")
  replies.push(order(), created, { ...status(), elapsed_s: 300 }, detail(), created)
  await startPlan(code, 5)
  setMinutes(code, 1)
  if (extra) replies.push({ ...queued, elapsed_s: 300 + extra })
  replies.push(runningAt(330 + extra))
  await runHistory({ ...row, order_name: code, max_minutes: 5, elapsed_s: 300 }, "continue", vi.fn())
  await vi.advanceTimersByTimeAsync(extra ? 1000 : 0)
  const html = await markerHtml()
  expect(html).toContain('aria-valuenow="50"')
  expect(html).toContain("30 giây")
})

test("Đơn tải lên đang chờ giữ mã kế hoạch qua bước 1, 2, Xem tiến độ và tải lại", async () => {
  const { Steps } = await import("../../App")
  const uploaded = importOrder("Lot-queued", samples[0].base)
  address("#giac/order-" + uploaded + "/ca-ma")
  replies.push(order(), created, queued)
  await startPlan(uploaded)
  const target = "#giac/" + plan + "-1/ca-ma"
  const nav = renderToStaticMarkup(createElement(Steps))
  const links = [...nav.matchAll(/href="([^"]+)"/g)].map(m => m[1])
  expect(links.slice(1, 3)).toEqual([target + "/don", target])
  location.hash = links[1]
  const progress = orderHtml().match(/href="([^"]+)">Xem tiến độ/)?.[1]
  expect(progress).toBe(target)
  location.hash = progress!
  vi.resetModules()
  const { savedMarker, readPlace } = await import("./place")
  const { getState: fresh } = await import("./store")
  const { restorePlan: reload } = await import("./server")
  expect(fresh().work[uploaded]).toBeUndefined()
  const [, id, n] = savedMarker(readPlace(location.hash).id)!
  replies.push(order(), [{ ...row, order_name: uploaded }], queued)
  await reload(id, Number(n))
  expect(fresh().work[fresh().code]).toMatchObject({ planId: plan, status: { state: "queued" } })
})

test.each([[false, true], [true, true], [false, false]])("D1 tải lại sau 42 giây chờ, bộ nhớ bị chặn %s, có dòng %s", async (blocked, listed) => {
  const storage = new Map<string, string>()
  vi.stubGlobal("sessionStorage", {
    getItem(key: string) {
      if (blocked) throw Error("blocked")
      return storage.get(key) ?? null
    },
    setItem(key: string, value: string) {
      if (blocked) throw Error("blocked")
      storage.set(key, value)
    },
  })
  address("#giac/order-228/ca-ma")
  replies.push(order(), created, queued, runningAt(102))
  await startPlan(code, 2)
  await vi.advanceTimersByTimeAsync(1000)
  expect(renderToStaticMarkup(createElement(RunView))).toContain('aria-valuenow="50"')
  vi.resetModules()
  const { restorePlan: reload } = await import("./server")
  const { MarkerPage } = await import("./MarkerPage")
  replies.push(order(), listed ? [{ ...row, max_minutes: 2 }] : [], runningAt(102))
  await reload(plan, 1)
  const html = renderToStaticMarkup(createElement(MarkerPage))
  if (blocked) {
    expect(html).not.toMatch(/aria-valuenow|Còn lại/)
    expect(html).toContain("102 giây")
  } else {
    expect(html).toContain('aria-valuenow="50"')
    expect(html).toContain("60 giây")
  }
})

function address(hash: string) {
  vi.stubGlobal("innerHeight", 900)
  vi.stubGlobal("location", { hash })
  vi.stubGlobal("history", { replaceState: vi.fn((_, __, next) => { location.hash = next }) })
  vi.stubGlobal("dispatchEvent", vi.fn())
}

test.each(["rerun", "continue"] as const)("A1 %s giữ bước lúc máy nhận", async action => {
  address("#giac/order-228/ca-ma")
  const accepted = Promise.withResolvers<typeof created>()
  if (action === "rerun") replies.push(order())
  replies.push(accepted.promise, order(), queued)
  const pending = runHistory({ ...row, order_name: code }, action, vi.fn())
  location.hash += "/chi-phi"
  accepted.resolve(created)
  await pending
  expect(history.replaceState).toHaveBeenCalledWith(null, "", "#giac/" + plan + "-1/ca-ma/chi-phi")
  await vi.advanceTimersByTimeAsync(0)
})

test.each(["#npc-bot", "#giac/order-9968", "#giac/danh-sach"])("A1 không đổi trang %s", async hash => {
  address("#giac/order-228")
  replies.push(order(), created, queued)
  const pending = startPlan(code)
  location.hash = hash
  await pending
  expect(location.hash).toBe(hash)
  expect(history.replaceState).not.toHaveBeenCalled()
})

test.each(["queued", "running", "stopped", "done"] as const)("A1 tải lại từ địa chỉ sau khi nhận, %s", async state => {
  address("#giac/order-228/ca-ma")
  const first = Promise.withResolvers<typeof queued>()
  replies.push(order(), created, first.promise)
  const pending = startPlan(code)
  await vi.advanceTimersByTimeAsync(0)
  expect(location.hash).toBe("#giac/" + plan + "-1/ca-ma")
  expect(dispatchEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "hashchange" }))
  first.resolve(queued)
  await pending
  vi.resetModules()
  const { savedMarker, readPlace } = await import("./place")
  const { getState: fresh } = await import("./store")
  const { restorePlan: reopen } = await import("./server")
  const [, id, n] = savedMarker(readPlace(location.hash).id)!
  expect(fresh().work[code].planId).toBeUndefined()
  replies.push(order(), [{ ...row, order_name: code }], state === "queued" ? queued : status(state), detail())
  await reopen(id, Number(n))
  expect(fresh().work[fresh().code]).toMatchObject({ planId: plan, status: { state } })
  const { MarkerPage } = await import("./MarkerPage")
  const html = renderToStaticMarkup(createElement(MarkerPage))
  expect(html).not.toMatch(/Đang mở kế hoạch|Lập kế hoạch cắt mới/)
  if (state === "queued" || state === "running") expect(html).toContain("Dừng, giữ kết quả")
  else expect(fresh().id).toBe(plan + "-1")
})
