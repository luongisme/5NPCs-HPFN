import { afterEach, expect, test, vi } from "vitest"
import { Children, createElement, isValidElement, type ReactNode } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { choosePlan } from "../marker/chosen"
import Preview from "./Preview"

vi.mock("../marker/chosen", async importOriginal => ({
  ...await importOriginal<typeof import("../marker/chosen")>(), choosePlan: vi.fn(),
}))
import NpcBot, { botSource, openBotPage, PlanError, TopicMenu, planActions, reasons } from "./NpcBot"
import { Answer, Conversation, pauseFollowing, scrollTarget } from "./Conversation"
import { RunningItems, Completed, runSummary } from "./Result"
import {
  orderPlan, acceptReply, ask, buildTrial, changedFields, chatTurn, createDraft, editSettings, expectedMinutes, firstPlan, followUpSettings, metresToMm, poll,
  nextChatChoice, plans, topicAnswer, topics, selectionSource, editTarget, variant, type Explanation,
  moneyQuestion, editQuestion, pendingAfterReply, runTarget, type Choice, type Waste, type Tab,
  pollProgress, progressClock, readSettings, refreshSelection, revise, run, upload, type Draft, type Plan, type Progress, type Settings,
} from "./api"

// GET /api/final/plans?sort=new, máy cục bộ cổng 8095, 26/12/2026. Đã thay tên.
const current: Settings = { mode: "one", limits: { max_plies: 60, max_sets: 4, table_len: 5000 } }
const running: Plan = {
  plan_id: "431f499b287fb3bc", name: "Mẫu", order_name: null, mode: current.mode, state: "running",
}
const source = { plan_id: running.plan_id, order_id: null }

test("history can choose the same plan twice and supersede a slow automatic selection", async () => {
  const plan: Plan = { ...running, state: "done", plan_id: "history" }
  const target = { plan, list: [plan] }
  const first = nextChatChoice(undefined, target), again = nextChatChoice(first, target)
  expect(again.counter).toBe(first.counter + 1)
  const current = () => ({ selected: running, inConversation: true })
  const slow = Promise.withResolvers<Response>(), controller = new AbortController()
  vi.stubGlobal("fetch", vi.fn().mockReturnValue(slow.promise))
  const automatic = botSource(controller.signal, undefined, current)
  controller.abort()
  for (const choice of [first, again]) {
    const result = await botSource(new AbortController().signal, choice.target, current)
    expect(result?.selection).toEqual(plan)
    expect(result?.list).toEqual([plan])
  }
  slow.resolve(Response.json([running]))
  await expect(automatic).rejects.toThrow("Không kết nối được với máy chủ.")
})

test("reopening an order replaces an uploaded conversation with its best finished plan or its own data", async () => {
  const code = "9968", signal = new AbortController().signal
  const current = () => ({ selected: { order_id: "old", name: "old", uploaded: true }, inConversation: true })
  const best: Plan = { ...running, order_name: code, state: "done", plan_id: "best", best: "A", total_m: 8 }
  const order = [{ size: "S", quantity: 42 }]
  const fetch = vi.fn()
    .mockResolvedValueOnce(Response.json([{ ...running, order_name: code, best: "A", total_m: 1 },
      { ...best, plan_id: "long", total_m: 20 }, best]))
    .mockResolvedValueOnce(Response.json([running]))
    .mockResolvedValueOnce(Response.json({ order_id: "ready", width: 1390, order, warnings: ["Cảnh báo"] }))
  vi.stubGlobal("fetch", fetch)
  expect((await botSource(signal, { code }, current))?.selection).toEqual(best)
  expect(await botSource(signal, { code }, current)).toMatchObject({
    selection: { order_id: "ready", name: code, data: { width: 1390, order } }, warnings: ["Cảnh báo"],
  })
  expect(fetch.mock.calls[2][0]).toBe("/api/final/orders")
})

test.each([true, false])("variant gửi đúng thay đổi đã xem, chỉ khổ %s", async widthOnly => {
  const order_id = "0123456789abcdef"
  const change = { order_id, width: 1450, order: widthOnly ? null : [{ size: "XS", quantity: 2 }] }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ order_id: "fedcba9876543210" }))
  vi.stubGlobal("fetch", fetch)
  await variant(change)
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe("/api/final/orders/" + order_id + "/variant")
  expect(init.method).toBe("POST")
  expect(JSON.parse(init.body)).toEqual({ width: change.width, order: change.order })
})

