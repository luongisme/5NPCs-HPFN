import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { Children, isValidElement, useState, type ReactNode } from "react"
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
import { NumberField } from "./ui"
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

async function reportFor(manual?: number) {
  current = { ...status, options: status.options.map(o => o.key === "C" ? { ...o, reference: true } : o) }
  const result = await resolve({ rows: [open] })
  const a = detail("A"), c = detail("C")
  a.markers.push({ ...a.markers[0], marker_id: 2, length_m: 2, spreads: [1, 1] })
  if (manual != null) c.metrics.total_m = manual
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, detail: a,
    details: { A: a, C: manual == null ? undefined : c }, loading: false, error: "" })
  return renderToStaticMarkup(<Summary />)
}

test("bàn giao nêu số vải bớt so với C và vẽ sơ đồ dùng nhiều vải nhất sau khi nhân lớp", async () => {
  const html = await reportFor(720.367)
  expect(html).toContain("Đơn 228 cần 691,580 m vải cho 810 sản phẩm, ít hơn ghép tay 28,787 m.")
  expect(html).toContain('aria-label="Phương án A, dài 2,000 m"')
  expect(html).toContain('href="#giac/order-228/chi-phi"')
  expect(html.match(/Lãi dự kiến/g)).toHaveLength(1)
  expect(html.match(/Tăng so với báo giá/g)).toHaveLength(1)
})

test("thiếu C thì câu mở đầu chỉ nêu lượng vải và số sản phẩm", async () => {
  expect(await reportFor()).toContain("Đơn 228 cần 691,580 m vải cho 810 sản phẩm.")
})

test("không nói ít hơn khi ghép tay dùng ít vải hơn", async () => {
  expect(await reportFor(690)).toContain("Đơn 228 cần 691,580 m vải cho 810 sản phẩm.")
})

test("chưa có thay đổi vẫn mở được bước đơn hàng", async () => {
  const html = await reportFor()
  expect(html).toContain("Chưa thử thay đổi nào.")
  expect(html).toContain('href="#giac/order-228/don"')
  expect(html.match(/Thử đổi khổ, số lượng hoặc chiều vải/g)).toHaveLength(1)
})

test("bảng bàn giao so một chiều với bản đang chọn theo mét trên sản phẩm", async () => {
  const one = row(11, 78, { mode: "one", total_m: 743.528 })
  const result = await resolve({ rows: [open, one] })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, loading: false, error: "" })
  const html = renderToStaticMarkup(<Summary />)
  const table = html.split("change-table")[1].split("</table>")[0]
  expect(table).toMatch(/Bản đang chọn.*691,580 m.*0,854.*Một chiều cả sơ đồ.*743,528 m.*0,918/)
  expect(table).toContain('class="text-bad">+0,064')
  expect(table).toContain('class="text-bad">+7,51 %')
  expect(html.match(/<h2[^>]*>\d\. /g)).toHaveLength(5)
})

test("không tô đậm chiều dài từng sơ đồ, vẫn tô đậm tổng vải tốt nhất", async () => {
  const result = await resolve({ rows: [open] })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, loading: false, error: "" })
  const table = renderToStaticMarkup(<Compare />)
  const lengths = table.split("Dài từng sơ đồ")[1].split("</tr>")[0]
  expect(lengths).toContain("2,717 m")
  expect(lengths).not.toContain("<strong>")
  expect(table).toContain("<strong>691,580 m</strong>")
})

test("không kết luận chưa thử khi không tải được đơn để so sánh", async () => {
  vi.spyOn(saved, "useChangeOrders").mockReturnValue({ data: new Map([["edited", undefined]]), loading: false })
  const html = await reportFor()
  expect(html).not.toContain("Chưa thử thay đổi nào.")
  expect(html).toContain("Không tải được đơn để so sánh.")
  expect(html).toContain("Thử đổi khổ, số lượng hoặc chiều vải")
})

test("lỗi tải một đơn không làm mất đơn khác và không dùng nhầm khổ", async () => {
  const received = vi.fn()
  fetchPlan.mockResolvedValueOnce(Response.json({}, { status: 404 }))
  const stop = saved.watchOrders([{ ...next, order_key: "failed" }, { ...best, order_key: "ok" }], received)
  await vi.waitFor(() => expect(received).toHaveBeenCalledTimes(2))
  expect(received).toHaveBeenCalledWith("failed", undefined)
  expect(received).toHaveBeenCalledWith("ok", expect.objectContaining({ width: 1450 }))
  stop()
})

test("đổi đơn khi khổ cũ chưa về, không đưa phản hồi muộn vào bảng mới", async () => {
  const late = Promise.withResolvers<Response>(), received = vi.fn()
  fetchPlan.mockReturnValueOnce(late.promise)
  const stop = saved.watchOrders([{ ...best, order_key: "late" }], received)
  stop()
  const finish = saved.watchOrders([{ ...next, order_key: "now" }], received)
  await vi.waitFor(() => expect(received).toHaveBeenCalledTimes(1))
  late.resolve(Response.json({ ...order, width: 1450 }))
  await new Promise(resolve => setTimeout(resolve, 0))
  expect(received).toHaveBeenCalledExactlyOnceWith("now", expect.objectContaining({ width: 1500 }))
  finish()
})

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

