import { directions } from "../marker/presets"
import type { Chosen } from "../marker/chosen"
import { num } from "../../lib/format"
import { capLimit, lengthLimit, pliesLimit } from "../marker/layout"

export type Tab = "list" | "order" | "marker" | "compare" | "cost" | "report"
export const modeNames = { one: directions[2].name, set: directions[1].name, free: directions[0].name }
export type Mode = "one" | "set" | "free"
type State = "queued" | "running" | "done" | "stopped" | "failed"
export type Plan = {
  plan_id: string, order_name: string | null, name: string, state: State, mode: Mode, limits?: Settings["limits"]
  total_m?: number | null, best?: Chosen["option"] | null, option?: Chosen["option"]
}
type Context = { option?: Chosen["option"] | null, fabric_price?: number | null, approved?: boolean }
type Guidance = { option?: Plan["option"], intent: "cost" | "advise" | "greet", message: string, facts: string[], tab: Tab | null }
type Order = { width: number, order: { size: string, quantity: number }[] }
export type OrderPreview = {
  intent: "order", before: Order, after: Order
  change: { order_id: string, width: number | null, order: Order["order"] | null }
}
export type Selection = Plan | { order_id: string, name: string, data?: Order, uploaded?: boolean }
export type SelectionSnapshot = { selection: Selection | undefined, revision: number }
export type ChatTarget = { plan: Plan, list: Plan[] } | { code: string }
export type ChatChoice = { target: ChatTarget, counter: number }
export const nextChatChoice = (previous: ChatChoice | undefined, target: ChatTarget): ChatChoice =>
  ({ target, counter: (previous?.counter ?? 0) + 1 })
export type Source = { plan_id: string | null, order_id: string | null }
export type Topic = { id: string, name: string }
export type CatalogTopic = Topic & { group: string }
export type Explanation = {
  intent: "explain", message: string, topics: Topic[], related: Topic[], facts: string[], tab: Tab | null
}
export type Choice = {
  intent: "choose", message: string, title: string, tab: "compare" | null
  price: number | null, best: string | null, warning: string | null
  rows: {
    key: string, label: string, total_m: number | null, markers: number | null, spreads: number | null, amount: number | null
  }[]
}
export type Waste = {
  intent: "waste", message: string, title: string, tab: null
  plan_id: string, option: "A" | "B" | "C", marker_id: number | null
  rows: {
    marker_id: number, sets: string, plies: number, length_m: number, efficiency: number, waste_m: number
  }[]
}
export type Exchange = {
  option?: Plan["option"]
  one_way?: boolean
  guidance?: Guidance
  choice?: Choice
  waste?: Waste
  user: string, bot: string, refused?: boolean, explanation?: Pick<Explanation, "facts" | "related" | "tab">
}
export type Settings = {
  mode: Mode
  limits: { table_len: number | null, max_plies: number | null, max_sets: number | null }
}
export type Goal = { kind: "total" | "saving_m" | "saving_percent", value: number }
export function goalLine(goal: Goal) {
  const value = goal.value.toLocaleString("vi-VN")
  if (goal.kind === "total") return `Mục tiêu: tổng lượng vải không quá ${value} m.`
  if (goal.kind === "saving_m") return `Mục tiêu: tiết kiệm ít nhất ${value} m vải.`
  return `Mục tiêu: giảm ít nhất ${value}% lượng vải.`
}

export type Proposal = ({ intent: "goal", goal: Goal } | { intent: "set" | "compare" | "find", goal?: never }) & {
  one_way?: boolean
  current: Settings
  base: Settings
  scenarios: { id: string, label: string, settings: Settings, warning: string | null }[]
  notes: { target: string, field: Limit, text: string }[]
}
type Reply = { message: string } & (Proposal | Explanation | Guidance | Choice | Waste | OrderPreview | { intent: "navigate", tab: Tab, option?: Plan["option"] } | { intent: "clarify" | "refuse" })
export type Trial = {
  goal?: Goal
  request_id: string
  minutes: number
  base: Settings
  scenarios: { id: string, settings: Settings }[]
}
export type Progress = {
  goal?: Goal
  reached_id?: string | null
  state: "running" | "done"
  items: {
    plan_id: string | null, id: string, label: string, state: State | "waiting" | "skipped", elapsed_s: number, queue_place: number, error: string | null
    total_m: number | null, delta_m: number | null, efficiency: number | null
    markers: number | null, spreads: number | null, verdict: "less" | "more" | "unclear" | "none" | null
  }[]
  best: string | null
  conclusion: string | null
}

