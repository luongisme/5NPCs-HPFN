import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import type { Key, OptionDetail, PlanRow, PlanStatus, ServerOrder } from "../../lib/api"
import { samples } from "../../demo/orders"
import { entries, initialPair } from "./comparison"
import { firstState, getState, setState } from "./store"
import * as saved from "./savedPlans"
import { approvedPlan, approvePlan, choosePlan, chosenPlan } from "./chosen"
import { compactMoney, setCostInputs } from "./costInputs"
import { assumptions, calculate, scenarios } from "./costModel"
import { defaults } from "./layout"
import { Compare, toggleApproval } from "./Compare"
import Economics from "./Economics"
import Summary from "./Summary"

const code = "228", limits = { max_plies: 80, max_sets: null, table_len: 8000 }
const row = (n: number, efficiency: number, extra: Partial<PlanRow> = {}): PlanRow => ({
  plan_id: String(n).padStart(16, "0"), order_name: code, name: "Đơn · 810 bộ", order_key: "original",
  parent_id: null, created: new Date(n * 1000).toISOString(), mode: "free", limits, proposed: limits,
  state: "done", pinned: false, best: "A", efficiency, max_minutes: 5, elapsed_s: 301, total_m: 691.58,
  rank: null, markers: 1, spreads: 1, ...extra,
})
const best = row(1, 89, { order_key: "edited", order_name: "228, đã đổi" })
const next = row(2, 87), open = row(3, 86), newest = row(4, 85, { max_minutes: 10 })
const blue = row(5, 91, { order_name: "V3207-BLUE" })
const rows = [best, next, open, newest]
const order: ServerOrder = { order_id: "original", width: 1500, table_len: null, warnings: [],
  order: Object.entries(samples[0].ordered).map(([size, quantity]) => ({ size, quantity })), pieces: samples[0].source }
const pick = (r: PlanRow, option: Key = "B") => ({ planId: r.plan_id, option })
const status: PlanStatus = { state: "done", queue_place: 0, step: "", elapsed_s: 301, best: "A", proposed: limits,
  options: (["A", "B", "C"] as const).map(key => ({ key, name: key, valid: true, edited: false,
    efficiency: 80, total_m: 999, markers: 8, spreads: 9 })) }
function detail(key: Key): OptionDetail {
  return { key, name: key, mode: "free", width: 1500, edited: false, proposed: limits,
    metrics: { markers: 1, spreads: 1, total_m: { A: 691.58, B: 710, C: 702 }[key], avg_m: 0.87,
      per_size_m: [{ size: "S", m: 0.747 }], efficiency: 84.52, waste_m: 102.4, minutes: 1.25 },
    markers: [{ marker_id: 1, length_m: 2.717286, efficiency: 82.3, spreads: [1],
      ratio: order.order.map(r => ({ size: r.size, sets: r.quantity })),
      placements: [{ angle: 0, copy: 0, locked: false, piece_id: "BK", set_id: 1, size: "S", tx: 612, ty: 184 }] }] }
}

let current: PlanStatus
const fetchPlan = vi.fn(async (url: string) => {
  if (url.endsWith("/order")) return Response.json(url.includes(best.plan_id) ? { ...order, width: 1450 } : order)
  if (url.includes("/options/")) return Response.json(detail(url.endsWith("B") ? "B" : url.endsWith("C") ? "C" : "A"))
  return Response.json(current)
})
beforeEach(() => {
  current = status
  setState(firstState())
  vi.stubGlobal("fetch", fetchPlan)
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.clearAllMocks()
  vi.unstubAllGlobals()
  setCostInputs(code, { inputs: assumptions(defaults), fob: true })
  choosePlan(code, undefined)
  approvePlan(code, undefined)
})

test("bản mở 228 (2), bản sửa và bản tải lên khác tên, bỏ việc dở, ưu tiên hiệu suất rồi thời điểm", () => {
  const tie = row(6, 87), upload = row(7, 90, { order_name: "228 (2)" })
  const all = [upload, blue, newest, ...rows.slice(0, 3), tie, row(8, 92, { state: "running" }),
    row(9, 92, { state: "queued" }), row(10, 92, { best: null })]
  expect(saved.savedRows(all, "228 (2)", open.plan_id)).toEqual([best, tie, next, open, newest])
  expect(saved.savedRows(all, "228 (2)")).toEqual([upload])
  expect(saved.savedRows(all, "V3207-BLUE")).toEqual([blue])
})

