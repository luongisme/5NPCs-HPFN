import { afterEach, expect, test, vi } from "vitest"
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { Conversation } from "./Conversation"
import NpcBot, { AiNotice, OrderWarnings } from "./NpcBot"
import { MarkerDrawing } from "./MarkerDrawing"
import { RunHistory } from "./Result"
import { buildTrial, moneyQuestion, planWarnings, type Plan, type Question, type Waste } from "./api"

vi.mock("react", { spy: true })

afterEach(() => {
  vi.resetAllMocks()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

test("thông báo mở đúng mục quyền riêng tư khi rảnh", () => {
  const privacy = { id: "privacy", name: "Dữ liệu gửi cho AI", group: "NPC-Bot" }
  const onTopic = vi.fn()
  const list = [{ ...privacy, id: "bot", name: "NPC-Bot" }, privacy]
  expect(renderToStaticMarkup(AiNotice({ list: list.slice(0, 1), busy: false, onTopic }))).not.toContain("<button")
  expect(renderToStaticMarkup(AiNotice({ list, busy: true, onTopic }))).toMatch(/<button[^>]*disabled.*Dữ liệu gửi cho AI/)
  const notice = AiNotice({ list, busy: false, onTopic })
  notice.props.children.at(-1).props.onClick()
  expect(onTopic).toHaveBeenCalledWith(privacy)
})

test("hiện mọi cảnh báo của đơn, không có thì để trống", () => {
  expect(renderToStaticMarkup(OrderWarnings({ list: [] }))).toBe("")
  const list = ["XS", "XXXL"].map(size => `Cỡ ${size} được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt.`)
  const html = renderToStaticMarkup(OrderWarnings({ list }))
  for (const text of list) expect(html).toContain(text)
})

test("đọc cảnh báo của đơn trong kế hoạch đã chọn", async () => {
  const warnings = ["Cỡ XS được ước tính từ các cỡ trong đơn. Cần rập thật trước khi cắt."]
  const fetch = vi.fn().mockImplementation(async () => Response.json({ order_id: "0123456789abcdef", warnings }))
  vi.stubGlobal("fetch", fetch)
  expect(await planWarnings("431f499b287fb3bc", new AbortController().signal)).toEqual(warnings)
  expect(fetch.mock.calls[0][0]).toBe("/api/final/plans/431f499b287fb3bc/order")
})

const marker = {
  marker_id: 2, length_m: 3.028428, efficiency: 78.026917, spreads: [60, 60, 8], ratio: [{ size: "M", sets: 1 }],
  placements: [0, 180].map(angle => ({ size: "M", piece_id: "R1", angle, tx: 60, ty: 80 })),
}
const waste: Waste = {
  intent: "waste", title: "Vải thừa theo sơ đồ", message: "Thừa 85,18 m.", tab: null,
  plan_id: "431f499b287fb3bc", option: "B", marker_id: marker.marker_id,
  rows: [{ marker_id: marker.marker_id, sets: "1 M", plies: 128, length_m: marker.length_m,
    efficiency: marker.efficiency, waste_m: 85.1756 }],
}
const order = { width: 1500, pieces: [
  { size: "S", id: "R1", vertices: [] }, { size: "M", id: "X", vertices: [] },
  { size: "M", id: "R1", vertices: [[0, 0], [60, 0], [60, 80]] },
] }

function drawing(markers: unknown[] | null, reply = waste) {
  const fetch = vi.fn(async (url: string, _init: RequestInit) => {
    if (!markers) throw new TypeError("offline")
    return Response.json(url.endsWith("/order") ? order : { width: order.width, markers })
  })
  vi.stubGlobal("fetch", fetch)
  const set = vi.fn()
  let stop: ReturnType<Parameters<typeof useEffect>[0]>
  vi.mocked(useEffect).mockImplementationOnce(effect => { stop = effect() }).mockImplementation(() => {})
  vi.mocked(useState).mockImplementation((initial?: unknown) => [set.mock.calls.at(-1)?.[0] ?? initial, set])
  const render = () => renderToStaticMarkup(MarkerDrawing({ waste: reply }))
  render()
  return { fetch, set, render, unmount: () => stop?.() }
}

test("hình dùng đúng cỡ, mã rập, góc và khổ vải, mỗi đường dẫn chỉ đọc một lần", async () => {
  const { fetch, render } = drawing([marker])
  await vi.waitFor(() => expect(render()).toContain("<polygon"))
  const html = render()
  expect(html).toContain('viewBox="0 0 3028.428 1500"')
  expect(html).toContain('points="60,1420 120,1420 120,1340"')
  expect(html).toContain('points="60,1420 0,1420 0,1500"')
  expect(html).toMatch(/role="img".*aria-label="[^"]+".*Sơ đồ 2\. Phần màu vàng là vải thừa\./)
  expect(fetch.mock.calls.map(([url]) => url)).toEqual(["/options/B", "/order"].map(s => "/api/final/plans/" + waste.plan_id + s))
})

test.each([{ length_m: 3.028429 }, { efficiency: 78.026918 }, { spreads: [127] }, { ratio: [{ size: "S", sets: 1 }] }])(
  "không vẽ khi sơ đồ đã đổi %j", async changes => {
    const { render } = drawing([{ ...marker, ...changes }])
    await vi.waitFor(() => expect(render()).toContain("Sơ đồ đã đổi sau câu trả lời này."))
    expect(render()).not.toContain("<svg")
  })

test.each([null, [], [{ ...marker, placements: [{ ...marker.placements[0], piece_id: "gone" }] }]].map(markers => ({ markers })))(
  "báo thiếu hình sơ đồ %j", async ({ markers }) => {
    const { render } = drawing(markers)
    await vi.waitFor(() => expect(render()).toContain("Không tải được hình sơ đồ."))
    expect(render()).not.toContain("<svg")
  })

test("không tải nếu không có vải thừa, hủy cả hai yêu cầu khi rời trang", async () => {
  const empty = drawing([], { ...waste, marker_id: null })
  expect(empty.fetch).not.toHaveBeenCalled()
  const { fetch, set, unmount } = drawing([marker])
  expect(fetch).toHaveBeenCalledTimes(2)
  unmount()
  for (const [, init] of fetch.mock.calls) expect(init.signal?.aborted).toBe(true)
  await Promise.allSettled(fetch.mock.results.map(result => result.value))
  expect(set).not.toHaveBeenCalled()
})

// Render the same chat across actions, preserving its React state and selection revision.
function chat(plans: Plan[] = []) {
  vi.mocked(useEffect).mockImplementation(() => {})
  vi.mocked(useLayoutEffect).mockImplementation(() => {})
  vi.mocked(useCallback).mockImplementation(callback => callback)
  const state = new Map<number, unknown>()
  const refs: { current: unknown }[] = []
  return () => {
    let i = 0, j = 0, lists = 0
    vi.mocked(useRef).mockImplementation(value => refs[j++] ??= { current: value })
    vi.mocked(useState).mockReturnValueOnce(["", vi.fn()]).mockImplementation((initial?: unknown) => {
      const index = i++
      if (Array.isArray(initial) && ++lists === 2) initial = plans
      if (!state.has(index)) state.set(index, initial)
      return [state.get(index), next => state.set(index, typeof next === "function" ? next(state.get(index)) : next)]
    })
    const [bar, conversation, footer] = NpcBot({ active: true, goTo: vi.fn() }).props.children
    const menu = bar.props.children[0].props
    const [label, , file] = menu.children
    const plan = label.props.children[0]
    return { menu, plan: plan.props, file: file.props, conversation: conversation.props, footer, bar }
  }
}

const before = { width: 1500, order: [{ size: "S", quantity: 245 }, { size: "XL", quantity: 130 }] }
const after = { width: 1450, order: [before.order[0], { size: "XS", quantity: 60 }] }
const originalId = "0123456789abcdef"
const changedId = "fedcba9876543210"
const orderReply = { intent: "order", message: "Các cỡ khác giữ nguyên.", before, after,
  change: { order_id: originalId, ...after } }
const changed = { order_id: changedId, ...after, order: [...after.order].reverse(),
  warnings: ["Cỡ XS được ước tính."], pieces: [{ id: "R1" }] }

test("đổi từ kế hoạch giữ nguyên thiết lập, dùng mã đơn từ bản xem trước", async () => {
  const plan_id = "431f499b287fb3bc"
  const settings = { mode: "one" as const, limits: { table_len: 5000, max_sets: 4, max_plies: 60 } }
  const render = chat([{ plan_id, order_name: "Áo", name: "Kế hoạch", state: "done", ...settings }])
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(orderReply)).mockResolvedValueOnce(Response.json(changed))
  vi.stubGlobal("fetch", fetch)
  render().plan.onChange({ target: { value: plan_id } })
  await render().conversation.onExample("đổi khổ 145, bỏ XL, thêm 60 XS")
  const body = JSON.parse(fetch.mock.calls[0][1].body)
  expect(body).toMatchObject({ plan_id, order_id: null })
  expect(body).not.toHaveProperty("order")
  await render().conversation.children.props.onCreate()
  expect(fetch.mock.calls[1][0]).toBe("/api/final/orders/" + originalId + "/variant")
  expect(JSON.parse(fetch.mock.calls[1][1].body)).toEqual(after)
  expect(buildTrial(render().conversation.children.props.draft, "set")).toMatchObject({ base: settings, scenarios: [] })
  expect(render().plan.children[0].props.children).toBe("Áo, đã đổi")
})

async function orderCard(name = "Áo.json") {
  const render = chat()
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({ order_id: originalId, ...before, pieces: [{}] }))
    .mockResolvedValueOnce(Response.json(orderReply))
  vi.stubGlobal("fetch", fetch)
  render().file.onChange({ target: { files: [new File(["{}"], name)] } })
  await vi.waitFor(() => expect(render().file.disabled).toBe(false))
  await render().conversation.onExample("khổ 145, bỏ XL, thêm 60 XS")
  expect(fetch).toHaveBeenCalledTimes(2)
  expect(JSON.parse(fetch.mock.calls[1][1].body).order).toEqual(before)
  return { render, fetch, card: () => render().conversation.children }
}

