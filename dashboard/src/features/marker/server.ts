import {
  ApiError, createPlan, getOption, getPlan, getPlanOrder, listPlans, startNest, stopPlan, uploadOrder, variantOrder, waitNest,
  type Key, type PlanStatus, type ServerOrder, type PlanRequest, type PlanRow,
} from "../../lib/api"
import { toServerOrder } from "../../lib/order"
import { sortedSizes, type Order, type Ratio } from "../../lib/plan"
import { includeEstimates, keyOf, orderOf } from "../../demo/orders"
import {
  activeMarker, blockedReason, cancelOpening, modes, getState, importOrder, isChanged, openMarker, openOrder, serverMarker, setLimits, setState, showOption, signature, toast, updateWork, type Curve, type Work,
} from "./store"
import { capLimit, lengthLimit, nextId, pliesLimit } from "./layout"
import { chosenPlan, choosePlan as pickPlan } from "./chosen"
import { announceResult } from "./motion"

const message = (error: unknown) => error instanceof Error ? error.message : "Không đọc được kết quả."
const rows = (q: Ratio) => sortedSizes(Object.keys(q)).filter(size => q[size] > 0).map(size => ({ size, quantity: q[size] }))
const input = (code: string) => ({ width: getState().settings[code].width, order: rows(getState().ordered[code]) })

// Khóa theo tệp gốc, không theo mã hàng có thể dùng lại. Chỉ thử lại khi mã đơn đã mất.
// Trạng thái: dùng chung lượt tải. Tiếp theo: kiểm tra mã đơn sau khởi động lại trên máy thi.
type Cache = { width?: number; upload?: Promise<ServerOrder>; last?: { signature: string; answer: Promise<ServerOrder> } }
const uploads = new WeakMap<Order, Cache>()

async function withOrder<T>(code: string, send: (order: ServerOrder) => Promise<T>): Promise<T> {
  const { base } = orderOf(code), { width, order } = input(code), ticket = getState().work[code].ticket
  const signature = JSON.stringify({ width, order })
  if (!(width > 0)) throw Error("File không có khổ vải, hãy nhập")
  const check = () => {
    if (ticket !== getState().work[code].ticket || base !== orderOf(code).base || signature !== JSON.stringify(input(code))) throw Error("Đơn đã thay đổi.")
  }
  for (let attempt = 0; ; attempt++) {
    const cache: Cache = uploads.get(base) ?? {}
    uploads.set(base, cache)
    // File thiếu W: lần nhập khổ đầu tiên xác định đơn gốc. Đổi tiếp phải qua /variant.
    cache.width ??= base.W || width
    const original = signature === JSON.stringify({ width: cache.width, order: rows(base.order) })
    if (cache.last?.signature !== signature) {
      cache.upload ??= uploadOrder(toServerOrder(base, base.order, cache.width))
      let uploaded: ServerOrder
      try {
        uploaded = await cache.upload
      } catch (error) {
        if (uploads.get(base) === cache) uploads.delete(base)
        throw error
      }
      check()
      if (cache.last?.signature !== signature) {
        const answer = original ? Promise.resolve(uploaded) : variantOrder(uploaded.order_id, width, order)
        cache.last = { signature, answer }
        answer.catch(() => { if (cache.last?.answer === answer) cache.last = undefined })
      }
    }
    const { answer } = cache.last
    try {
      const result = await answer
      if (cache.last?.answer !== answer) throw Error("Đã có yêu cầu mới.")
      check()
      if (!original && result.pieces.some(p => !orderOf(code).pieces.has(keyOf(code, p)))) includeEstimates(code, result.pieces)
      return await send(result)
    } catch (error) {
      check()
      if (!(error instanceof ApiError && error.status === 404) || attempt) throw error
      if (uploads.get(base) === cache) uploads.delete(base)
    }
  }
}
export const readyOrder = (code: string) => withOrder(code, async order => order)

const current = (code: string, ticket: symbol) => getState().work[code]?.ticket === ticket
const bestOf = (s: PlanStatus) => s.options.find(o => o.key === s.best)
export const bestEfficiency = (status?: PlanStatus) => status && bestOf(status)?.efficiency
const target = (w: Work, polling = false) => {
  // Màn tiến độ theo best. Khi xong, mở lại phương án người dùng đã chọn.
  if (polling && (w.status?.state === "queued" || w.status?.state === "running")) return bestOf(w.status)
  const chosen = w.planId && getState().choices[w.planId]
  return w.status?.options.find(o => o.key === chosen) ?? (w.status && bestOf(w.status))
}