test("tên đơn chỉ gửi khi lập kế hoạch từ đơn", async () => {
  const fetch = vi.fn().mockImplementation(async () => Response.json({ run_id: "r" }))
  vi.stubGlobal("fetch", fetch)
  const trial = buildTrial(previewDraft(), "one")!
  await run(source, trial, "Cũ")
  await run({ plan_id: null, order_id: "0123456789abcdef" }, trial, "Mới.json")
  expect(JSON.parse(fetch.mock.calls[0][1].body)).not.toHaveProperty("order_name")
  expect(JSON.parse(fetch.mock.calls[1][1].body).order_name).toBe("Mới.json")
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test.each([["5,5", 5500], ["5.5", 5500], ["5,025", 5025], ["", null]] as const)(
  "đổi %s mét sang mm", (value, mm) => expect(metresToMm(value)).toBe(mm))

test("không coi số sai là tự động", () => {
  expect(metresToMm("5,2.3")).toBeNaN()
  expect(readSettings({ ...editSettings(current), max_sets: "2.5" }, "one")).toBeNull()
})

test("chỉ đánh dấu giới hạn thay đổi", () => {
  const next = readSettings({ ...editSettings(current), max_plies: "", table_len: "", max_sets: "" }, "set")!
  expect(next.limits).toEqual({ max_plies: 80, table_len: 8000, max_sets: null })
  expect(changedFields(current, next)).toEqual(["table_len", "max_plies", "max_sets"])
})

test.each([null, 9000])("giới hạn %s của đơn mới hay kế hoạch cũ chỉ chạy một lượt ở mức tối đa", table_len => {
  const old: Settings = { mode: "one", limits: { max_plies: table_len && 100, max_sets: 4, table_len } }
  const full = { mode: "one", limits: { max_plies: 80, max_sets: 4, table_len: 8000 } }
  const draft = createDraft({ intent: "set", current: old, base: old, notes: [], scenarios: [] })
  expect(buildTrial(draft, "one")).toMatchObject({ base: full, scenarios: [] })
  expect(draft.current).toEqual(old)
  const twice = createDraft({ intent: "find", current: old, base: old, notes: [], scenarios: [6000, 8000, 6000].map((mm, i) => ({ id: "S" + i, label: "", warning: null, settings: { ...full, mode: "one" as const, limits: { ...full.limits, table_len: mm } } })) })
  const trial = buildTrial(twice, "one")!
  expect(trial.scenarios.map(s => s.id)).toEqual(["S0"])
  expect(expectedMinutes(trial)).toBe(2)
  // Phương án trùng thiết lập chung không biến câu hỏi thành so sánh với số cũ.
  const seven: Settings = { mode: "one", limits: { max_plies: null, max_sets: 4, table_len: 7000 } }, six = { ...seven, limits: { ...seven.limits, table_len: 6000 } }
  const collapsed = createDraft({ intent: "compare", current: seven, base: six, notes: [], scenarios: [{ id: "S1", label: "", warning: null, settings: { ...six, limits: { ...six.limits, max_plies: 80 } } }] })
  expect(buildTrial(collapsed, "one")).toMatchObject({ base: { limits: { table_len: 6000, max_plies: 80 } }, scenarios: [] })
  const find = createDraft({ intent: "find", current: old, base: old, notes: [], scenarios: [{ id: "S1", label: "", warning: null, settings: { ...old, mode: "set" } }] })
  expect(buildTrial(find, "one")).toMatchObject({ base: full, scenarios: [{ id: "S1", settings: { ...full, mode: "set" } }] })
})

test("ưu tiên hướng đã chọn, tự động lấy hướng của nguồn", () => {
  const edits = editSettings(current)
  expect(readSettings(edits, "free")).toEqual(current)
  expect(readSettings({ ...edits, mode: "" }, "free")?.mode).toBe("free")
})

function previewDraft() {
  const base = { ...current, limits: { ...current.limits, table_len: 4000 } }
  const settings: Settings[] = [
    { ...base, mode: "set" }, { ...current, limits: { ...current.limits, max_sets: 6 } },
    { ...base, limits: { ...base.limits, max_sets: 6 } },
  ]
  return createDraft({ intent: "find", current, base, notes: [], scenarios: settings.map((settings, i) => ({
    id: "S" + (i + 1), label: "Nhãn cũ", settings, warning: i === 0 ? "Kiểm tra chiều vải." : null,
  })) })
}

function preview(draft: Draft) {
  return renderToStaticMarkup(createElement(Preview, {
    draft, sourceMode: "one", busy: false, error: "", onRun: vi.fn(), onChange: vi.fn(),
  }))
}

const nextSettings: Settings = { mode: "one", limits: { table_len: 6000, max_plies: 60, max_sets: 6 } }
const directDraft = () => createDraft({ intent: "set", current, base: nextSettings, scenarios: [], notes: [] })

test("đổi trực tiếp hoặc tắt hết phương án so sánh với thiết lập hiện tại", () => {
  const draft = directDraft()
  const expected = { request_id: draft.request_id, minutes: 1, base: current, scenarios: [{ id: "S1", settings: nextSettings }] }
  expect(buildTrial(draft, "one")).toEqual(expected)
  draft.scenarios = previewDraft().scenarios.map(s => ({ ...s, enabled: false }))
  draft.scenarios[0].settings.max_sets = "0"
  expect(buildTrial(draft, "one")).toEqual(expected)
  expect(preview(draft)).toMatch(/So với thiết lập hiện tại:.*Dự kiến <strong>2 phút/)
  draft.scenarios[1].enabled = true
  expect(buildTrial(draft, "one")).toEqual({ ...expected, base: nextSettings,
    scenarios: [{ id: "S2", settings: { ...current, limits: { ...current.limits, max_sets: 6 } } }] })
  expect(preview(draft)).not.toContain("So với thiết lập hiện tại")
})

test("so sánh giá trị đã đọc, kể cả hướng tự động và giới hạn bỏ trống", () => {
  const draft = directDraft()
  draft.base = { ...editSettings(current), table_len: "5,000", mode: "" }
  expect(buildTrial(draft, "one")).toMatchObject({ base: current, scenarios: [] })
  expect(preview(draft)).not.toContain("So với thiết lập hiện tại")
  expect(preview(draft)).toContain("Dự kiến <strong>1 phút")
  expect(buildTrial(draft, "free")?.scenarios).toEqual([{ id: "S1", settings: { ...current, mode: "free" } }])
  draft.base.max_sets = ""
  expect(buildTrial(draft, "one")?.scenarios[0].settings.limits.max_sets).toBeNull()
  draft.base.max_sets = "0"
  expect(buildTrial(draft, "one")).toBeNull()
  expect(preview(draft)).not.toContain("Dự kiến")
})

function confirm(node: ReactNode) {
  Children.forEach(node, child => {
    if (!isValidElement<{ children: ReactNode, onClick: () => void }>(child)) return
    if (child.type === "button" && child.props.children === "Chạy thử") child.props.onClick()
    else confirm(child.props.children)
  })
}

test("Chạy thử gửi đúng hai thiết lập và thời gian trên thẻ", async () => {
  const draft = directDraft()
  const fetch = vi.fn().mockResolvedValue(Response.json({ run_id: "r" }))
  vi.stubGlobal("fetch", fetch)
  const onRun = vi.fn()
  const card = Preview({ draft, sourceMode: "one", busy: false, error: "", onChange: vi.fn(), onRun })
  const html = renderToStaticMarkup(card)
  expect(onRun).not.toHaveBeenCalled()
  confirm(card)
  expect(onRun).toHaveBeenCalledTimes(1)
  await run(source, onRun.mock.calls[0][0])
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe("/api/ai/run")
  const body = JSON.parse(init.body)
  expect(body).toEqual({ ...source, request_id: draft.request_id, minutes: 1, base: current,
    scenarios: [{ id: "S1", settings: nextSettings }] })
  expect(html).toContain("So với thiết lập hiện tại: Bàn cắt 5 m, 4 bộ, 60 lớp, Một chiều cả sơ đồ")
  expect(html).toMatch(/Bàn cắt 5 m → 6 m.*Số bộ 4 → 6.*Giữ nguyên: 60 lớp, Một chiều cả sơ đồ/)
  expect(html).toMatch(/selected="">1 phút.*Dự kiến <strong>2 phút/)
  expect(preview({ ...draft, minutes: 3 })).toContain("Dự kiến <strong>6 phút")
})

const goal = { kind: "total", value: 750 } as const
test("vải một chiều khóa cả thiết lập chung và từng bước, kể cả sau khi sửa", () => {
  const draft = createDraft({ intent: "goal", goal, one_way: true, current, base: current, notes: [],
    scenarios: ["S1", "S2"].map((id, i) => ({ id, label: "", settings: { ...nextSettings, limits: { ...nextSettings.limits, max_sets: 7 + i } }, warning: null })) })
  const edited = editTarget(draft, "base", { ...draft.base, table_len: "5,5" })
  expect(edited.one_way).toBe(true)
  expect(buildTrial(edited, "free")?.scenarios).toHaveLength(2)
  for (const target of ["base", "S1", "S2"]) {
    for (const mode of ["set", "free", ""] as const) {
      expect(buildTrial(editTarget(edited, target, { ...draft.base, mode }), "free")).toBeNull()
    }
  }
  // Open every editor by making a limit invalid.
  for (const settings of [edited.base, ...edited.scenarios.map(s => s.settings)]) settings.max_sets = "0"
  const menus = preview(edited).match(/<select[^>]*>.*?<\/select>/g)!
  expect(menus).toHaveLength(4)
  for (const menu of menus.slice(0, 3)) {
    expect(menu.match(/<option/g)).toHaveLength(1)
    expect(menu).toContain("Một chiều cả sơ đồ")
  }
})

test("vải nhung không chạy mốc tự do khi chỉ đổi thiết lập chung", () => {
  const draft = createDraft({ intent: "set", one_way: true, current: { ...current, mode: "free" },
    base: nextSettings, notes: [], scenarios: [] })
  expect(buildTrial(draft, "free")).toMatchObject({ base: nextSettings, scenarios: [] })
  expect(followUpSettings({ ...draft, sent: true }, "free")).toEqual(nextSettings)
})

const goalDraft = () => chatTurn("Dưới 750 m", {
  intent: "goal", message: "Mục tiêu: tổng lượng vải không quá 750 m.", goal, current, base: nextSettings, notes: [],
  scenarios: [6500, 7000, 7500, 8000].map((table_len, i) => ({
    id: "S" + (i + 1), label: "", warning: null,
    settings: { ...nextSettings, limits: { ...nextSettings.limits, table_len } },
  })),
}).draft!

test("mục tiêu chỉ khởi động các lượt đã xác nhận trên thẻ, theo đúng thứ tự", async () => {
  const { createRuns } = await import(new URL("../../../../ai/runs.mjs", import.meta.url).href)
  const starts: unknown[] = []
  const engine = async (_: string, body?: object) => {
    if (body) {
      starts.push(body)
      return { plan_id: String(starts.length).padStart(16, "0") }
    }
    return { state: "done", elapsed_s: 4, queue_place: 0, step: "", best: "A",
      options: [{ key: "A", valid: true, total_m: 760, efficiency: 80, spreads: 3, markers: 2 }] }
  }
  const runs = createRuns(engine, 1, new AbortController().signal)
  const draft = goalDraft()
  expect(preview(draft)).toContain("Nhiều nhất 5 phút, dừng sớm khi đạt")
  draft.scenarios[1].enabled = false
  const edited = editTarget(draft, "S3", { ...draft.scenarios[2].settings, table_len: "7,2" })
  const over = editTarget(draft, "S3", { ...draft.scenarios[2].settings, table_len: "8,5" })
  expect(buildTrial(over, "one")).toBeNull()
  expect(preview(over)).toContain("Nhập chiều dài lớn hơn 0, tối đa 8 m.")
  const onRun = vi.fn()
  const card = Preview({ draft: edited, sourceMode: "one", busy: false, error: "", onChange: vi.fn(), onRun })
  const html = renderToStaticMarkup(card)
  expect(html).toMatch(/Mục tiêu: tổng lượng vải không quá 750 m.*Bàn cắt 5 m → 6 m.*Số bộ 4 → 6/)
  expect(html).toMatch(/checked=""[^>]*>.*6 m → 6,5 m.*type="checkbox"[^>]*>.*6 m → 7 m.*6 m → 7,2 m.*6 m → 8 m/)
  expect(html.match(/checked=""/g)).toHaveLength(3)
  expect(html).toContain("Nhiều nhất 4 phút, dừng sớm khi đạt")
  expect(starts).toEqual([])
  expect(onRun).not.toHaveBeenCalled()
  confirm(card)
  expect(onRun).toHaveBeenCalledTimes(1)
  const trial = onRun.mock.calls[0][0]
  expect(trial.goal).toEqual(goal)
  expect(trial.base).toEqual(nextSettings)
  expect(trial.scenarios.map((s: { id: string }) => s.id)).toEqual(["S1", "S3", "S4"])
  const { run_id } = await runs.submit({ ...source, ...trial })
  await vi.waitFor(() => expect(runs.get(run_id).state).toBe("done"))
  expect(starts).toEqual([6000, 6500, 7200, 8000].map(table_len => ({
    mode: "one", limits: { max_plies: 60, max_sets: 6, table_len }, max_minutes: 1,
  })))
  expect(readSettings(edited.base, "one")).toEqual(nextSettings)
})

test("tắt hết các bước không được chuyển mục tiêu thành thay đổi trực tiếp", () => {
  const draft = goalDraft()
  draft.scenarios.forEach(s => { s.enabled = false })
  expect(buildTrial(draft, "one")).toBeNull()
  expect(preview(draft)).toMatch(/disabled="">Chạy thử/)
  const earlier = chatTurn("?", { intent: "clarify", message: "?" }, draft).draft!
  expect(earlier.request_id).toBe(draft.request_id)
  expect(preview(earlier)).toMatch(/Mục tiêu:.*Đây là đề xuất trước.*Chạy đề xuất trước/)
})

test("hỏi sau mục tiêu dùng mốc trước khi thử và không gửi số liệu kế hoạch", async () => {
  const draft = goalDraft()
  expect(followUpSettings(draft, "one")).toEqual(nextSettings)
  const before = followUpSettings({ ...draft, sent: true }, "one")
  expect(before).toEqual(current)
  const fetch = vi.fn().mockResolvedValue(Response.json({ intent: "clarify", message: "?" }))
  vi.stubGlobal("fetch", fetch)
  const exchange = chatTurn("Dưới 20 m", { intent: "clarify",
    message: "Mục tiêu này khác xa kế hoạch đang chọn (767,81 m). Bạn kiểm tra lại số giúp mình nhé." }).exchange
  await ask(source, "Bàn dài thêm 2 m", before, [exchange])
  expect(JSON.parse(fetch.mock.calls[0][1].body).draft).toEqual(current)
  expect(fetch.mock.calls[0][1].body).not.toContain("767,81")
  expect(exchange.bot).toContain("767,81")
})

test("mục tiêu chỉ đánh dấu hàng đạt, bỏ qua hàng không chạy, vẫn tính tiền", () => {
  const item = { id: "base", plan_id: running.plan_id, label: "Gốc", state: "done", elapsed_s: 42, queue_place: 0,
    error: null, total_m: 751, delta_m: 0, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" } as const
  const result: Progress = { state: "done", goal, best: "S1", reached_id: "S1", conclusion: "Xong.",
    items: [item, { ...item, id: "S1", label: "Bàn khác", total_m: 750 },
      { ...item, id: "S2", label: "Bỏ qua", state: "skipped", total_m: null }] }
  const render = () => renderToStaticMarkup(createElement(Completed, { result, goTo: vi.fn() }))
  expect(render()).toMatch(/Bàn khác.*Đạt mục tiêu.*chưa rõ.*Tính ra tiền/)
  expect(render().split("<table")[1].split("</table>")[0]).not.toContain("Bỏ qua")
  expect(render()).toContain("Không cần chạy: Bỏ qua.")
  result.reached_id = null
  expect(render()).not.toMatch(/Đạt mục tiêu|Tốt nhất/)
  const items = result.items.map(it => ({ ...it, seconds: 20, percent: 100 }))
  const progress = renderToStaticMarkup(createElement(RunningItems, { goal, items: [items[0],
    { ...items[1], state: "running", percent: 80 }, { ...items[2], state: "waiting" }] }))
  expect(progress).toMatch(/Chờ tới lượt.*aria-valuenow="33"/)
  expect(renderToStaticMarkup(createElement(RunningItems, { goal, items }))).toMatch(/Không cần chạy.*aria-valuenow="100"/)
})

test("hỏi tiếp dùng thiết lập mới dù lượt chạy lấy thiết lập cũ làm mốc", async () => {
  const draft = directDraft()
  const trial = buildTrial(draft, "one")!
  const fetch = vi.fn().mockResolvedValue(Response.json({ intent: "clarify", message: "Bao nhiêu?" }))
  vi.stubGlobal("fetch", fetch)
  const sent = { ...draft, sent: true }
  await ask(source, "Thêm một mét", readSettings(sent.base, "one"), [])
  const next = JSON.parse(fetch.mock.calls[0][1].body).draft
  expect(next).toEqual(nextSettings)
  expect(next).toEqual(trial.scenarios[0]?.settings)
  expect(next).not.toEqual(trial.base)
})

test("tính cả lượt gốc, bỏ qua lượt đã tắt", () => {
  const draft = previewDraft()
  draft.minutes = 2
  draft.scenarios[1].enabled = false
  expect(expectedMinutes(buildTrial(draft, "one")!)).toBe(6)
  expect(preview(draft)).toContain("Dự kiến <strong>6 phút")
})

test("thiết lập chung và ba phương án thu gọn trước các nút chạy", () => {
  const html = preview(previewDraft())
  expect(html).toContain("Thiết lập chung")
  expect(html).not.toMatch(/Phương án gốc|5,000|inputMode/i)
  expect(html.match(/aria-expanded="false"/g)).toHaveLength(4)
  expect(html.match(/>Sửa</g)).toHaveLength(4)
  expect(html).toContain('aria-label="Sửa Thiết lập chung"')
  expect(html).toContain('aria-label="Sửa S1"')
  expect(html.match(/type="checkbox"/g)).toHaveLength(3)
  expect(html).toMatch(/<strong[^>]*>Bàn cắt 5 m → 4 m<\/strong>.*Giữ nguyên: 4 bộ, 60 lớp, Một chiều cả sơ đồ/)
  expect(html).toContain("Một chiều cả sơ đồ → Một chiều theo bó")
  expect(html).toContain("Kiểm tra chiều vải.")
  expect(html).toMatch(/Số bộ 4 → 6.*Thời gian mỗi lượt.*4 phút.*Bỏ qua.*Chạy thử/)
})

test("tóm tắt đúng thiết lập đã sửa, giữ cả giới hạn tự động", () => {
  const draft = previewDraft()
  draft.base = { ...draft.base, table_len: "6", max_sets: "6" }
  expect(preview(draft)).toMatch(/Bàn cắt 5 m → 6 m.*Số bộ 4 → 6.*Giữ nguyên: 60 lớp, Một chiều cả sơ đồ/)
  draft.current = { ...current, limits: { ...current.limits, max_plies: null, max_sets: null } }
  draft.base.max_plies = ""
  draft.base.max_sets = ""
  expect(preview(draft)).toContain("Giữ nguyên: Số bộ tự động, Một chiều cả sơ đồ")
  expect(preview(draft)).toContain("Số lớp Tự động → 80")
})

test("nhãn theo cả hai phía sau khi sửa, bỏ số không thừa", () => {
  const draft = previewDraft()
  draft.scenarios[1].settings.table_len = "5,500"
  draft.scenarios[1].settings.mode = "free"
  draft.base.table_len = "3,25"
  const html = preview(draft)
  expect(html).toContain("Bàn cắt 3,25 m → 5,5 m")
  expect(html).toContain("Hai chiều")
  expect(html).not.toMatch(/Nhãn cũ|5,500/)
})

test("cảnh báo theo hướng mới khi sửa và mất đi khi chọn lại hướng chung", () => {
  const draft = previewDraft()
  draft.scenarios[0].settings.mode = "one"
  draft.scenarios[1].settings.mode = "free"
  const html = preview(draft)
  expect(html).not.toContain("Kiểm tra chiều vải.")
  expect(html).toContain("Chỉ dùng cho vải không có tuyết, không có chiều.")
})

test.each(["base", "S1"])("giữ ô sai %s mở và chặn chạy", id => {
  const draft = previewDraft()
  const edits = id === "base" ? draft.base : draft.scenarios[0].settings
  edits.max_sets = "0"
  const html = preview(draft)
  expect(html.match(/aria-expanded="true"/g)).toHaveLength(1)
  expect(html).toContain('aria-invalid="true"')
  expect(html).toMatch(/<button[^>]*disabled[^>]*>Chạy thử/)
})

test("đo từ lần đầu thấy từng lượt chạy, bỏ thời gian chờ", () => {
  const clock = progressClock(2)
  const base = { id: "base", state: "running" as const, elapsed_s: 90 }
  const other = { ...base, id: "S1", elapsed_s: 120 }
  expect(clock(base, 10000).percent).toBe(0)
  expect(clock({ ...other, state: "queued" }, 10000).percent).toBe(0)
  expect(clock(other, 40000).seconds).toBe(0)
  expect(clock(base, 70000)).toEqual({ seconds: 60, percent: 50 })
  expect(clock(other, 70000)).toEqual({ seconds: 30, percent: 25 })
  expect(clock(base, 200000).percent).toBe(100)
  expect(progressClock(1)(base, 200000).seconds).toBe(0)
})

test.each(["done", "failed", "stopped"] as const)("thanh đầy khi %s", state => {
  expect(progressClock(3)({ id: "base", state }, 0).percent).toBe(100)
})

test("mỗi lượt một dòng, tiến độ chung tính cả lượt chờ và đã xong", () => {
  const item = { id: "base", label: "Giữ nguyên thiết lập", state: "running" as const,
    seconds: 15, percent: 25, error: null, queue_place: 0 }
  const html = renderToStaticMarkup(createElement(RunningItems, { items: [
    item, { ...item, id: "S1", label: "Số bộ 4 → 6", state: "queued", percent: 0, queue_place: 1 },
    { ...item, id: "S2", label: "Bàn cắt", state: "done", percent: 100 },
  ] }))
  expect(html.match(/<li>/g)).toHaveLength(3)
  expect(html.match(/role="progressbar"/g)).toHaveLength(1)
  expect(html).toContain('aria-valuenow="42"')
  expect(html).toMatch(/Đang chờ, vị trí 1.*Đã xong/)
  expect(html).toContain("Đang chạy: Giữ nguyên thiết lập")
  expect(html).toContain("15 giây")
})

test("mỗi lần sửa tạo một mã mới và cho phép chạy lại", () => {
  const draft = revise({ current, base: editSettings(current), scenarios: [], notes: [], minutes: 1 })
  const edited = revise({ ...draft, sent: true, minutes: 3 })
  expect(edited.request_id).not.toBe(draft.request_id)
  expect(edited.sent).toBe(false)
  expect(edited.minutes).toBe(3)
})

test.each([["failed", "Thất bại"], ["stopped", "Đã dừng"]] as const)("tiến độ %s giữ lý do kết thúc", (state, label) => {
  const html = renderToStaticMarkup(createElement(RunningItems, { items: [
    { id: "base", label: "Giữ nguyên thiết lập", state, seconds: 0, percent: 100, error: "Đang bận.", queue_place: 0 },
  ] }))
  expect(html).toContain(label + " · Đang bận.")
  expect(html).toContain('aria-valuenow="100"')
})

test("giữ thứ tự mới nhất, bỏ qua cả kế hoạch đang chạy và đang chờ", () => {
  const busy: Plan[] = [running, { ...running, state: "queued" }]
  const newest: Plan = { ...running, state: "done", plan_id: "newest" }
  expect(firstPlan([...busy, newest, { ...newest, plan_id: "older" }])).toBe(newest)
  expect(firstPlan(busy)).toBeUndefined()
  expect(firstPlan([])).toBeUndefined()
})

test("danh sách trả về muộn không thay đơn vừa tải lên", () => {
  const uploaded = { order_id: "0123456789abcdef", name: "Đơn mới" }
  const finished: Plan = { ...running, state: "done" }
  expect(refreshSelection(uploaded, [finished])).toEqual(uploaded)
  expect(refreshSelection(undefined, [finished])).toEqual(finished)
})

test("giữ kế hoạch đã chọn khi có kế hoạch mới hơn, bỏ chọn khi chạy tiếp", () => {
  const selected: Plan = { ...running, state: "stopped" }
  const newest: Plan = { ...running, plan_id: "new", state: "done" }
  expect(refreshSelection(selected, [newest, selected])).toEqual(selected)
  expect(refreshSelection(selected, [newest, running])).toEqual(newest)
})

test("kế hoạch có cả hai mã vẫn được cập nhật như kế hoạch", () => {
  const order = { order_id: "0123456789abcdef", name: "Đơn" }
  const row = { ...running, ...order, state: "done" as const }
  const fresh = { ...row, name: "Mới" }
  expect(refreshSelection(row, [fresh])).toBe(fresh)
  expect(refreshSelection(row, [running])).toBeUndefined()
  expect(acceptReply({ selection: order, revision: 1 }, { selection: row, revision: 1 })).toBe(false)
  expect(selectionSource(row)).toEqual(source)
  expect(selectionSource(order)).toEqual({ plan_id: null, order_id: order.order_id })
})

test("sửa giới hạn chỉ bỏ ghi chú của ô đó trong đúng phương án", () => {
  const draft = previewDraft()
  draft.notes = [
    { target: "base", field: "max_sets", text: "Gốc bộ" },
    { target: "base", field: "table_len", text: "Gốc bàn" },
    { target: "S1", field: "max_sets", text: "Một bộ" },
    { target: "S2", field: "max_sets", text: "Hai bộ" },
  ]
  const next = editTarget(draft, "base", { ...draft.base, max_sets: "" })
  expect(next.notes).toEqual(draft.notes.slice(1))
  expect(next.base.max_sets).toBe("")
  const edited = editTarget(next, "S1", { ...next.scenarios[0].settings, max_sets: "8" })
  expect(edited.scenarios[0].settings.max_sets).toBe("8")
  expect(edited.notes).toEqual([draft.notes[1], draft.notes[3]])
  expect(preview(edited)).toContain("Hai bộ")
  expect(preview(edited)).not.toContain("Một bộ")
  expect(editTarget(edited, "base", { ...edited.base, mode: "free" }).notes).toEqual(edited.notes)
})

test.each(["set", "compare", "find"] as const)("bản nháp %s giữ thiết lập mới, ghi chú và cảnh báo", intent => {
  const base = { ...current, limits: { ...current.limits, max_sets: 6 } }
  const scenario = { id: "S1", label: "Xoay", settings: current, warning: "Kiểm tra chiều vải." }
  const scenarios = intent === "set" ? [] : [scenario]
  const notes = [{ target: "base", field: "max_sets" as const, text: "Ghi chú" }]
  const draft = createDraft({ intent, base, current, scenarios, notes })
  expect(draft.base.max_sets).toBe("6")
  expect(draft.current.limits.max_sets).toBe(4)
  expect(draft.notes).toEqual(notes)
  expect(draft.scenarios).toEqual(scenarios.map(s => ({ ...s, enabled: true, settings: editSettings(current) })))
})

test.each(["clarify", "refuse", "navigate"])("hỏi %s chỉ gửi bản nháp và hai lượt gần nhất", async intent => {
  const reply = { intent, message: "Đã nhận" }
  const fetch = vi.fn().mockResolvedValue(Response.json(reply))
  vi.stubGlobal("fetch", fetch)
  const previous = ["a", "b", "c"].map(user => ({ user, bot: "Trả lời" }))
  expect(await ask(source, "Thêm hai mét", current, previous)).toEqual(reply)
  expect(fetch).toHaveBeenCalledTimes(1)
  const [url, init] = fetch.mock.calls[0]
  expect(url).toBe("/api/ai/ask")
  expect(JSON.parse(init.body)).toEqual({
    ...source, text: "Thêm hai mét", draft: current, turn_count: 3, previous: previous.slice(1),
  })
})

test("503 giữ nguyên lỗi của máy chủ", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ error: "Hết hạn mức" }, { status: 503 })))
  await expect(ask(source, "Vải có tuyết", null, [])).rejects.toThrow("Hết hạn mức")
})