test("chỉ xem phần thay đổi và bỏ qua không gọi engine", async () => {
  const { card, fetch } = await orderCard()
  const html = renderToStaticMarkup(card())
  for (const text of ["Khổ vải 1.500 mm → 1.450 mm", "XL 130 → bỏ", "XS chưa có → 60",
    "Đơn gốc giữ nguyên.", "Bỏ qua", "Tạo đơn mới"]) expect(html).toContain(text)
  expect(html).not.toContain("245")
  card().props.onDismiss()
  expect(card()).toBeFalsy()
  expect(fetch).toHaveBeenCalledTimes(2)
})

test("tạo một lần, giữ lỗi để thử lại, chọn đơn trả về và chạy ngay", async () => {
  const { render, card, fetch } = await orderCard()
  const error = "Cỡ XL không có rập."
  fetch.mockResolvedValueOnce(Response.json({ error }, { status: 400 }))
    .mockResolvedValueOnce(Response.json(changed))
    .mockResolvedValueOnce(Response.json({ run_id: "r" }))
    .mockResolvedValueOnce(Response.json({ ...orderReply, change: { order_id: changedId, width: 1600, order: null } }))
  const press = card().props.onCreate
  await Promise.all([press(), press()])
  expect(fetch).toHaveBeenCalledTimes(3)
  expect(renderToStaticMarkup(card())).toContain('role="alert">' + error)
  await card().props.onCreate()
  const view = render()
  expect(renderToStaticMarkup(view.bar)).toContain(changed.warnings[0])
  expect(view.conversation.history.map((h: { bot: string }) => h.bot))
    .toEqual(["Đã tạo đơn mới. Bấm Chạy thử để phần mềm tính."])
  const preview = view.conversation.children.props
  const trial = buildTrial(preview.draft, preview.sourceMode)!
  await preview.onRun(trial)
  expect(JSON.parse(fetch.mock.calls[4][1].body)).toEqual({ ...trial, plan_id: null, order_id: changedId,
    order_name: "Áo.json, đã đổi" })
  await render().conversation.onExample("khổ 160")
  expect(JSON.parse(fetch.mock.calls[5][1].body).order).toEqual({ width: changed.width, order: changed.order })
  expect(card().props.preview.change.order_id).toBe(changedId)
  fetch.mockResolvedValueOnce(Response.json({ ...changed, width: 1600, order_id: "ff11223344556677" }))
  await card().props.onCreate()
  expect(fetch.mock.calls[6][0]).toBe("/api/final/orders/" + changedId + "/variant")
  expect(JSON.parse(fetch.mock.calls[6][1].body)).toEqual({ width: 1600, order: null })
})