function shownChoice(code: string) {
  const { work, choices } = getState(), { planId, detail } = work[code]
  return planId && detail ? { choices: { ...choices, [planId]: detail.key } } : {}
}

async function loadOption(code: string, refresh = false) {
  const work = getState().work[code], { planId, ticket } = work
  const row = target(work, refresh)
  if (!planId || !row) return
  const loading = Symbol(), before = chosenPlan(code)
  updateWork(code, { loading })
  const valid = () => current(code, ticket) && getState().work[code].loading === loading && target(getState().work[code], refresh)?.key === row.key
  try {
    const detail = await getOption(planId, row.key)
    if (valid()) {
      showOption(code, detail, refresh)
      // Một lựa chọn mới ở bước So sánh có thể đến trước khi sơ đồ tải xong.
      if (!refresh && chosenPlan(code) === before) pickPlan(code, { planId, option: detail.key })
    }
  } catch (error) {
    if (valid()) updateWork(code, { error: message(error), loading: undefined, retry: () => void choosePlan(row.key) }, shownChoice(code))
  }
}

export async function choosePlan(key: Key) {
  const { code, work, choices } = getState(), id = work[code].planId
  const reason = blockedReason("option")
  if (reason) return toast(reason)
  if (!id || !work[code].status?.options.some(o => o.key === key)) return toast("Chưa có phương án này.")
  cancelOpening()
  updateWork(code, { error: undefined, retry: undefined }, { choices: { ...choices, [id]: key } })
  await loadOption(code)
}

// Một vòng đọc tuần tự cho mỗi kế hoạch, độc lập với trang đang mở.
// Sau 5 lỗi liên tiếp, bỏ vé cũ và giữ mã để thử lại. Kiểm tra thêm khi tắt máy tính toán thật.
async function poll(code: string, ticket: symbol, previous?: Work, failures = 0) {
  if (!current(code, ticket)) return
  const finish = (error?: string) => {
    const work = getState().work[code]
    // Nếu lượt mới chưa có sơ đồ, giữ cùng nhau cả hình, số liệu và mã phương án trước.
    const keep = previous?.detail && !work.detail && !work.loading && (error || !work.status?.options.length)
    // Chỉ gửi lượt mới khi máy đã báo thất bại. Lỗi đọc thì mở lại đúng kế hoạch.
    const retry = !error ? undefined : work.status?.state === "failed" ? () => void startPlan(code, work.requested?.minutes)
      : !keep && work.retry ? work.retry : () => void restorePlan(id, work.wanted ?? 1, undefined, true)
    const stoppedEmpty = work.status?.state === "stopped" && !work.status.options.length
    updateWork(code, { ...(keep && previous), stoppedEmpty, ticket, busy: false, stopping: false, error, retry, loading: work.loading, paused: undefined })
  }
  const started = Date.now()
  const id = getState().work[code].planId!
  try {
    const status = await getPlan(id)
    if (!current(code, ticket)) return
    failures = 0
    const work = getState().work[code], best = bestEfficiency(status)
    const curve: Curve = best == null ? work.curve : [...work.curve, [status.elapsed_s, best]]
    const busy = status.state === "queued" || status.state === "running"
    const waited = status.state === "queued" ? status.elapsed_s : work.waited
    updateWork(code, { status, curve, waited, retry: undefined, error: status.state === "failed" ? status.step : undefined })
    const next = target(getState().work[code], true)
    if (!next && work.loading) updateWork(code, { loading: undefined })
    if (next && (!busy || next.key !== work.detail?.key || JSON.stringify(next) !== JSON.stringify(target(work, true)))) {
      await loadOption(code, true)
    }
    if (!current(code, ticket)) return
    if (!busy) {
      finish(getState().work[code].error)
      return
    }
  } catch (error) {
    if (!current(code, ticket)) return
    const retry = error instanceof ApiError && (error.status === 0 || error.status === 429 || error.status >= 500)
    if (!retry) return finish(message(error))
    if (++failures >= 5) {
      updateWork(code, { ticket: Symbol(), busy: false, stopping: false, loading: undefined,
        paused: { previous }, error: "Mất kết nối với máy tính toán" }, shownChoice(code))
      return
    }
    updateWork(code, { error: message(error), stopping: false })
  }
  setTimeout(() => void poll(code, ticket, previous, failures), Math.max(0, 1000 - (Date.now() - started)))
}