export type SubmittedRun = Pick<Trial, "base" | "minutes" | "goal"> & { id: string }

// Mã có thể trùng lại khi người dùng chuyển A → B → A.
export function acceptReply(sent: SelectionSnapshot, current: SelectionSnapshot) {
  if (sent.revision !== current.revision) return false
  const a = sent.selection, b = current.selection
  if (!a || !b) return a === b
  return "plan_id" in a
    ? "plan_id" in b && a.plan_id === b.plan_id
    : !("plan_id" in b) && a.order_id === b.order_id
}

export function selectionSource(selected?: Selection): Source {
  return selected && "plan_id" in selected
    ? { plan_id: selected.plan_id, order_id: null }
    : { plan_id: null, order_id: selected?.order_id ?? null }
}

export const selectable = (plan: Plan) => plan.state !== "queued" && plan.state !== "running"
export const firstPlan = (plans: Plan[]) => plans.find(selectable)
export function refreshSelection(selected: Selection | undefined, plans: Plan[]) {
  if (selected && !("plan_id" in selected)) return selected
  return plans.find(p => p.plan_id === selected?.plan_id && selectable(p)) ?? firstPlan(plans)
}

// Only the current editor ticket can identify a renamed order without matching its name.
export function orderPlan(plans: Plan[], code: string, chosen?: Chosen, approved?: Chosen, editorId?: string,
  selected?: Selection, inConversation = false): Selection | undefined {
  if (selected && !("plan_id" in selected) && (selected.uploaded || inConversation)) return selected
  if (selected && "plan_id" in selected && inConversation) {
    const current = plans.find(row => row.plan_id === selected.plan_id)
    if (!current) throw new Error("Không tìm thấy kế hoạch đang trao đổi.")
    return { ...current, option: chosen?.planId === current.plan_id ? chosen.option : selected.option }
  }
  const own = plans.filter(p => p.order_name === code || p.plan_id === editorId)
  for (const pick of [chosen, approved]) {
    const row = pick && own.find(p => p.plan_id === pick.planId)
    if (row && pick) return { ...row, option: pick.option }
  }
  return own.find(p => p.plan_id === editorId) ?? own.filter(p => selectable(p) && p.best && Number.isFinite(p.total_m))
    .sort((a, b) => a.total_m! - b.total_m!)[0]
}

export const expectedMinutes = (trial: Trial) => trial.minutes * (1 + trial.scenarios.length)

// elapsed_s của engine gồm cả thời gian chờ. Mỗi lần chạy có đồng hồ riêng.
export function progressClock(minutes: number) {
  const starts = new Map<string, number>()
  return ({ id, state }: Pick<Progress["items"][number], "id" | "state">, now: number) => {
    if (state !== "running") return { seconds: 0, percent: state === "queued" || state === "waiting" ? 0 : 100 }
    const start = starts.get(id) ?? now
    starts.set(id, start)
    const seconds = Math.floor((now - start) / 1000)
    return { seconds, percent: Math.min(100, Math.floor(seconds * 100 / (minutes * 60))) }
  }
}

export function metresToMm(text: string) {
  const value = text.trim().replace(",", ".")
  if (!value) return null
  return /^\d*\.?\d+$/.test(value) ? Number(value + "e3") : NaN
}

export const limits = ["table_len", "max_plies", "max_sets"] as const
export type Limit = typeof limits[number]
export type Edits = Record<Limit, string> & { mode: Mode | "" }
export type Draft = {
  one_way?: boolean
  goal?: Goal
  request_id: string
  sent: boolean
  earlier?: boolean
  minutes: number
  current: Settings
  base: Edits
  scenarios: { id: string, label: string, warning: string | null, enabled: boolean, settings: Edits }[]
  notes: Proposal["notes"]
}

// Chỉ cấp mã khi nhận hoặc sửa bản nháp. Giữ mã nếu mất phản hồi của /run.
export function revise(draft: Omit<Draft, "request_id" | "sent"> | Draft): Draft {
  return { ...draft, request_id: crypto.randomUUID(), sent: false, earlier: false }
}

// Đơn mới để tự động, kế hoạch cũ có thể vượt mức trần. draft.current giữ số cũ để hiện, lượt chạy dùng mức trần.
const capped = ({ mode, limits }: Settings): Settings => ({ mode, limits: { ...limits,
  table_len: capLimit("table_len", limits.table_len), max_plies: capLimit("max_plies", limits.max_plies) } })