test("B2 bàn giao bản khác cùng đơn dùng giá thử 3 USD/m", async () => {
  const copy = "228 (3)", state = getState()
  const inputs = assumptions(defaults)
  setCostInputs(code, { inputs, fob: true, trialPrice: 3 })
  setState({ code: copy, settings: { ...state.settings, [copy]: state.settings[code] },
    work: { ...state.work, [copy]: { ...state.work[code], serverOrderName: code, planId: next.plan_id } } })
  const result = await resolve({ rows: [next] })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ ...result, read: saved.planReader(), loading: false, error: "" })
  const expected = calculate(scenarios(samples[0], detail("A")), 810, inputs, 3, true)!
  for (const html of [renderToStaticMarkup(<Economics header={x => x} />), renderToStaticMarkup(<Summary />)]) {
    expect(html).toContain(compactMoney(expected.profit))
    expect(html).toContain(compactMoney(expected.gain))
  }
})

test("B2 số thực tế còn khi mở lại bước 4, riêng từng lượt và phương án", async () => {
  const result = await resolve({ rows: [newest] })
  const mock = vi.spyOn(saved, "useCostPlan")
  const show = (row: PlanRow, option: Key) => mock.mockReturnValue({
    ...result, row, option, detail: detail(option), read: saved.planReader(), loading: false, error: "",
  })
  show(newest, "A")
  function Enter() {
    const [step, advance] = useState(0)
    const page = Economics({ header: x => x })
    const controls = fields(page)
    if (!step) controls.find(c => c.children === "Nhập thực tế")!.onClick!()
    if (step === 1) controls.find(c => c.label === "Sản phẩm đạt")!.onChange!(800)
    if (step < 2) advance(step + 1)
    return page
  }
  expect(renderToStaticMarkup(<Enter />)).toContain("Đã nhập")
  show(next, "A")
  expect(renderToStaticMarkup(<Economics header={x => x} />)).toContain("Chưa nhập")
  show(newest, "B")
  expect(renderToStaticMarkup(<Economics header={x => x} />)).toContain("Chưa nhập")
  show(newest, "A")
  expect(renderToStaticMarkup(<Economics header={x => x} />)).toContain("Đã nhập")
})

test.each([false, true])("A2 thanh bước dùng lượt đang hiển thị, lựa chọn hết hạn %s", async stale => {
  const { Steps } = await import("../../App")
  const chosen = await import("./chosen")
  const copy = "Lot", state = getState()
  setState({ code: copy, settings: { ...state.settings, [copy]: state.settings[code] },
    work: { ...state.work, [copy]: { ...state.work[code], serverOrderName: code } } })
  vi.stubGlobal("location", { hash: "#giac/order-Lot/ca-ma/so-sanh" })
  const picked = stale ? pick(best) : undefined
  choosePlan(copy, picked)
  const result = await resolve({ rows: [next], picked })
  const clear = chosen.showPlan(copy, result.row?.plan_id)
  try {
    const nav = renderToStaticMarkup(<Steps />)
    for (const step of ["so-sanh", "chi-phi", "ban-giao"]) expect(nav).toContain("#giac/" + next.plan_id + "-1/ca-ma/" + step)
    expect(chosenPlan(copy)).toEqual(picked)
  } finally {
    clear()
    choosePlan(copy, undefined)
  }
  expect(renderToStaticMarkup(<Steps />)).not.toContain(next.plan_id)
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

test("C hợp lệ không phải ghép tay khi không có reference", async () => {
  current = { ...status, options: status.options.map(o => o.key === "C" ? { ...o, name: "Phương án khác" } : o) }
  const result = await resolve({ rows: [open] })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ read: saved.planReader(), ...result, loading: false, error: "" })
  expect(renderToStaticMarkup(<Summary />)).not.toMatch(/ghép tay/i)
  expect(renderToStaticMarkup(<Compare />)).toContain("Phương án khác")
})

// Chạy các thao tác liên tiếp trên cùng trạng thái React trong bộ kiểm thử không có DOM.
function fields(node: ReactNode): { children?: ReactNode; label?: string; onClick?: () => void; onChange?: (n: number) => void }[] {
  return Children.toArray(node).flatMap(child => {
    if (!isValidElement<{ children?: ReactNode }>(child)) return []
    return [child.props, ...fields(child.props.children)]
  })
}