export function resumePlan() {
  const { code, work } = getState(), { paused, planId } = work[code]
  const reason = blockedReason("resume")
  if (reason || !paused || !planId) return toast(reason ?? "Chưa có kế hoạch.")
  const ticket = begin(code)
  updateWork(code, { submitting: false, warnings: work[code].warnings })
  return poll(code, ticket, paused.previous)
}

export function dismissPlan() {
  const { code, work } = getState(), { paused, detail } = work[code]
  const reason = blockedReason("dismiss")
  if (reason || !paused) return toast(reason ?? "Chưa có kế hoạch.")
  const previous = !detail && paused.previous?.detail ? paused.previous : undefined
  updateWork(code, { ...previous, ticket: Symbol(), loading: undefined, busy: false, paused: undefined, error: undefined,
    ...(!previous && !detail && { planId: undefined, status: undefined, wanted: undefined, restored: false }) })
}

function begin(code: string, nesting = false) {
  const ticket = Symbol(), state = getState()
  updateWork(code, { ticket, busy: true, stoppedEmpty: false, nesting, submitting: !nesting, error: undefined, retry: undefined, warnings: undefined, stopping: false, loading: undefined, elapsed: undefined, waited: undefined, paused: undefined }, {
    ...(state.work[code].loading && shownChoice(code)),
    ...(state.code === code && { selection: new Set<number>(), tab: "plans", solidTab: "plans" }),
  })
  return ticket
}
function failed(code: string, ticket: symbol, error: unknown, retry: () => void) {
  if (current(code, ticket)) updateWork(code, { busy: false, nesting: false, submitting: false, error: message(error), retry })
}

const planMinutes = (minutes: number) => Math.max(1, Math.min(60, Math.round(minutes)))

export function planSettings(code: string, pieces: ServerOrder["pieces"], minutes = getState().settings[code].minutes) {
  const { settings, limits } = getState(), { direction, forced } = settings[code]
  const angles: PlanRequest["angles"] = direction ? [] : pieces.filter(p => Object.hasOwn(forced, p.id))
    .map(({ size, id }) => ({ size, id, angle: forced[id] }))
  return { mode: modes[direction], limits: cappedLimits(limits[code]), max_minutes: planMinutes(minutes), angles }
}

// Kế hoạch cũ có thể vượt mức trần. Hạ số đó trước khi gửi để màn hình khớp với lượt chạy.
// Ô tự động giữ nguyên trên màn hình, cappedLimits mới điền mức trần vào yêu cầu.
function applyCaps(code: string) {
  const { max_plies, table_len } = getState().limits[code], high = [
    ...((table_len ?? 0) > lengthLimit ? ["bàn xuống mức tối đa 8 m"] : []),
    ...((max_plies ?? 0) > pliesLimit ? ["số lớp xuống mức tối đa 80"] : []),
  ]
  if (!high.length) return
  setLimits(code, { max_plies: max_plies && Math.min(max_plies, pliesLimit), table_len: table_len && Math.min(table_len, lengthLimit) })
  toast("Đã hạ " + high.join(", ") + ".")
}
const cappedLimits = (limits: PlanRequest["limits"]) => ({ ...limits,
  max_plies: capLimit("max_plies", limits.max_plies), table_len: capLimit("table_len", limits.table_len) })