test("gửi nguyên tệp JSON rồi hỏi bằng mã đơn, chưa có bản nháp", async () => {
  const file = new File(['{"W":1500}'], "Đơn.json")
  const order_id = "0123456789abcdef"
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ order_id }))
    .mockResolvedValueOnce(Response.json({ intent: "clarify", message: "Bao nhiêu mét?" }))
  vi.stubGlobal("fetch", fetch)
  const uploaded = await upload(file)
  expect(fetch.mock.calls[0][0]).toBe("/api/final/orders")
  expect(fetch.mock.calls[0][1].body).toBe(file)
  await ask({ plan_id: null, order_id: uploaded.order_id }, "Bàn dài hơn", null, [])
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual({
    plan_id: null, order_id, draft: null, text: "Bàn dài hơn", previous: [],
  })
})

test("thử lại cùng mã, chỉ gửi thiết lập đã bật theo thứ tự", async () => {
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError()).mockResolvedValueOnce(Response.json({ run_id: "r" }))
  vi.stubGlobal("fetch", fetch)
  const six = { ...current, limits: { ...current.limits, max_sets: 6 } }, five = { ...current, limits: { ...current.limits, max_sets: 5 } }
  const draft = revise({
    minutes: 2, base: editSettings(five), current: five, notes: [],
    scenarios: ["S1", "S2", "S3"].map(id => ({
      id, enabled: id !== "S2", label: id, warning: null, settings: editSettings(id === "S3" ? six : current),
    })),
  })
  draft.scenarios[1].settings.max_sets = "0"
  const preview = buildTrial(draft, "one")!
  draft.scenarios[1].enabled = true
  expect(buildTrial(draft, "one")).toBeNull()
  await expect(run(source, preview)).rejects.toThrow()
  expect(await run(source, preview)).toEqual({ run_id: "r" })
  const body = fetch.mock.calls[0][1].body
  expect(fetch.mock.calls[1][1].body).toBe(body)
  expect(JSON.parse(body)).toEqual({
    ...source, request_id: preview.request_id, minutes: 2, base: five,
    scenarios: [{ id: "S1", settings: current }, { id: "S3", settings: six }],
  })
})