test("đơn mới giữ hướng và giới hạn đã chọn, tên dài vẫn có hậu tố", async () => {
  const { render, fetch, card } = await orderCard("a".repeat(125))
  const base = { mode: "free", limits: { table_len: 6100, max_sets: 5, max_plies: 20 } }
  fetch.mockResolvedValueOnce(Response.json({ intent: "set", message: "OK", current: base, base, scenarios: [], notes: [] }))
    .mockResolvedValueOnce(Response.json(orderReply)).mockResolvedValueOnce(Response.json(changed))
  await render().conversation.onExample("Bàn 6m1")
  await render().conversation.onExample("đổi khổ 145")
  await card().props.onCreate()
  expect(buildTrial(card().props.draft, "set")).toMatchObject({ base, scenarios: [] })
  expect(render().plan.children[0].props.children).toBe("a".repeat(112) + ", đã đổi")
})

test.each([200, 400])("bỏ phản hồi variant %i nếu đã đổi nguồn", async status => {
  const { render, fetch, card } = await orderCard()
  let finish!: (result: Response) => void
  fetch.mockImplementationOnce(() => new Promise(resolve => { finish = resolve }))
  const pending = card().props.onCreate()
  render().plan.onChange({ target: { value: "another" } })
  finish(Response.json(status === 200 ? changed : { error: "Lỗi cũ" }, { status }))
  await pending
  expect(render().conversation.history).toEqual([])
  expect(card()).toBeFalsy()
  expect(renderToStaticMarkup(render().bar)).not.toMatch(/Lỗi cũ|đã đổi|ước tính/)
})