export async function startPlan(code: string, minutes?: number) {
  const reason = blockedReason("plan", getState(), code)
  if (reason) return toast(reason)
  applyCaps(code)
  const { work, settings, limits, ordered } = getState()
  const changed = isChanged(code)
  const requested = { ...settings[code], minutes: planMinutes(minutes ?? settings[code].minutes) }
  const ticket = begin(code)
  pickPlan(code, undefined)
  try {
    const { plan_id } = await withOrder(code, async order => {
      if (!current(code, ticket)) throw Error("Đã có yêu cầu mới.")
      updateWork(code, { warnings: order.warnings })
      const name = work[code].serverOrderName ?? code
      const suffix = changed && !name.endsWith(", đã đổi") ? ", đã đổi" : ""
      const order_name = Array.from(name.trim()).slice(0, 120 - suffix.length).join("") + suffix || null
      return createPlan({ order_id: order.order_id, order_name, ...planSettings(code, order.pieces, requested.minutes) })
    })
    if (!current(code, ticket)) return
    updateWork(code, { planId: plan_id, signature: signature(code), requested, original: { limits: limits[code], ordered: ordered[code] }, wanted: undefined, restored: false,
      submitting: false, loading: undefined, detail: undefined, status: undefined, curve: [] })
    await poll(code, ticket, work[code])
  } catch (error) { failed(code, ticket, error, () => void startPlan(code, minutes)) }
}

export async function stopJob(code = getState().code) {
  const { planId, ticket, stopping, nesting, submitting, busy, saving } = getState().work[code]
  if (saving || !planId || !busy || stopping || nesting || submitting) return
  updateWork(code, { stopping: true })
  try { await stopPlan(planId) }
  catch (error) {
    if (current(code, ticket) && getState().work[code].busy) updateWork(code, { stopping: false, error: message(error) })
  }
}

export async function nest(code = getState().code, ratio?: Ratio | null, seconds?: number) {
  const sets = ratio === undefined ? activeMarker(getState())?.ratio : ratio
  const reason = blockedReason("nest", getState(), code, sets)
  if (reason || sets === undefined) return toast(reason ?? "Chưa chọn sơ đồ.")
  applyCaps(code)
  const state = getState(), previous = ratio === undefined ? activeMarker(state) : undefined
  const { max_sets, table_len } = cappedLimits(state.limits[code]), settings = state.settings[code]
  const maxSeconds = Math.max(5, Math.min(300, Math.round(seconds ?? settings.maxSeconds)))
  const ticket = begin(code, true)
  try {
    const { nest_id } = await withOrder(code, async order => {
      if (!current(code, ticket)) throw Error("Đã có yêu cầu mới.")
      updateWork(code, { warnings: order.warnings })
      return startNest({ order_id: order.order_id, mode: modes[settings.direction],
        ratio: sets && rows(sets).map(({ size, quantity }) => ({ size, sets: quantity })),
        max_sets, table_len, seconds: maxSeconds })
    })
    if (!current(code, ticket)) return
    const data = await waitNest(nest_id, undefined, elapsed => {
      if (current(code, ticket)) updateWork(code, { elapsed })
    })
    if (!current(code, ticket)) return
    const { markers, work } = getState()
    // Nhập lại tệp trong lúc giác đã mở phiên mới. Áp vào sơ đồ hiện có, không đưa phiên cũ trở lại.
    const live = previous && (markers.find(m => m.id === previous.id) ?? previous)
    const result = serverMarker(code, data, previous?.id ?? "m" + nextId(), undefined, live, work[code].elapsed, { ...settings, maxSeconds })
    const marker = { ...result, settings }
    if (previous) announceResult(marker, data)
    updateWork(code, { busy: false, nesting: false }, {
      markers: previous ? markers.map(m => m.id === previous.id ? marker : m) : [...markers, marker],
    })
    if (!previous && getState().code === code && getState().id === state.id) openMarker(marker.id)
  } catch (error) {
    failed(code, ticket, error, () => {
      if (previous && previous.id !== getState().id) return toast("Mở lại sơ đồ vừa giác để thử lại.")
      void nest(code, ratio, seconds)
    })
  }
}