test("hết hạn khi đang đọc câu trả lời vẫn báo lỗi kết nối", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn(async (_, { signal }) => ({
    ok: true, status: 200, json: () => new Promise((_, reject) =>
      signal?.addEventListener("abort", () => reject(signal.reason))),
  })))
  const failed = vi.fn()
  const pending = ask(source, "Giảm 3%", current, []).catch(failed)
  await vi.advanceTimersByTimeAsync(45000)
  expect(failed).toHaveBeenCalledWith(new Error("Không kết nối được với máy chủ."))
  await pending
})

test("quá 45 giây có thể gửi lại cùng mã chạy thử", async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockImplementationOnce((_, { signal }) => new Promise((_, reject) =>
    signal?.addEventListener("abort", () => reject(signal.reason))))
    .mockResolvedValueOnce(Response.json({ run_id: "r" }))
  vi.stubGlobal("fetch", fetch)
  const draft = directDraft()
  const rejected = vi.fn()
  const pending = run(source, buildTrial(draft, "one")!).catch(rejected)
  await vi.advanceTimersByTimeAsync(44999)
  expect(rejected).not.toHaveBeenCalled()
  await vi.advanceTimersByTimeAsync(1)
  expect(rejected).toHaveBeenCalledWith(new Error("Máy chủ chưa trả lời. Bấm Chạy thử để thử lại, lượt cũ không bị chạy hai lần."))
  await pending
  expect(await run(source, buildTrial(draft, "one")!)).toEqual({ run_id: "r" })
  expect(fetch.mock.calls[1][1].body).toBe(fetch.mock.calls[0][1].body)
})

test("không hỏi chồng lượt, thử lại khi mất kết nối và dừng khi xong", async () => {
  vi.useFakeTimers()
  const slow = Promise.withResolvers<string>()
  const load = vi.fn().mockReturnValueOnce(slow.promise).mockRejectedValueOnce(new Error()).mockResolvedValue("done")
  const received = vi.fn(state => state === "done")
  const failed = vi.fn()
  poll(1000, load, received, failed)
  await vi.advanceTimersByTimeAsync(3000)
  expect(load).toHaveBeenCalledTimes(1)
  slow.resolve("running")
  await vi.advanceTimersByTimeAsync(1000)
  expect(failed).toHaveBeenCalledTimes(1)
  await vi.advanceTimersByTimeAsync(5000)
  expect(received.mock.calls).toEqual([["running"], ["done"]])
  expect(load).toHaveBeenCalledTimes(3)
})

test("bỏ phản hồi đến sau khi đóng tab", async () => {
  vi.useFakeTimers()
  const load = vi.fn().mockResolvedValue({ ready: true })
  const received = vi.fn()
  const stop = poll(15000, load, received, vi.fn())
  stop()
  await vi.advanceTimersByTimeAsync(30000)
  expect(load).toHaveBeenCalledTimes(1)
  expect(received).not.toHaveBeenCalled()
})

test.each(["ask", "topic", "run", "upload"])("bỏ cả thành công lẫn lỗi %s khi đổi nguồn", () => {
  const sent = { selection: running, revision: 1 }
  expect(acceptReply(sent, { selection: { ...running, name: "Đổi tên" }, revision: 1 })).toBe(true)
  expect(acceptReply(sent, { selection: { ...running, plan_id: "new" }, revision: 1 })).toBe(false)
  expect(acceptReply(sent, { selection: { order_id: running.plan_id, name: "Đơn" }, revision: 1 })).toBe(false)
  expect(acceptReply(sent, { selection: undefined, revision: 1 })).toBe(false)
  expect(acceptReply(sent, { ...sent, revision: 3 })).toBe(false)
})

test("dừng khi mất lượt trên máy chủ, kể cả khi đã nhận tiến độ", async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ state: "running" }))
    .mockResolvedValue(Response.json({ code: "not_found" }, { status: 404 }))
  vi.stubGlobal("fetch", fetch)
  const received = vi.fn(), failed = vi.fn()
  const stop = pollProgress("r", received, failed)
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(received).toHaveBeenCalledTimes(1)
  expect(failed).toHaveBeenCalledWith("Lượt chạy này không còn trên máy chủ. Kết quả vẫn có trong danh sách kế hoạch.")
  stop()
})

const disconnected = "Mất kết nối với NPC-Bot. Kết quả vẫn có trong danh sách kế hoạch."