export function createDraft(reply: Proposal) {
  return revise({
    one_way: reply.one_way,
    goal: reply.goal,
    current: reply.current, base: editSettings(capped(reply.base)), notes: reply.notes, minutes: 1,
    scenarios: reply.scenarios.map(s => ({ ...s, enabled: true, settings: editSettings(capped(s.settings)) })),
  })
}

export function editTarget(draft: Draft, target: string, values: Edits) {
  const before = target === "base" ? draft.base : draft.scenarios.find(s => s.id === target)?.settings
  if (!before) return draft
  const notes = draft.notes.filter(n => n.target !== target || before[n.field] === values[n.field])
  if (target === "base") return revise({ ...draft, base: values, notes })
  const scenarios = draft.scenarios.map(s => s.id === target ? { ...s, settings: values } : s)
  return revise({ ...draft, scenarios, notes })
}

// Giữ chuỗi đang nhập (kể cả dấu phẩy cuối). Ô trống: số bộ là tự động, bàn và số lớp là mức trần.
export function editSettings({ mode, limits }: Settings): Edits {
  const { table_len, max_plies, max_sets } = limits
  return {
    mode,
    table_len: table_len == null ? "" : String(table_len / 1000).replace(".", ","),
    max_plies: max_plies == null ? "" : num(max_plies).replaceAll(".", ""),
    max_sets: max_sets == null ? "" : num(max_sets).replaceAll(".", ""),
  }
}

export function readLimit(key: Limit, text: string) {
  if (!text.trim()) return capLimit(key, null)
  if (key === "table_len") {
    const mm = metresToMm(text)
    return mm && mm > 0 && mm <= lengthLimit ? mm : NaN
  }
  const value = Number(text)
  return /^\d+$/.test(text) && value > 0 && value <= (key === "max_plies" ? pliesLimit : 100) ? value : NaN
}

export function readSettings(edits: Edits, sourceMode: Mode): Settings | null {
  const values = {
    table_len: readLimit("table_len", edits.table_len),
    max_plies: readLimit("max_plies", edits.max_plies),
    max_sets: readLimit("max_sets", edits.max_sets),
  }
  if (Object.values(values).some(Number.isNaN)) return null
  return { mode: edits.mode || sourceMode, limits: values }
}

export function followUpSettings(draft: Draft | null, sourceMode: Mode) {
  if (draft?.goal && draft.sent) return draft.current
  return draft && readSettings(draft.base, sourceMode)
}

export function buildTrial(draft: Draft, sourceMode: Mode): Trial | null {
  const shared = readSettings(draft.base, sourceMode)
  if (!shared || (draft.one_way && shared.mode !== "one")) return null
  // Hai thiết lập như nhau chỉ chạy một lượt, giống quy tắc của máy chủ.
  const scenarios: Trial["scenarios"] = []
  for (const scenario of draft.scenarios) {
    if (!scenario.enabled) continue
    const settings = readSettings(scenario.settings, sourceMode)
    if (!settings || (draft.one_way && settings.mode !== "one")) return null
    if ([shared, ...scenarios.map(s => s.settings)].every(s => changedFields(s, settings).length)) scenarios.push({ id: scenario.id, settings })
  }
  if (draft.goal) {
    if (!scenarios.length) return null
    return { request_id: draft.request_id, minutes: draft.minutes, goal: draft.goal, base: shared, scenarios }
  }
  // Chỉ đổi mốc của lượt chạy. Câu hỏi tiếp theo vẫn dùng draft.base.
  // Không tạo lượt gốc với hướng không dùng được cho vải này.
  const current = capped(draft.current)
  const direct = !draft.scenarios.some(s => s.enabled) && (!draft.one_way || current.mode === "one") &&
    changedFields(current, shared).length > 0
  if (direct) scenarios.push({ id: "S1", settings: shared })
  return { request_id: draft.request_id, minutes: draft.minutes, base: direct ? current : shared, scenarios }
}

export function changedFields(before: Settings, after: Settings): (keyof Edits)[] {
  return [
    ...(before.mode === after.mode ? [] : ["mode" as const]),
    ...limits.filter(key => before.limits[key] !== after.limits[key]),
  ]
}

const connectionError = "Không kết nối được với máy chủ."