test("chỉ ghép cùng đơn, ưu tiên hiệu suất trong cùng số phút", () => {
  const list = entries([], [blue, ...rows])
  expect(initialPair(entries([], [blue]), undefined, code)).toEqual({ chosen: undefined, other: undefined })
  expect(initialPair(list, best.plan_id, code).other?.plan).toBe(next)
  expect(initialPair(list, newest.plan_id, code).other?.plan).toBe(best)
  expect(initialPair(entries([], [blue, next]), next.plan_id, code).other).toBeUndefined()
})

test("bỏ phản hồi cũ khi đổi đơn kể cả khi máy chủ bỏ qua tín hiệu hủy", async () => {
  const late = Promise.withResolvers<PlanRow[]>(), update = vi.fn()
  const stop = saved.watchRequest(() => late.promise, update)
  stop()
  saved.watchRequest(async () => [blue], update)
  late.resolve([best])
  await late.promise
  expect(update).toHaveBeenCalledExactlyOnceWith({ value: [blue] })
})

const resolve = (over: Partial<saved.Selection> = {}) => saved.resolveCostPlan({
  rows, width: 1500, ordered: samples[0].ordered, ...over,
}, saved.planReader())

test("chọn, duyệt, đang mở, khớp đơn, rồi tốt nhất, không mượn phương án từ bản khác", async () => {
  const input = { picked: pick(newest), approved: pick(next, "C"), open: open.plan_id }
  expect(await resolve(input)).toMatchObject({ row: newest, option: "B", detail: { key: "B" }, approved: false })
  expect(await resolve({ ...input, picked: undefined })).toMatchObject({ row: next, option: "C", approved: true })
  expect(await resolve({ open: open.plan_id })).toMatchObject({ row: open, option: "A" })
  expect(await resolve()).toMatchObject({ row: next, differs: false })
  expect(await resolve({ width: 1400 })).toMatchObject({ row: best, differs: true })
  expect(await resolve({ ordered: { S: 1 } })).toMatchObject({ row: best, differs: true })
  expect(await resolve({ picked: pick(open, "A"), approved: pick(next) })).toMatchObject({ row: open, option: "A" })
})

test("đọc đơn một lần cho mỗi order_key, bỏ lựa chọn sai và không gọi phương án thiếu", async () => {
  current = { ...status, options: [status.options[0], { ...status.options[1], valid: false }] }
  const reader = saved.planReader()
  const copies = rows.map(r => ({ ...r, order_key: "test-" + r.order_key }))
  const result = await saved.resolveCostPlan({ rows: copies, width: 1400, ordered: {} }, reader)
  expect(result.row).toBe(copies[0])
  expect(await saved.resolveCostPlan({ rows: copies, width: 1500, ordered: {}, picked: pick(open), approved: pick(open) }, reader))
    .toMatchObject({ option: "A", approved: false })
  expect(fetchPlan.mock.calls.filter(([url]) => url.endsWith("/order"))).toHaveLength(2)
  expect(fetchPlan.mock.calls.some(([url]) => url.endsWith("/C"))).toBe(false)
})

test("máy chủ xóa bản duyệt sau lúc lấy danh sách", async () => {
  fetchPlan.mockImplementationOnce(async () => Response.json({ error: "Đã xóa" }, { status: 404 }))
  const result = await resolve({ rows: [open, newest], approved: pick(open) })
  expect(result).toMatchObject({ missingApproval: true, row: newest, option: "A", approved: false, rows: [newest] })
})