test.each(["plan", "upload", "proposal"])("carry one_way until a new %s", async reset => {
  const render = chat()
  const base = { mode: "one", limits: { table_len: 5000, max_sets: 4, max_plies: 60 } }
  const reply = { intent: "goal", goal: { kind: "saving_percent", value: 5 }, one_way: true,
    base, current: base, notes: [], scenarios: [], message: "OK" }
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(reply))
    .mockImplementation(async () => Response.json({ intent: "clarify", message: "?" }))
  vi.stubGlobal("fetch", fetch)
  await render().conversation.onExample("Vải nhung, tìm cách giảm 5%")
  for (const text of ["Giảm 6% thì sao?", "Giảm 7%?", "Tiếp?"]) {
    await render().conversation.onExample(text)
    expect(JSON.parse(fetch.mock.lastCall![1].body).one_way).toBe(true)
  }
  render().conversation.children.props.onChange(null)
  await render().conversation.onExample("Nới gì?")
  expect(JSON.parse(fetch.mock.lastCall![1].body).one_way).toBe(true)
  if (reset === "plan") render().plan.onChange({ target: { value: "plan-b" } })
  if (reset === "upload") {
    fetch.mockResolvedValueOnce(Response.json({ order_id: "0123456789abcdef" }))
    render().file.onChange({ target: { files: [new File(["{}"], "a.json")] } })
    await vi.waitFor(() => expect(render().file.disabled).toBe(false))
  }
  if (reset === "proposal") {
    fetch.mockResolvedValueOnce(Response.json({ ...reply, one_way: false }))
    await render().conversation.onExample("Vải trơn, giảm 5%")
  }
  await render().conversation.onExample("Giảm 8%?")
  expect(JSON.parse(fetch.mock.lastCall![1].body).one_way).toBeUndefined()
})