test("số thực tế tách theo lượt 810 và 245 sản phẩm và từng phương án", async () => {
  const result = await resolve({ rows: [open, next] })
  const mock = vi.spyOn(saved, "useCostPlan")
  const seen: ReactNode[] = []
  function SwitchRuns() {
    const [step, advance] = useState(0)
    const row = step === 3 ? next : open, key = step === 4 ? "B" : "A"
    const source = row === next ? { ...order, order: [{ size: "S", quantity: 245 }] } : order
    mock.mockReturnValue({ ...result, row, order: source, detail: detail(key), option: key, read: saved.planReader(), loading: false, error: "" })
    const page = Economics({ header: x => x })
    const controls = fields(page)
    if (!step) controls.find(c => c.children === "Nhập thực tế")!.onClick!()
    if (step === 1) controls.find(c => c.label === "Sản phẩm đạt")!.onChange!(800)
    if (step >= 2) seen.push(controls.find(c => c.children === "Đã nhập" || c.children === "Chưa nhập")?.children)
    if (step < 5) advance(step + 1)
    return page
  }
  renderToStaticMarkup(<SwitchRuns />)
  expect(seen).toEqual(["Đã nhập", "Chưa nhập", "Chưa nhập", "Đã nhập"])
})

test.each(["40x", "1,2,3", "-5", "", "0"])("ô số khi rời ô hoặc Enter với '%s'", text => {
  for (const enter of [false, true]) {
    const onClear = vi.fn(), onChange = vi.fn()
    function Edit() {
      const [step, advance] = useState(0)
      const field = NumberField({ label: "Lớp", unit: "lớp", value: 35, max: 80, onClear, onChange })
      const input = field.props.children.props
      if (!step) input.onChange({ target: { value: text } })
      if (step === 1) {
        if (enter) input.onKeyDown({ key: "Enter" })
        else input.onBlur()
      }
      if (step < 2) advance(step + 1)
      return field
    }
    expect(renderToStaticMarkup(<Edit />)).toContain('value="35"')
    expect(onClear).toHaveBeenCalledTimes(text === "" || text === "0" ? 1 : 0)
    expect(onChange).not.toHaveBeenCalled()
  }
})

test("liên kết của bản khôi phục giữ lần chạy qua các bước 3 tới 5", async () => {
  const result = await resolve({ rows: [open] })
  const copy = "228 (2)", state = getState()
  setState({ code: copy, settings: { ...state.settings, [copy]: state.settings[code] } })
  vi.spyOn(saved, "useCostPlan").mockReturnValue({ ...result, read: saved.planReader(), loading: false, error: "" })
  const prefix = "#giac/" + open.plan_id + "-1/"
  expect(renderToStaticMarkup(<Compare />)).toContain(prefix + "chi-phi")
  expect(renderToStaticMarkup(<Economics header={x => x} />)).toContain(prefix + "ban-giao")
  const summary = renderToStaticMarkup(<Summary />)
  expect(summary).toContain(prefix + "so-sanh")
  expect(summary).toContain(prefix + "chi-phi")
})

test.each([false, true])("bản duyệt còn trong danh sách máy chủ khi đang chạy, có bản khác %s", async other => {
  const rows = other ? [next] : []
  const running = { ...open, state: "running" as const }
  const result = await resolve({ rows, all: [...rows, running], approved: pick(open) })
  expect(result.missingApproval).toBe(false)
})

test.each([
  ["3", "ArrowUp", 3.01], ["3,25", "ArrowDown", 3.24], ["8", "ArrowUp", 8], ["0", "ArrowDown", 0.01],
] as const)("E mũi tên từ số đang nhập %s %s", (text, key, expected) => {
  const change = vi.fn()
  function Edit() {
    const [step, advance] = useState(0)
    const field = NumberField({ label: "Giá", unit: "USD/m", value: 2.6, min: 0.01, max: 8, step: 0.01, onChange: change })
    const input = field.props.children.props
    if (!step) input.onChange({ target: { value: text } })
    if (step === 1) input.onKeyDown({ key, preventDefault: vi.fn() })
    if (step < 2) advance(step + 1)
    return field
  }
  renderToStaticMarkup(<Edit />)
  expect(change).toHaveBeenCalledExactlyOnceWith(expected)
})

test.each([["6", "4", "40", "40x"], ["6", "40", "40x"]])("E ô trực tiếp giữ 6 sau khi gõ sai vượt trần %s %s", (...keys) => {
  const changes: number[] = []
  function Edit() {
    const [step, advance] = useState(0)
    const [value, setValue] = useState(5)
    const field = NumberField({ label: "Bàn", unit: "m", live: true, value, min: 0.001, max: 8,
      onChange: n => { changes.push(n); setValue(n) } })
    const input = field.props.children[0].props.children.props
    if (step < keys.length) input.onChange({ target: { value: keys[step] } })
    if (step === keys.length) input.onBlur()
    if (step <= keys.length) advance(step + 1)
    return field
  }
  const html = renderToStaticMarkup(<Edit />)
  expect(changes).toContain(8)
  expect(changes.at(-1)).toBe(6)
  expect(html).toContain('value="6"')
})