test("không cho chọn hay duyệt B sai và C thiếu, không bịa lý do khi chỉ A hợp lệ", async () => {
  current = { ...status, options: [status.options[0], { ...status.options[1], valid: false }] }
  const result = await resolve({ rows: [open], approved: pick(open) })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, loading: false, error: "" })
  for (const html of [renderToStaticMarkup(<Compare />), renderToStaticMarkup(<Economics header={x => x} />)]) {
    for (const key of ["B", "C"]) expect(html).toContain('disabled="" aria-pressed="false" aria-label="Chọn phương án ' + key + '"')
    expect(html).not.toMatch(/Duyệt phương án [BC]|Đã duyệt phương án [BC]|ít vải nhất|hiệu suất cao nhất/)
  }
})

test("giá nhập ở đơn thắng báo giá, dùng số lượng và rập của bản đã lưu dù đơn đang mở đã trống", async () => {
  const price = 95000
  setState({ prices: { [code]: price }, ordered: { [code]: {} } })
  const result = await resolve({ rows: [open], ordered: {} })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, loading: false, error: "" })
  const inputs = assumptions(defaults)
  const expected = calculate(scenarios(samples[0], detail("A")), 810, inputs, price / inputs.rate, true)!
  for (const html of [renderToStaticMarkup(<Economics header={x => x} />), renderToStaticMarkup(<Summary />)]) {
    expect(html).toContain("810 sản phẩm")
    expect(html).toContain(compactMoney(expected.gain))
    expect(html).toContain(compactMoney(expected.profit))
  }
})

test("duyệt còn sau tải lại, bị bỏ qua khi bản đã mất", async () => {
  let value = ""
  vi.stubGlobal("localStorage", { getItem: () => value, setItem: (_: string, data: string) => { value = data } })
  expect(approvePlan(code, pick(next))).toBe(true)
  vi.resetModules()
  const { approvedPlan } = await import("./chosen")
  const approved = approvedPlan(code)
  expect(approved).toMatchObject(pick(next))
  expect(await resolve({ approved })).toMatchObject({ row: next, option: "B", approved: true })
  const gone = await resolve({ rows: [open], approved })
  expect(gone).toMatchObject({ row: open, option: "A", approved: false, missingApproval: true })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...gone, rows: [open], loading: false, error: "" })
  expect(renderToStaticMarkup(<Summary />)).toContain("Bản đã duyệt không còn trên máy chủ")
})

test("trình duyệt chặn bộ nhớ vẫn duyệt B trong lần xem và chỉ báo một lần", async () => {
  const setItem = vi.fn(() => { throw Error("blocked") })
  vi.stubGlobal("localStorage", { setItem })
  const result = await resolve({ picked: pick(open) })
  toggleApproval(code, { ...result, read: saved.planReader(), loading: false, error: "" })
  expect(setItem).toHaveBeenCalledTimes(1)
  expect(approvedPlan(code)).toMatchObject(pick(open))
  expect(getState().toast?.text).toContain("Trình duyệt không lưu")
})

test("chọn B khi A tốt nhất, số liệu và đường dẫn của B, chi phí và bàn giao cùng đổi giả định", async () => {
  choosePlan(code, pick(open))
  const result = await resolve({ picked: chosenPlan(code), width: 1600 })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, rows: [open], loading: false, error: "" })
  const compare = renderToStaticMarkup(<Compare />)
  for (const text of ["Duyệt phương án B", "ít vải nhất", "2,717", "0,747", "1,25", "702,000", "710,000",
    "Chạy thêm một lần để so sánh.", "/options/B/export"]) expect(compare).toContain(text)
  expect(compare).not.toContain("/options/A/export")
  const cost = () => renderToStaticMarkup(<Economics header={x => x} />)
  expect(cost()).toContain("Kết quả này của đơn 810 sản phẩm, khổ 150 cm.")
  const old = cost()
  setCostInputs(code, { inputs: { ...assumptions(defaults), wage: 2300 }, fob: true, trialPrice: 2.55 })
  const changed = cost(), report = renderToStaticMarkup(<Summary />)
  expect(changed).not.toBe(old)
  for (const text of [changed.match(/cost-gain [^"]+">([^<]+)/)![1], changed.match(/text-xl font-semibold">([^<]+)/)![1],
    "710,000 m"]) expect(report).toContain(text)
  expect(report).toContain("/options/B/export")
  expect(report).not.toContain("ghép tay trừ lùi")
})