test.each([["topic", 15000], ["upload", 60000]] as const)("%s timeout restores controls at %i ms", async (kind, ms) => {
  vi.useFakeTimers()
  vi.stubGlobal("AbortSignal", class extends AbortSignal {
    static timeout(delay: number) {
      const controller = new AbortController()
      setTimeout(() => controller.abort(), delay)
      return controller.signal
    }
  })
  const render = chat()
  const fetch = vi.fn().mockImplementationOnce((_, { signal }) => new Promise((_, reject) => {
    signal?.addEventListener("abort", () => reject(signal.reason))
  })).mockResolvedValueOnce(Response.json({ intent: "clarify", message: "OK" }))
  vi.stubGlobal("fetch", fetch)
  if (kind === "topic") render().menu.onTopic({ id: "nap", name: "Nhung" })
  else render().file.onChange({ target: { files: [new File(["{}"], "a.json")] } })
  await vi.advanceTimersByTimeAsync(ms - 1)
  expect(render().conversation.busy).toBe(true)
  await vi.advanceTimersByTimeAsync(1)
  const view = render()
  expect(view.conversation.canSend).toBe(true)
  expect(view.file.disabled).toBe(false)
  expect(renderToStaticMarkup(kind === "topic" ? view.footer : view.bar)).toContain("Không kết nối được với máy chủ.")
  await view.conversation.onExample("Tiếp?")
  expect(fetch).toHaveBeenCalledTimes(2)
})

test.each(["lỗi mạng", "quá 45 giây"])("gửi %s giữ đúng thẻ và giá đã sửa, gửi thành công bỏ liên kết", async failure => {
  vi.useFakeTimers()
  const fetch = vi.fn().mockImplementationOnce((_, { signal }) => failure === "lỗi mạng"
    ? Promise.reject(new TypeError()) : new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason))))
    .mockResolvedValueOnce(Response.json({ intent: "clarify", message: "OK" }))
  vi.stubGlobal("fetch", fetch)
  vi.mocked(useEffect).mockImplementation(() => {})
  vi.mocked(useLayoutEffect).mockImplementation(() => {})
  vi.mocked(useCallback).mockImplementation(callback => callback)
  vi.mocked(useRef).mockImplementation(value => ({ current: value }))
  let question: Question = { ...moneyQuestion("r1"), text: "90k/m" }
  const runs = [{ id: "r2", done: true }, { id: "r1", done: true }]
  function render() {
    // useHealth sẵn sàng. Mảng cuối là các lượt đã chạy, còn danh mục, kế hoạch và hội thoại rỗng.
    let arrays = 0
    vi.mocked(useState).mockReturnValueOnce(["", vi.fn()]).mockImplementation((initial?: unknown) => {
      if (initial && typeof initial === "object" && "text" in initial) {
        return [question, next => { question = typeof next === "function" ? next(question) : next as Question }]
      }
      return [Array.isArray(initial) && ++arrays === 4 ? runs : initial, vi.fn()]
    })
    return NpcBot({ active: true, goTo: vi.fn() }).props.children
  }
  const pending = render()[1].props.onExample(question.text)
  await vi.advanceTimersByTimeAsync(44999)
  if (failure === "quá 45 giây") expect(question.text).toBe("")
  await vi.advanceTimersByTimeAsync(1)
  expect(question).toEqual({ text: "90k/m", runId: "r1" })
  await pending
  await render()[1].props.onExample(question.text)
  expect(question).toEqual({ text: "" })
  expect(fetch).toHaveBeenCalledTimes(2)
  for (const [, init] of fetch.mock.calls) {
    expect(JSON.parse(init.body)).toMatchObject({ text: "90k/m", run_id: "r1", tied: true })
  }
  render()[1].props.onMoney("r1")
  expect(question.runId).toBe("r1")
  const menu = render()[0].props.children[0]
  const select = menu.props.children[0].props.children[0]
  select.props.onChange({ target: { value: "another-plan" } })
  expect(question).toEqual({ text: moneyQuestion("r1").text })
})