test("sau 60 giây mất kết nối thì dừng, nối lại đúng lượt cũ", async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockRejectedValue(new TypeError())
  vi.stubGlobal("fetch", fetch)
  const received = vi.fn(), failed = vi.fn()
  const stop = pollProgress("same", received, failed)
  await vi.advanceTimersByTimeAsync(59999)
  expect(failed).toHaveBeenLastCalledWith("Mất kết nối, đang thử lại")
  await vi.advanceTimersByTimeAsync(1)
  expect(failed).toHaveBeenLastCalledWith(disconnected)
  const calls = fetch.mock.calls.length
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetch).toHaveBeenCalledTimes(calls)
  stop()
  fetch.mockResolvedValueOnce(Response.json({ state: "done", items: [] }))
  const close = pollProgress("same", received, failed)
  await vi.advanceTimersByTimeAsync(61000)
  expect(fetch).toHaveBeenCalledTimes(calls + 1)
  expect(fetch.mock.calls.every(([url]) => url === "/api/ai/run/same")).toBe(true)
  expect(received).toHaveBeenCalledOnce()
  expect(failed.mock.calls.filter(([message]) => message === disconnected)).toHaveLength(1)
  close()
})

test("phản hồi sai trạng thái không đặt lại thời gian chờ", async () => {
  vi.useFakeTimers()
  vi.stubGlobal("fetch", vi.fn(async () => Response.json({ state: "broken" })))
  const received = vi.fn(), failed = vi.fn()
  const stop = pollProgress("r", received, failed)
  await vi.advanceTimersByTimeAsync(60000)
  expect(received).not.toHaveBeenCalled()
  expect(failed).toHaveBeenLastCalledWith(disconnected)
  stop()
})

test("một lần đọc tốt đặt lại 60 giây, kể cả khi lần sau bị treo", async () => {
  vi.useFakeTimers()
  const slow = Promise.withResolvers<Response>()
  const fetch = vi.fn().mockRejectedValueOnce(new TypeError())
    .mockResolvedValueOnce(Response.json({ state: "running", items: [] })).mockReturnValue(slow.promise)
  vi.stubGlobal("fetch", fetch)
  const received = vi.fn(), failed = vi.fn()
  const stop = pollProgress("r", received, failed)
  await vi.advanceTimersByTimeAsync(60999)
  expect(failed).not.toHaveBeenCalledWith(disconnected)
  await vi.advanceTimersByTimeAsync(1)
  expect(failed).toHaveBeenLastCalledWith(disconnected)
  expect(fetch.mock.calls[2][1].signal.aborted).toBe(true)
  slow.resolve(Response.json({ state: "done", items: [] }))
  await vi.advanceTimersByTimeAsync(1000)
  expect(received).toHaveBeenCalledOnce()
  stop()
})

test("lỗi tạm thời vẫn hỏi lại cho đến khi xong", async () => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ state: "done" }))
  vi.stubGlobal("fetch", fetch)
  const received = vi.fn(), failed = vi.fn()
  const stop = pollProgress("r", received, failed)
  await vi.advanceTimersByTimeAsync(5000)
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(failed).toHaveBeenCalledWith("Mất kết nối, đang thử lại")
  expect(received).toHaveBeenCalledWith({ state: "done" })
  stop()
})

test("ẩn bản nháp đã gửi, giữ các lượt tại chỗ, chỉ mở lượt mới và đặt đề xuất cuối cùng", () => {
  const draft = previewDraft()
  expect(preview({ ...draft, sent: true })).toBe("")
  const html = renderToStaticMarkup(createElement(Conversation, {
    history: [1, 2, 3].map(i => ({ user: "Hỏi " + i, bot: "Đáp " + i })),
    pending: "", busy: false, goTo: vi.fn(), onTopic: vi.fn(), runs: [
      { id: "b", after: 2, minutes: 2, base: current },
      { id: "a", after: 1, minutes: 1, base: { mode: "set", limits: { table_len: 5250, max_sets: null, max_plies: 70 } } },
    ],
  }, createElement(Preview, { draft, sourceMode: "one", busy: false, error: "", onRun: vi.fn(), onChange: vi.fn() })))
  expect(html).toMatch(/Hỏi 1.*Đáp 1.*<details(?![^>]* open).*Lượt 1.*Bàn cắt 5,25 m, Số bộ tự động, 70 lớp, Một chiều theo bó.*<\/details>.*Hỏi 2.*Đáp 2.*<details[^>]* open="".*Lượt 2.*Bàn cắt 5 m, 4 bộ, 60 lớp, Một chiều cả sơ đồ.*<\/details>.*Hỏi 3.*Đáp 3.*<fieldset/)
  expect(html.match(/>Chạy thử</g)).toHaveLength(1)
  expect(html).not.toContain("Bạn muốn thử")
})