export async function request<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, { cache: "no-store", ...init }).catch(() => {
    throw new Error(connectionError)
  })
  const data = await response.json().catch(() => null)
  if (init.signal?.aborted) throw new Error(connectionError)
  if (!response.ok || !data) {
    throw Object.assign(new Error(data?.error || "Máy chủ không trả về dữ liệu hợp lệ."), { status: response.status })
  }
  return data
}

async function post<T>(url: string, body: string | File, timeout: string | AbortSignal) {
  const init = { method: "POST", headers: { "Content-Type": "application/json" }, body }
  if (typeof timeout !== "string") return request<T>(url, { ...init, signal: timeout })
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), 45000)
  try {
    return await request<T>(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (controller.signal.aborted) throw new Error(timeout)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export async function plans(signal: AbortSignal) {
  const list = await request<Plan[]>("/api/final/plans?sort=new", { signal })
  if (!Array.isArray(list) || list.some(row => !row?.plan_id || !row.state || !row.mode)) {
    throw new Error("Máy chủ không trả về dữ liệu hợp lệ.")
  }
  return list
}
export type Uploaded = Order & { order_id: string, warnings?: string[] }
export function variant({ order_id, width, order }: OrderPreview["change"]) {
  return post<Uploaded>("/api/final/orders/" + encodeURIComponent(order_id) + "/variant",
    JSON.stringify({ width, order }), AbortSignal.timeout(60000))
}
export const planWarnings = async (id: string, signal: AbortSignal) =>
  (await request<Uploaded>("/api/final/plans/" + encodeURIComponent(id) + "/order", { signal })).warnings ?? []
export const upload = (file: File) => post<Uploaded>("/api/final/orders", file, AbortSignal.timeout(60000))
export const health = (signal: AbortSignal) =>
  request<{ ready: boolean, reason: "no_key" | "budget" | "model" | null }>("/api/ai/health", { signal })
export const topics = (signal: AbortSignal) => request<CatalogTopic[]>("/api/ai/topics", { signal })
export const topicAnswer = (id: string, planId: string | null) =>
  request<Explanation>("/api/ai/topics/" + encodeURIComponent(id) + (planId ? "?plan_id=" + encodeURIComponent(planId) : ""),
    { signal: AbortSignal.timeout(15000) })

export type Question = { text: string, runId?: string }
export const moneyQuestion = (runId: string): Question => ({
  text: "Vải 85 nghìn một mét thì tiết kiệm bao nhiêu?", runId,
})
export const editQuestion = (current: Question, text: string): Question =>
  text.trim() ? { ...current, text } : { text }

// A price clarification belongs to the selected card even if a newer run finishes.
// Only an answer with money consumes that tie. Source changes reset both states.
export function pendingAfterReply(question: Question, preview: OrderPreview | null, reply: Reply) {
  const answered = (reply.intent === "choose" && reply.price != null) ||
    (reply.intent === "cost" && reply.tab === "cost" && !!reply.facts?.length)
  return {
    runId: answered ? undefined : question.runId,
    preview: reply.intent === "order" ? reply : preview,
  }
}

// Danh sách theo thứ tự gửi mới nhất trước, dù lượt cũ có thể xong sau.
export function runTarget(runs: { id: string, done?: boolean }[], question: Question) {
  const index = runs.findIndex(r => r.done && (!question.runId || r.id === question.runId))
  if (index >= 0) return { id: runs[index].id, number: runs.length - index }
}

export function chatTurn(user: string, reply: Reply, draft: Draft | null = null, runNumber?: number) {
  const exchange: Exchange = { user, bot: reply.message }
  if ("option" in reply && reply.option) exchange.option = reply.option
  if (reply.intent === "cost" || reply.intent === "advise" || reply.intent === "greet") exchange.guidance = reply
  if (reply.intent === "waste") exchange.waste = reply
  if (reply.intent === "choose") {
    if (reply.tab && (reply.best === "A" || reply.best === "B" || reply.best === "C")) exchange.option = reply.best
    exchange.choice = !reply.tab && runNumber ? { ...reply, title: "Lượt " + num(runNumber) } : reply
  }
  if (reply.intent === "refuse") exchange.refused = true
  if (reply.intent === "explain") {
    const { facts, related, tab } = reply
    exchange.explanation = { facts, related, tab }
  }
  const proposal = reply.intent === "set" || reply.intent === "compare" || reply.intent === "find" ||
    reply.intent === "goal" ? reply : null
  // Bỏ qua bản nháp vẫn giữ loại vải của đề xuất gần nhất trong cuộc trò chuyện.
  if (proposal) exchange.one_way = proposal.one_way ?? false
  // Hỏi lại chỉ đổi nhãn, giữ mã để thử lại cùng lượt chạy.
  const earlier = reply.intent === "clarify" && draft && !draft.sent
  return {
    exchange,
    destination: reply.intent === "navigate" ? reply.tab : null,
    proposal,
    draft: proposal ? createDraft(proposal) : earlier ? { ...draft, earlier: true } : draft,
  }
}

export function ask(source: Source, text: string, draft: Settings | null, previous: Exchange[], run_id?: string, tied?: boolean, order?: Order, context?: Context) {
  return post<Reply>("/api/ai/ask", JSON.stringify({
    ...source, text, draft, run_id, tied, order, approved: context?.approved,
    turn_count: previous.length > 2 ? previous.length : undefined,
    option: context?.option ?? undefined, fabric_price: context?.fabric_price ?? undefined,
    one_way: previous.findLast(p => p.one_way !== undefined)?.one_way || undefined,
    previous: previous.filter(p => p.user && !p.refused).slice(-2).map(({ user, bot, choice, waste, explanation, guidance }) => ({
      user, bot: waste ? "Đã chỉ ra sơ đồ thừa nhiều vải nhất." :
        choice ? "Đã so các phương án." :
        guidance?.intent === "cost" ? "Đã trả lời về chi phí." :
        guidance?.intent === "advise" ? "Đã hướng dẫn bước tiếp theo." :
        explanation?.facts.length ? "Đã giải thích kết quả." : bot.replace(/(kế hoạch đang chọn) \([\d.,]+ m\)/, "$1").slice(0, 500),
    })),
  }), connectionError)
}

export function run(source: Source, trial: Trial, name?: string) {
  const order_name = !source.plan_id && name ? [...name.trim()].slice(0, 120).join("") : undefined
  return post<{ run_id: string }>("/api/ai/run", JSON.stringify({ ...source, ...trial, order_name }),
    "Máy chủ chưa trả lời. Bấm Chạy thử để thử lại, lượt cũ không bị chạy hai lần.")
}

export const missingRun = "Lượt chạy này không còn trên máy chủ. Kết quả vẫn có trong danh sách kế hoạch."
export const disconnected = "Mất kết nối với NPC-Bot. Kết quả vẫn có trong danh sách kế hoạch."
const progressTimeoutMs = 60000

export function pollProgress(id: string, receive: (value: Progress) => void, failed: (message: string) => void) {
  // Đồng hồ riêng để dừng đúng hạn ngay cả khi đang chờ phản hồi.
  let due = 0
  let deadline: ReturnType<typeof setTimeout>
  const wait = (ms: number) => {
    due = Date.now() + ms
    deadline = setTimeout(expire, ms)
  }
  const expire = () => {
    // Trễ hẹn nhiều là do trang hoặc máy vừa ngủ. Đợi thêm một nhịp hỏi máy chủ.
    if (Date.now() - due > 3000) return wait(15000)
    stop()
    failed(disconnected)
  }
  wait(progressTimeoutMs)
  const stop = poll(1000, signal => request<Progress>("/api/ai/run/" + encodeURIComponent(id), { signal }), value => {
    if (value.state !== "running" && value.state !== "done") throw new Error()
    receive(value)
    clearTimeout(deadline)
    if (value.state === "done") return true
    wait(progressTimeoutMs)
    return false
  }, error => {
    const missing = error.status === 404
    if (missing) clearTimeout(deadline)
    failed(missing ? missingRun : "Mất kết nối, đang thử lại")
    return missing
  })
  return () => {
    clearTimeout(deadline)
    stop()
  }
}

// Chỉ hẹn lần tiếp theo khi yêu cầu trước đã xong. Trả về true để dừng.
export function poll<T>(ms: number, load: (signal: AbortSignal) => Promise<T>,
  receive: (value: T) => boolean, failed: (error: Error & { status?: number }) => boolean | void) {
  const controller = new AbortController()
  const { signal } = controller
  let timer: ReturnType<typeof setTimeout>
  async function check() {
    try {
      const value = await load(AbortSignal.any([signal, AbortSignal.timeout(10000)]))
      if (signal.aborted || receive(value)) return
    } catch (error) {
      if (signal.aborted || failed(error as Error)) return
    }
    timer = setTimeout(check, ms)
  }
  void check()
  return () => {
    controller.abort()
    clearTimeout(timer)
  }
}