test("thẻ mất kết nối có nút Nối lại, giữ nguyên mã lượt", () => {
  const lost = "Mất kết nối với NPC-Bot. Kết quả vẫn có trong danh sách kế hoạch."
  const retry = vi.fn()
  vi.mocked(useRef).mockImplementation(value => ({ current: value }))
  vi.mocked(useEffect).mockImplementation(() => {})
  vi.mocked(useLayoutEffect).mockImplementation(() => {})
  vi.mocked(useState).mockImplementation((value?: unknown) => [value === "" ? lost : value, retry])
  const [entry] = RunHistory({ turns: [], goTo: vi.fn(), runs: [{ id: "old", minutes: 1, after: 0,
    base: { mode: "one", limits: { table_len: null, max_sets: null, max_plies: null } } }] })
  type Button = ReactElement<{ children: string, onClick: () => void }>
  const card = entry as ReactElement<unknown, (props: unknown) => ReactElement<{ children: Button[] }>>
  const view = card.type(card.props)
  expect(renderToStaticMarkup(view)).toContain('data-run="old"')
  const button = view.props.children.find(child => child?.props?.children === "Nối lại")
  expect(button).toBeDefined()
  button!.props.onClick()
  expect(retry).toHaveBeenCalledWith(expect.any(Function))
})

// Mô phỏng vùng cuộn của một lượt dài, với câu trả lời nằm dưới lời người dùng 72 px.
function conversation(run = false) {
  const rect = (top: number) => ({ getBoundingClientRect: () => ({ top }) })
  const chat = {
    ...rect(100), scrollTop: 200, scrollHeight: 1200, clientHeight: 600, lastElementChild: {},
    querySelectorAll: (selector: string) => [
      rect(0), rect(selector.includes("[data-turn]") ? 250 : 322),
      ...(run && selector.includes("[data-run]") ? [rect(390)] : []),
    ],
  }
  const jump = vi.fn()
  let resize!: () => void
  vi.stubGlobal("ResizeObserver", class {
    constructor(callback: () => void) { resize = callback }
    observe() {}
    disconnect() {}
  })
  vi.mocked(useRef).mockImplementation(value => ({ current: value === null ? chat : value }))
  vi.mocked(useState).mockReturnValue([false, jump])
  vi.mocked(useLayoutEffect).mockImplementationOnce(effect => { effect() })
  const view = Conversation({
    history: [{ user: "Hỏi", bot: "Đáp" }], pending: "", busy: false, onTopic: vi.fn(), goTo: vi.fn(),
    runs: run ? [{ id: "r", after: 1, minutes: 1, base: {
      mode: "one", limits: { table_len: null, max_sets: null, max_plies: null },
    } }] : [],
  })
  const scroll = (top: number) => {
    chat.scrollTop = top
    view.props.children[0].props.onScroll({ currentTarget: chat })
  }
  return { chat, jump, resize, scroll, view }
}

test("căn đầu lượt hỏi thay vì đầu câu trả lời", () => {
  const { chat, view } = conversation()
  expect(chat.scrollTop).toBe(350)
  expect(renderToStaticMarkup(view)).toMatch(/data-turn="".*Bạn.*Hỏi.*data-answer="".*Đáp/)
})

test("thẻ chạy mới tự căn đầu thẻ", () => {
  expect(conversation(true).chat.scrollTop).toBe(490)
})

test("Xuống cuối chỉ hiện sau khi tự kéo lên, kể cả khi nội dung đổi chiều cao", () => {
  const { chat, jump, resize, scroll } = conversation()
  resize()
  scroll(chat.scrollTop)
  expect(jump).not.toHaveBeenCalledWith(true)
  scroll(450)
  expect(jump).toHaveBeenLastCalledWith(false)
  scroll(300)
  expect(jump).toHaveBeenLastCalledWith(true)
  resize()
  expect(jump).toHaveBeenLastCalledWith(true)
  scroll(600)
  expect(jump).toHaveBeenLastCalledWith(false)
  chat.scrollHeight += 200
  resize()
  expect(jump).toHaveBeenLastCalledWith(false)
})

test("trình duyệt tự bù vị trí khi thẻ co lại không bị coi là tự kéo lên", () => {
  const { chat, jump, scroll } = conversation()
  chat.scrollHeight -= 60
  scroll(chat.scrollTop - 60)
  expect(jump).not.toHaveBeenCalledWith(true)
  scroll(chat.scrollTop - 60)
  expect(jump).toHaveBeenLastCalledWith(true)
})

test("tự kéo lên vẫn được nhận sau khi thẻ phía dưới dài thêm", () => {
  const { chat, jump, resize, scroll } = conversation()
  chat.scrollHeight += 200
  resize()
  scroll(chat.scrollTop - 60)
  expect(jump).toHaveBeenLastCalledWith(true)
})