test("mốc so sánh chỉ ở hàng gốc, kết luận có chú thích và không có nhãn AI", () => {
  const item = { id: "base", plan_id: running.plan_id, label: "Giữ nguyên thiết lập", state: "done", elapsed_s: 42, queue_place: 0,
    error: null, total_m: 100, delta_m: 0, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" } as const
  const result: Progress = { state: "done", best: "base", conclusion: "Nên giữ nguyên thiết lập.",
    items: [item, { ...item, id: "S1", label: "Bàn khác", total_m: 99.9, delta_m: -0.1 }] }
  const html = renderToStaticMarkup(createElement(Completed, { result, goTo: vi.fn() }))
  expect(html).toMatch(/Nên giữ nguyên thiết lập.*<table.*<\/table>.*Xem phương án.*Xem sơ đồ/)
  expect(html).toMatch(/<tr[^>]*@max-xl:block.*<td[^>]*@max-xl:flex.*aria-hidden="true"[^>]*>Tổng lượng vải/)
  expect(html).not.toContain('class="scroll')
  expect(runSummary(result)).toContain("100,00 m")
  expect(runSummary({ ...result, best: "S1" })).toContain("99,90 m")
  expect(html).toMatch(/Giữ nguyên thiết lập.*mốc so sánh.*Bàn khác.*chưa rõ/)
  expect(html).toMatch(/<strong class="[^"]*text-\(--success\)">Tốt nhất<\/strong>/)
  expect(html).toContain('<span class="numeric">99,90</span>')
  expect(html).not.toMatch(/class="numeric">(?:chưa rõ|mốc so sánh)/)
  expect(html.match(/chưa rõ/g)).toHaveLength(1)
  expect(html).toContain("Kết luận do phần mềm viết từ số liệu đã tính, không phải AI viết.")
  expect(html).not.toMatch(/NPC-Bot viết|Câu mẫu/)
})

test("một thiết lập không xếp hạng hoặc so sánh với chính nó", () => {
  const result: Progress = { state: "done", best: "base", conclusion: "Thiết lập này cần 767,81 m vải.",
    items: [{ id: "base", plan_id: running.plan_id, label: "Thiết lập này", state: "done", elapsed_s: 42, queue_place: 0,
      error: null, total_m: 767.81, delta_m: 0, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" }] }
  const html = renderToStaticMarkup(createElement(Completed, { result, goTo: vi.fn() }))
  expect(html).toMatch(/<th scope="row"[^>]*>Thiết lập này<\/th>.*767,81/)
  expect(html).not.toMatch(/Tốt nhất|mốc so sánh|Chênh lệch|Giữ nguyên/)
  expect(runSummary(result)).toBe("Thiết lập này · 767,81 m")
})

test("hàng gốc thất bại vẫn giữ mốc so sánh và lý do khi có phương án khác", () => {
  const result: Progress = { state: "done", best: null, conclusion: "Chưa có kết quả gốc để so sánh.",
    items: [{ id: "base", plan_id: running.plan_id, label: "Giữ nguyên thiết lập", state: "failed", elapsed_s: 0, queue_place: 0,
      error: "Đang bận.", total_m: null, delta_m: null, efficiency: null, markers: null, spreads: null, verdict: "none" },
    { id: "S1", plan_id: running.plan_id, label: "Bàn khác", state: "done", elapsed_s: 42, queue_place: 0,
      error: null, total_m: 99, delta_m: null, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" }] }
  const html = renderToStaticMarkup(createElement(Completed, { result, goTo: vi.fn() }))
  expect(html).toContain("mốc so sánh")
  expect(html).toContain("chưa có kết quả · Đang bận.")
  expect(html).not.toContain('class="numeric">chưa có kết quả')
  expect(runSummary(result)).toContain("chưa có kết quả")
})

const efficiency = { id: "efficiency", name: "Hiệu suất" }
const explanation: Explanation = {
  intent: "explain", message: "Cách tính <b>hiệu suất</b>\n\nTổng lượng vải", topics: [efficiency],
  facts: ["Kế hoạch đang chọn: hiệu suất 78,10%."], tab: "compare", related: [{ id: "waste", name: "Lượng vải thừa" }],
}

test("chỉ ba liên kết hỏi tiếp dưới câu trả lời mới nhất", () => {
  const related = ["Một", "Hai", "Ba", "Bốn"].map(name => ({ id: name, name }))
  const history = [chatTurn("a", explanation).exchange, chatTurn("b", { ...explanation, related }).exchange]
  const html = renderToStaticMarkup(createElement(Conversation, {
    history, pending: "", runs: [], busy: false, goTo: vi.fn(), onTopic: vi.fn(),
  }))
  expect(html.match(/Hỏi tiếp:/g)).toHaveLength(1)
  expect(html).toMatch(/Hỏi tiếp:.*>Một<.*>Hai<.*>Ba<.*Mở So sánh &amp; duyệt/)
  expect(html).not.toMatch(/>Bốn<|>Lượng vải thừa</)
})

test("khi chờ đã có lời người dùng, giữ nhãn cho trình đọc màn hình", () => {
  const html = renderToStaticMarkup(createElement(Conversation, {
    history: [], pending: "<b>5 mét", runs: [], busy: true, goTo: vi.fn(), onTopic: vi.fn(),
  }))
  expect(html).toMatch(/sr-only">Bạn.*&lt;b&gt;5 mét.*sr-only">NPC-Bot.*Đang đọc yêu cầu…/)
  expect(html).not.toMatch(/Bạn muốn thử|<b>/)
})

test.each([
  ["kéo lên", false, 500, 300, true],
  ["đọc tiếp nhưng chưa xuống cuối", true, 300, 450, true],
  ["về cuối", true, 300, 600, false],
  ["đến đầu câu trả lời dài", false, 300, 300, false],
] as const)("tạm dừng cuộn: %s", (_, wasPaused, previous, top, expected) => {
  expect(pauseFollowing(wasPaused, previous, top, top < 600)).toBe(expected)
})

test.each([
  ["câu ngắn", false, "answer-2", 900, 600],
  ["giữ dòng đầu câu dài", false, "answer-2", 350, 350],
  ["thẻ mới", false, "run-b", 490, 490],
  ["đang xem phía trên", true, "answer-2", 350, null],
  ["thẻ khi đang xem phía trên", true, "run-b", 490, null],
  ["cập nhật tiến độ", false, "run-a", 500, null],
] as const)("cuộn: %s", (_, paused, event, start, expected) => {
  expect(scrollTarget(paused, "run-a", event, start, 600)).toBe(expected)
})

test.each([null, running.plan_id])("chọn mục có sẵn không cần AI, kế hoạch %s", async planId => {
  const list = [{ ...efficiency, group: "Kết quả" }]
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(list)).mockResolvedValueOnce(Response.json(explanation))
  vi.stubGlobal("fetch", fetch)
  expect(await topics(new AbortController().signal)).toEqual(list)
  const reply = await topicAnswer(efficiency.id, planId)
  const turn = chatTurn(efficiency.name, reply)
  expect(turn.exchange).toMatchObject({ user: "Hiệu suất", bot: explanation.message })
  expect(turn.destination).toBeNull()
  expect(turn.proposal).toBeNull()
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    "/api/ai/topics", "/api/ai/topics/efficiency" + (planId ? "?plan_id=" + planId : ""),
  ])
  for (const [, init] of fetch.mock.calls) expect(init).toEqual(expect.objectContaining({ cache: "no-store" }))
})

const clarify = { intent: "clarify", message: "Bao nhiêu mét?" } as const
const earlier = "Đây là đề xuất trước, chưa gồm câu bạn vừa hỏi."

test("hỏi lại giữ nguyên lượt chạy và ghi rõ đề xuất trước cho đến khi sửa", () => {
  const draft = previewDraft()
  const kept = chatTurn("bàn 5", clarify, draft).draft!
  expect(buildTrial(kept, "one")).toEqual(buildTrial(draft, "one"))
  const html = preview(kept)
  expect(html).toContain(earlier)
  expect(html.indexOf(earlier)).toBeLessThan(html.indexOf("Thiết lập chung"))
  expect(html).toContain(">Chạy đề xuất trước</button>")
  for (const edited of [editTarget(kept, "base", { ...kept.base, max_sets: "8" }),
    editTarget(kept, "S1", { ...kept.scenarios[0].settings, mode: "free" }), revise({ ...kept, minutes: 2 })]) {
    expect(preview(edited)).not.toContain(earlier)
    expect(preview(edited)).toContain(">Chạy thử</button>")
  }
  expect(chatTurn("bàn 5", clarify).draft).toBeNull()
  expect(preview(chatTurn("bàn 5", clarify, { ...draft, sent: true }).draft!)).toBe("")
})

test.each([explanation, { intent: "navigate", tab: "marker", message: "" },
  { intent: "refuse", message: "" }] as const)("$intent giữ nguyên cả nhãn đề xuất", reply => {
  const draft = previewDraft()
  for (const before of [draft, chatTurn("bàn 5", clarify, draft).draft!]) {
    expect(chatTurn("hỏi", reply, before).draft).toBe(before)
  }
})

test.each(["set", "compare", "find"] as const)("%s thay đề xuất trước sau khi hỏi lại", intent => {
  const kept = chatTurn("bàn 5", clarify, previewDraft()).draft!
  const next = chatTurn("5 mét", { intent, base: current, current, scenarios: [], notes: [], message: "" }, kept).draft!
  expect(next.base.table_len).toBe("5")
  expect(preview(next)).not.toContain(earlier)
  expect(preview(next)).toContain(">Chạy thử</button>")
})

test("chỉ lệnh mở mới chuyển trang, chỉ thiết lập mới thay bản nháp", () => {
  expect(chatTurn("mở", { intent: "navigate", tab: "marker", message: "" }).destination).toBe("marker")
  const proposal = { intent: "set" as const, base: current, current, scenarios: [], notes: [], message: "" }
  expect(chatTurn("đặt", proposal).proposal).toEqual(proposal)
  expect(chatTurn("hỏi", explanation)).toMatchObject({ destination: null, proposal: null })
})

test("lọc lượt từ chối trước khi lấy hai lượt và không gửi số thật hay liên kết", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(explanation))
  vi.stubGlobal("fetch", fetch)
  const refused = chatTurn("kể chuyện", { intent: "refuse", message: "ngoài phạm vi" }).exchange
  const before = { user: "bàn", bot: "bao nhiêu?" }
  const entry = chatTurn("ý nghĩa", explanation).exchange
  await ask(source, "tiếp", current, [before, refused, entry, refused])
  expect(JSON.parse(fetch.mock.calls[0][1].body).previous).toEqual([
    before, { user: "ý nghĩa", bot: "Đã giải thích kết quả." },
  ])
})

test.each([["compare", "So sánh &amp; duyệt"], ["order", "Đơn hàng"], ["marker", "Giác sơ đồ"]] as const)(
  "văn bản, số, liên kết và nút mở %s theo thứ tự", (tab, name) => {
    const goTo = vi.fn()
    const exchange = chatTurn("ý nghĩa", { ...explanation, tab }).exchange
    const html = renderToStaticMarkup(createElement(Answer, { exchange, busy: false, onTopic: vi.fn(), goTo }))
    expect(html).toMatch(/&lt;b&gt;hiệu suất&lt;\/b&gt;\n\nTổng lượng vải.*hiệu suất <strong>78,10%<\/strong>\..*<small[^>]*>Số liệu do phần mềm tính.*Hỏi tiếp:.*<button[^>]*>Lượng vải thừa/)
    expect(html).toContain("Mở " + name + "<svg")
    expect(goTo).not.toHaveBeenCalled()
  })

test("không có số, mục liên quan hay trang đích thì chỉ hiện câu trả lời", () => {
  const exchange = chatTurn("hỏi", { ...explanation, facts: [], related: [], tab: null }).exchange
  const html = renderToStaticMarkup(createElement(Answer, { exchange, busy: false, onTopic: vi.fn(), goTo: vi.fn() }))
  expect(html).not.toMatch(/Số thật|<button/)
})

test("khi thiếu khóa, nhóm câu hỏi đóng sẵn, các nút vẫn dùng được", () => {
  const list = [{ ...efficiency, group: "Kết quả" }, { id: "bot", name: "Trợ lý", group: "NPC-Bot" },
    { id: "waste", name: "Lượng vải thừa", group: "Kết quả" }]
  const html = renderToStaticMarkup(createElement(TopicMenu, {
    list, reason: "Chưa cấu hình khóa API.", busy: false, onTopic: vi.fn(),
  }))
  expect(html).toContain("Phần hỏi đáp có sẵn vẫn dùng được.")
  expect(html).toMatch(/aria-label="Hỏi đáp".*<dialog(?![^>]* open).*Hỏi về phần mềm.*Kết quả.*sm:grid-cols-2.*Hiệu suất.*Lượng vải thừa.*NPC-Bot.*Trợ lý/)
  expect(html).not.toContain("disabled")
  expect(html.match(/<button/g)).toHaveLength(5)
})

test("khi không tải được danh mục thì không hứa có hỏi đáp", () => {
  const html = renderToStaticMarkup(createElement(TopicMenu, {
    list: [], reason: "Đã hết hạn mức.", busy: false, onTopic: vi.fn(),
  }))
  expect(html).toContain("Đã hết hạn mức.")
  expect(html).not.toMatch(/Hỏi về phần mềm|vẫn dùng được/)
})

test("thanh công cụ, bốn câu mở đầu và ô nhập một hàng", () => {
  const html = renderToStaticMarkup(createElement(NpcBot, { active: true, goTo: vi.fn() }))
  expect(html).toMatch(/<select.*aria-label="Tải đơn".*aria-label="Hỏi đáp".*role="log".*Bạn muốn thử điều gì với đơn này\?/)
  expect(html).toMatch(/<select[^>]*title="Chưa có kế hoạch nào đã xong".*class="[^"]*truncate">Chưa có kế hoạch nào đã xong/)
  expect(html).toMatch(/Đơn này lời hay lỗ\?.*Nên chọn phương án nào\?.*Giờ tôi nên làm gì tiếp\?.*Vải 85k một mét thì lãi bao nhiêu\?/)
  expect(html).toMatch(/<textarea.*NPC-Bot dùng AI của OpenAI để hiểu câu hỏi và diễn đạt câu trả lời, có thể hiểu sai\. Mọi con số do phần mềm tính\./)
  expect(html).not.toContain("Dữ liệu gửi cho AI")
  expect(html.match(/<li>/g)).toHaveLength(4)
  expect(html).toMatch(/sr-only[^>]*>Yêu cầu của bạn.*<textarea[^>]*rows="1".*aria-label="Gửi"[^>]*><svg/)
  expect(html).not.toMatch(/Câu gợi ý|Shift \+ Enter|>Gửi</)
})

test("model chưa có giá vẫn dùng được danh mục", () => {
  const html = renderToStaticMarkup(createElement(TopicMenu, {
    list: [{ ...efficiency, group: "Kết quả" }], reason: reasons.model, busy: false, onTopic: vi.fn(),
  }))
  expect(html).toContain("Model AI này chưa có giá nên chưa bật.")
  expect(html).toContain("Phần hỏi đáp có sẵn vẫn dùng được.")
  expect(html).not.toContain("disabled")
})

test("lỗi tải lại khóa gửi và chạy nhưng giữ bản xem trước cho đến khi tải thành công", () => {
  const selected = { ...running, state: "done" as const }
  const draft = previewDraft()
  const error = "Không kết nối được với máy chủ."
  const alert = renderToStaticMarkup(createElement(PlanError, { error, busy: false, retry: vi.fn() }))
  expect(alert).toContain(error)
  expect(alert).toMatch(/<button(?![^>]*disabled)[^>]*>Thử lại/)
  for (const [busy, failure, blocked] of [[false, error, true], [true, "", true], [false, "", false]] as const) {
    const actions = planActions(busy, selected, failure, true)
    expect(actions.canSend).toBe(!blocked)
    expect(actions.canRun).toBe(!blocked)
    const html = renderToStaticMarkup(createElement(Preview, {
      draft, sourceMode: "one", busy: !actions.canRun, error: "", onRun: vi.fn(), onChange: vi.fn(),
    }))
    expect(html.includes("<fieldset disabled")).toBe(blocked)
    expect(html).toContain("Chạy thử")
    expect(html).toContain("4 m")
  }
  expect(refreshSelection(selected, [selected])).toBe(selected)
})

test("lỗi danh sách không khóa đơn vừa tải lên, AI tắt vẫn chạy được", () => {
  expect(planActions(false, undefined, "Lỗi", true)).toEqual({ canRun: true, canSend: true })
  expect(planActions(false, running, "", false)).toEqual({ canRun: true, canSend: false })
})

test("danh sách hỏng không thay kế hoạch cũ, thử lại đọc mới từ máy chủ", async () => {
  const selected = { ...running, state: "done" as const }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({})).mockResolvedValueOnce(Response.json([selected]))
  vi.stubGlobal("fetch", fetch)
  const signal = new AbortController().signal
  await expect(plans(signal)).rejects.toThrow("Máy chủ không trả về dữ liệu hợp lệ.")
  expect(refreshSelection(selected, await plans(signal))).toEqual(selected)
  for (const [, init] of fetch.mock.calls) expect(init.cache).toBe("no-store")
})

const choice: Choice = {
  intent: "choose", message: "Chọn A, 767,81 m vải.", title: "Kế hoạch đang chọn", tab: "compare",
  price: 85000, best: "A", warning: null,
  rows: [{ key: "A", label: "Tối ưu <vải>", total_m: 767.810037, markers: 5, spreads: 8, amount: 65263850 }],
}

function choiceHtml(reply: Choice | Waste) {
  const draft = previewDraft()
  const turn = chatTurn("Chọn giúp", reply, draft, 2)
  expect(turn.draft).toBe(draft)
  expect(turn.destination).toBeNull()
  expect(turn.proposal).toBeNull()
  expect(preview(turn.draft!)).toContain(">Chạy thử<")
  const earlier = chatTurn("bàn 5", clarify, draft).draft!
  expect(chatTurn("Chọn giúp", reply, earlier).draft).toBe(earlier)
  expect(buildTrial(turn.draft!, "one")).toEqual(buildTrial(draft, "one"))
  return renderToStaticMarkup(createElement(Answer, {
    exchange: turn.exchange, goTo: vi.fn(), onTopic: vi.fn(), busy: false,
  }))
}

test("vải thừa giữ đề xuất, tô cảnh báo và không gửi số liệu vào lịch sử", async () => {
  const reply: Waste = {
    intent: "waste", title: "Vải thừa theo sơ đồ", message: "Thừa 85,18 m.", tab: null,
    plan_id: source.plan_id, option: "A", marker_id: 2,
    rows: [{ marker_id: 2, sets: "1 M · 1 L · 1 XL", plies: 128, length_m: 3.028428, efficiency: 78.026917, waste_m: 85.1756 }],
  }
  const html = choiceHtml(reply)
  expect(html).toMatch(/Thừa 85,18 m\..*Vải thừa theo sơ đồ.*<table.*Sơ đồ.*Dài \(m\).*Số lớp.*Hiệu suất \(%\).*Vải thừa \(m\)/)
  expect(html).toMatch(/accent-soft.*2.*1 M · 1 L · 1 XL.*text-\(--accent\).*Thừa nhiều nhất.*3,03.*128.*78,03.*85,18.*<\/table>.*Số liệu do phần mềm tính/)
  expect(html).not.toMatch(/success|overflow-x|Mở So sánh &amp; duyệt/)
  const empty = choiceHtml({ ...reply, marker_id: null })
  expect(empty).not.toMatch(/Thừa nhiều nhất|accent-soft|<figure|Đang tải hình/)
  const fetch = vi.fn().mockResolvedValue(Response.json(reply))
  vi.stubGlobal("fetch", fetch)
  await ask(source, "tiếp", null, [chatTurn("Hao nhất?", reply).exchange])
  expect(JSON.parse(fetch.mock.calls[0][1].body).previous).toEqual([
    { user: "Hao nhất?", bot: "Đã chỉ ra sơ đồ thừa nhiều vải nhất." },
  ])
})

test("một bảng chọn phương án xếp dọc trên điện thoại, mở kế hoạch và giữ đề xuất", () => {
  const html = choiceHtml(choice)
  expect(html.match(/<table/g)).toHaveLength(1)
  expect(html).toMatch(/Chọn A, 767,81 m vải.*Kế hoạch đang chọn.*Phương án.*Tổng lượng vải \(m\).*Sơ đồ.*Bàn trải.*Tiền vải \(đ\)/)
  expect(html).toMatch(/<tr[^>]*@max-xl:block[^>]*success-soft.*A.*Tối ưu &lt;vải&gt;.*text-\(--success\).*Nên chọn/)
  expect(html).toMatch(/@max-xl:flex.*767,81.*65\.263\.850.*<\/table>.*Số liệu do phần mềm tính.*Mở So sánh &amp; duyệt/)
  expect(html).not.toMatch(/overflow-x|Hiệu suất|Chênh lệch|Tốt nhất/)
  const unpriced = choiceHtml({ ...choice, price: null, best: null, rows: [{ ...choice.rows[0], amount: null }] })
  expect(unpriced).not.toMatch(/Tiền vải|Nên chọn|success-soft/)
})

test("lượt có số riêng, không mở kế hoạch và không gửi số liệu lại cho AI", async () => {
  const reply: Choice = { ...choice, title: "Lượt chạy thử", tab: null }
  const html = choiceHtml(reply)
  expect(html).toMatch(/Lượt 2.*Tốt nhất.*65\.263\.850/)
  expect(html).not.toMatch(/Nên chọn|Mở So sánh &amp; duyệt/)
  const fetch = vi.fn().mockResolvedValue(Response.json(reply))
  vi.stubGlobal("fetch", fetch)
  const previous = [choice, reply].map(r => chatTurn("85k/m", r).exchange)
  await ask(source, "tiếp", null, previous, "run-2")
  const request = JSON.parse(fetch.mock.calls[0][1].body)
  expect(request.run_id).toBe("run-2")
  expect(request.previous).toEqual(previous.map(({ user }) => ({ user, bot: "Đã so các phương án." })))
  expect(fetch.mock.calls[0][1].body).not.toMatch(/767|65263850|85000/)
})

test("Tính ra tiền chỉ điền câu hỏi, giữ lượt khi sửa giá, bỏ khi xóa, gửi hoặc đổi kế hoạch", () => {
  const onMoney = vi.fn()
  const card = Completed({ result: { state: "done", conclusion: "", best: "base", items: [
    { id: "base", plan_id: running.plan_id, label: "Gốc", state: "done", elapsed_s: 42, queue_place: 0,
      error: null, total_m: 100, delta_m: 0, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" },
  ] }, goTo: vi.fn(), onMoney })
  const html = renderToStaticMarkup(card)
  expect(html.match(/>Tính ra tiền</g)).toHaveLength(1)
  expect(onMoney).not.toHaveBeenCalled()
  Children.forEach(card.props.children, section => {
    if (!isValidElement<{ children: ReactNode }>(section)) return
    Children.forEach(section.props.children, button => {
      if (isValidElement<{ children: string, onClick: () => void }>(button) &&
          button.type === "button" && button.props.children === "Tính ra tiền") button.props.onClick()
    })
  })
  expect(onMoney).toHaveBeenCalledOnce()
  const runs = [{ id: "r3" }, { id: "r2", done: true }, { id: "r1", done: true }]
  const question = moneyQuestion("r1")
  expect(question.text).toBe("Vải 85 nghìn một mét thì tiết kiệm bao nhiêu?")
  expect(runTarget(runs, editQuestion(question, "90k/m"))).toEqual({ id: "r1", number: 1 })
  expect(runTarget(runs, editQuestion(question, ""))).toEqual({ id: "r2", number: 2 })
  expect(runTarget(runs, { text: "" })).toEqual({ id: "r2", number: 2 })
  expect(runTarget([], question)).toBeUndefined()
  expect(runTarget([{ id: "r4" }], question)).toBeUndefined()
})

test("trang vừa thức dậy được đợi thêm trước khi báo mất kết nối", async () => {
  vi.useFakeTimers()
  try {
    let answer = (_: Response) => {}
    const running = () => Response.json({ state: "running", items: [] })
    const fetch = vi.fn().mockResolvedValueOnce(running()).mockImplementation(() => new Promise(resolve => { answer = resolve }))
    vi.stubGlobal("fetch", fetch)
    const receive = vi.fn(), failed = vi.fn()
    const stop = pollProgress("run", receive, failed)
    await vi.advanceTimersByTimeAsync(1100)
    expect(fetch).toHaveBeenCalledTimes(2)
    // Máy ngủ một giờ: đồng hồ hệ thống nhảy, hẹn giờ cũ đến hạn cùng lúc.
    vi.setSystemTime(Date.now() + 3600000)
    await vi.advanceTimersByTimeAsync(60000)
    answer(running())
    await vi.advanceTimersByTimeAsync(0)
    expect(receive).toHaveBeenCalledTimes(2)
    stop()
    // Máy thức mà không có phản hồi thì vẫn dừng đúng hạn.
    fetch.mockImplementation(() => Promise.reject(new TypeError("down")))
    const end = pollProgress("run", receive, failed)
    await vi.advanceTimersByTimeAsync(61000)
    expect(failed).toHaveBeenLastCalledWith(disconnected)
    end()
  } finally {
    vi.useRealTimers()
  }
})

test("ưu tiên bản chọn, bản duyệt, lần đang chạy rồi bản ít vải cùng đơn", () => {
  const code = "228"
  const plans: Plan[] = ["other", "saved", "work", "approved", "chosen"].map((plan_id, i) => ({
    ...running, plan_id, order_name: i ? code : "khác", state: i === 2 ? "running" : "done", total_m: i + 1, best: "A",
  }))
  const chosen = { planId: "chosen", option: "B" } as const
  const approved = { planId: "approved", option: "C" } as const
  expect(orderPlan(plans, code, chosen, approved, "work")).toMatchObject({ plan_id: "chosen", option: "B" })
  expect(orderPlan(plans, code, undefined, approved, "work")).toMatchObject({ plan_id: "approved", option: "C" })
  expect(orderPlan(plans, code, undefined, undefined, "work")).toEqual(plans[2])
  expect(orderPlan(plans, code)).toEqual(plans[1])
  expect(orderPlan(plans, "new")).toBeUndefined()
  expect(orderPlan(plans, code, { ...chosen, planId: "other" })).toEqual(plans[1])
})

test("mở đúng mã kế hoạch thắng, ẩn các nút khi chưa có kết quả", () => {
  const item = { plan_id: running.plan_id, id: "base", label: "Gốc", state: "done", elapsed_s: 42, queue_place: 0,
    error: null, total_m: 100, delta_m: 0, efficiency: 85, markers: 2, spreads: 3, verdict: "unclear" } as const
  const result: Progress = { state: "done", best: "S1", conclusion: "Xong.",
    items: [item, { ...item, plan_id: "0123456789abcdef", id: "S1", total_m: 99 }] }
  const goTo = vi.fn()
  const buttons = Completed({ result, goTo }).props.children.at(-1).props.children
  buttons[0].props.onClick()
  buttons[1].props.onClick()
  expect(goTo.mock.calls).toEqual([["compare", "0123456789abcdef"], ["marker", "0123456789abcdef"]])
  for (const plan_id of [null, crypto.randomUUID()]) {
    result.items[1].plan_id = plan_id
    expect(renderToStaticMarkup(createElement(Completed, { result, goTo }))).not.toContain("<button")
  }
})

test("chi phí và lời khuyên hiện số nhưng lịch sử chỉ gửi tóm tắt", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(explanation))
  vi.stubGlobal("fetch", fetch)
  const previous = (["cost", "advise"] as const).map(intent => chatTurn("hỏi", {
    intent, message: "Tổng 123.456 đ", facts: ["123.456 đ"], tab: "cost",
  }).exchange)
  const html = renderToStaticMarkup(createElement(Answer, { exchange: previous[0], busy: false, onTopic: vi.fn(), goTo: vi.fn() }))
  expect(html).toContain("Mở Chi phí &amp; lợi nhuận")
  expect(html).toContain("<strong>123.456</strong>")
  await ask(source, "tiếp", null, previous, undefined, undefined, undefined, { fabric_price: 85000, option: "C" })
  const req = JSON.parse(fetch.mock.calls[0][1].body)
  expect(req).toMatchObject({ fabric_price: 85000, option: "C" })
  expect(JSON.stringify(req.previous)).not.toContain("123")
})