let restoring: { id: string; wanted: number; ticket: symbol; request: Promise<void> } | undefined
type Original = Pick<PlanRow, "limits" | "max_minutes" | "mode"> & { order_name?: string | null; angles?: PlanRequest["angles"] }
export function restorePlan(id: string, n: number, original?: Original, refresh = false) {
  const source = getState().code
  const picked = chosenPlan(source)
  const sourceName = getState().work[source].serverOrderName ?? source
  if (refresh && original) {
    if (original.order_name?.replace(/, đã đổi$/, "") === sourceName.replace(/, đã đổi$/, "")) pickPlan(source, undefined)
    const { [id]: _, ...choices } = getState().choices
    setState({ choices })
  }
  const known = Object.entries(getState().work).find(([, w]) => w.planId === id)
  if (known) {
    const [code, work] = known, target = id + "-" + n
    if (restoring?.id !== id) restoring = undefined
    if (getState().code !== code) openOrder(code)
    if (getState().markers.some(m => m.id === target)) openMarker(target)
    if (work.busy || work.loading || work.paused) updateWork(code, { wanted: n })
    if (refresh && !work.busy && !work.loading && !work.paused) {
      if (original) pickPlan(code, undefined)
      const ticket = begin(code)
      updateWork(code, { submitting: false, wanted: n })
      return poll(code, ticket)
    }
    if (!refresh && picked?.planId === id && source !== code) pickPlan(code, picked)
    const choice = chosenPlan(code)
    if (!refresh && choice && choice.planId !== id) pickPlan(code, undefined)
    if (!work.busy && !work.loading && !work.paused && choice?.planId === id && choice.option !== work.detail?.key) {
      return choosePlan(choice.option)
    }
    return Promise.resolve()
  }
  if (restoring?.id === id) {
    restoring.wanted = n
    return restoring.request
  }
  setState({ restoreFailure: undefined })
  const ticket = Symbol(), request = restore(id, ticket, original)
  restoring = { id, request, wanted: n, ticket }
  return request
}

async function restore(id: string, restoreTicket: symbol, original?: Original) {
  const initial = getState(), hash = globalThis.location?.hash
  // Lượt nền có thể vừa tạo sơ đồ đầu tiên trong lúc địa chỉ vẫn trỏ đến kế hoạch cần mở.
  const valid = () => restoring?.ticket === restoreTicket && getState().code === initial.code
    && current(initial.code, initial.work[initial.code].ticket)
    && (globalThis.location?.hash.startsWith("#giac/" + id + "-")
      || globalThis.location?.hash === hash && getState().id === initial.id)
  try {
    const order = await getPlanOrder(id)
    // Liên kết mở thẳng không đi qua bảng lịch sử. Giữ null cho giới hạn tự động.
    if (!original) original = (await listPlans()).find(row => row.plan_id === id)
    if (!valid()) return
    const estimated = order.warnings.flatMap(line => line.match(/^Cỡ (.+) được ước tính/)?.[1] ?? [])
    const file = { W: order.width, pieces: order.pieces, estimated,
      order: Object.fromEntries(order.order.map(r => [r.size, r.quantity])) }
    const code = importOrder(original?.order_name || id, file, true), ticket = begin(code)
    const from = chosenPlan(initial.code)
    const choice = from?.planId === id ? from : chosenPlan(code)
    if (choice?.planId === id) {
      if (chosenPlan(code) !== choice) pickPlan(code, choice)
      updateWork(code, {}, { choices: { ...getState().choices, [id]: choice.option } })
    } else if (choice) pickPlan(code, undefined)
    const signature = JSON.stringify(input(code)), answer = Promise.resolve(order)
    const base = orderOf(code).base
    uploads.set(base, estimated.length ? { last: { signature, answer } } : { upload: answer, last: { signature, answer } })
    const { settings, limits } = getState()
    const forced = Object.fromEntries((original?.angles ?? []).map(a => [a.id, a.angle]))
    const requested = original ? { ...settings[code], forced, minutes: original.max_minutes,
      direction: modes.indexOf(original.mode) as 0 | 1 | 2,
      maxPlies: original.limits.max_plies ?? Infinity, maxLength: original.limits.table_len ?? Infinity } : settings[code]
    updateWork(code, { planId: id, serverOrderName: original?.order_name ?? undefined, requested, original: { limits: original?.limits ?? limits[code], ordered: getState().ordered[code] }, submitting: false, restored: true, wanted: restoring!.wanted, warnings: order.warnings }, original ? {
      limits: { ...limits, [code]: original.limits },
      settings: { ...settings, [code]: requested },
    } : {})
    await poll(code, ticket)
  } catch (error) {
    if (valid()) setState({ restoreFailure: { id, reason: message(error) } })
  } finally {
    if (restoring?.ticket === restoreTicket) restoring = undefined
  }
}