test("bot links and navigation choose the reply option before opening the plan", async () => {
  vi.mocked(choosePlan).mockClear()
  const plan: Plan = { ...running, order_name: "228", state: "done", best: "A", option: "C" }
  const goTo = vi.fn()
  const open = (tab: Tab, id?: string, option?: Plan["option"]) =>
    openBotPage(goTo, tab, plan, option, id)
  const reply = { intent: "cost", message: "Lãi", facts: [], tab: "cost", option: "B" } as const
  const exchange = chatTurn("Lãi?", { ...reply, facts: [] }).exchange
  const link = Answer({ exchange, goTo: open, busy: false, onTopic: vi.fn() })
  await link.props.children.props.children.at(-1).props.onClick()
  expect(choosePlan).toHaveBeenCalledWith("228", { planId: plan.plan_id, option: "B" })
  expect(vi.mocked(choosePlan).mock.invocationCallOrder[0]).toBeLessThan(goTo.mock.invocationCallOrder[0])
  expect(goTo).toHaveBeenCalledWith("cost", plan.plan_id)
  const turn = chatTurn("Mở", { intent: "navigate", message: "", tab: "report", option: "C" })
  await openBotPage(goTo, turn.destination!, plan, turn.exchange.option)
  expect(choosePlan).toHaveBeenLastCalledWith("228", { planId: plan.plan_id, option: "C" })
  await openBotPage(goTo, "compare", plan)
  expect(choosePlan).toHaveBeenLastCalledWith("228", { planId: plan.plan_id, option: "A" })
  expect(chatTurn("Chọn", { ...choice, best: "B" }).exchange.option).toBe("B")
  await openBotPage(goTo, "marker", plan)
  expect(choosePlan).toHaveBeenCalledTimes(3)
})

test("bot links to a trial use that trial plan and best option", async () => {
  const plan: Plan = { ...running, order_name: "228", state: "done", best: "A" }
  const trial = { ...plan, plan_id: "0123456789abcdef", best: "C" }
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json([plan, trial])))
  const goTo = vi.fn()
  await openBotPage(goTo, "compare", plan, undefined, trial.plan_id)
  expect(choosePlan).toHaveBeenLastCalledWith("228", { planId: trial.plan_id, option: "C" })
  expect(goTo).toHaveBeenCalledWith("compare", trial.plan_id)
})

test("null price and option are omitted from ask", async () => {
  const fetch = vi.fn().mockResolvedValue(Response.json(explanation))
  vi.stubGlobal("fetch", fetch)
  await ask(source, "Lãi?", null, [], undefined, undefined, undefined, { option: null, fabric_price: null })
  const body = JSON.parse(fetch.mock.calls[0][1].body)
  expect(body).not.toHaveProperty("option")
  expect(body).not.toHaveProperty("fabric_price")
})

test("reopening keeps the uploaded order and the revision that owns history, proposal and cards", () => {
  const page: Plan = { ...running, state: "done", order_name: "228", best: "A", total_m: 767.81 }
  const uploaded = { order_id: "0123456789abcdef", name: "trial.json", uploaded: true,
    data: { width: 1500, order: [{ size: "M", quantity: 100 }] } }
  for (const active of [false, true]) {
    const selected = orderPlan([page], "228", undefined, undefined, undefined, uploaded, active)
    expect(selected).toBe(uploaded)
    expect(acceptReply({ selection: uploaded, revision: 2 }, { selection: selected, revision: 2 })).toBe(true)
  }
  const ready = { ...uploaded, uploaded: false }
  expect(orderPlan([page], "228", undefined, undefined, undefined, ready, true)).toBe(ready)
  expect(orderPlan([page], "228", undefined, undefined, undefined, ready, false)).toBe(page)
})

test("reopening a conversation refreshes only its own plan and keeps its option", () => {
  const page: Plan = { ...running, state: "done", order_name: "228", best: "A", total_m: 767.81 }
  const discussed: Plan = { ...page, order_name: "other", plan_id: "0123456789abcdef", option: "B" }
  const fresh = { ...discussed, option: undefined, total_m: 760 }
  const chosen = { planId: page.plan_id, option: "C" } as const
  expect(orderPlan([page, fresh], "228", chosen, undefined, undefined, discussed, true))
    .toEqual({ ...fresh, option: "B" })
  expect(orderPlan([page, fresh], "228", chosen, undefined, undefined, discussed, false))
    .toEqual({ ...page, option: "C" })
  expect(() => orderPlan([page], "228", chosen, undefined, undefined, discussed, true)).toThrow()
})

test("clarification keeps the original trial until answered or dismissed", () => {
  const runs = [{ id: "later", done: true }, { id: "first", done: true }]
  const pending = pendingAfterReply(moneyQuestion("first"), null, { intent: "clarify", message: "Giá vải?" })
  expect(pending.runId).toBe("first")
  const edited = editQuestion({ text: "", runId: pending.runId }, "85k/m")
  expect(runTarget(runs, edited)?.id).toBe("first")
  const refused = pendingAfterReply(edited, null, { intent: "refuse", message: "" })
  expect(refused.runId).toBe("first")
  expect(editQuestion(edited, "").runId).toBeUndefined()
  const answered = pendingAfterReply(edited, null, {
    intent: "choose", message: "", title: "Lượt chạy thử", tab: null, price: 85000, best: null, warning: null, rows: [],
  })
  expect(answered.runId).toBeUndefined()
})

test("pending order survives other answers until replacement", () => {
  const before = { width: 1500, order: [{ size: "M", quantity: 2 }] }
  const preview = { intent: "order" as const, before, after: { ...before, width: 1450 },
    change: { order_id: "abc", width: 1450, order: null }, message: "Đổi khổ" }
  const question = { text: "Giải thích" }
  const explanation = { intent: "explain" as const, message: "", topics: [], related: [], facts: [], tab: null }
  expect(pendingAfterReply(question, preview, explanation).preview).toBe(preview)
  expect(pendingAfterReply(question, preview, { intent: "refuse", message: "" }).preview).toBe(preview)
  const replacement = { ...preview, message: "Đổi lại" }
  expect(pendingAfterReply(question, preview, replacement).preview).toBe(replacement)
  expect(pendingAfterReply(question, null, explanation).preview).toBeNull()
})

test("same plan navigation carries the chosen option into the next turn without resetting the conversation", async () => {
  const plan: Plan = { ...running, order_name: "228", state: "done", best: "A", option: "C" }
  await openBotPage(vi.fn(), "cost", plan, "B")
  const chosen = vi.mocked(choosePlan).mock.calls.at(-1)![1]
  const fresh = orderPlan([plan], "228", chosen, undefined, undefined, plan, true)
  expect(fresh).toEqual({ ...plan, option: "B" })
  expect(acceptReply({ selection: plan, revision: 3 }, { selection: fresh, revision: 3 })).toBe(true)
})

test("only calculated cost releases the pending trial", () => {
  const question = moneyQuestion("first")
  const reply = { intent: "cost" as const, message: "Chưa có kế hoạch hoàn tất.", tab: "order" as const, facts: [] }
  expect(pendingAfterReply(question, null, reply).runId).toBe("first")
  expect(pendingAfterReply(question, null, { ...reply, tab: "cost", facts: ["Cả đơn lãi 123 đ"] }).runId).toBeUndefined()
})
