import { useSyncExternalStore } from "react"
import { getPlan } from "../../lib/api"
import { currentOption, fingerprint, newId, runLog, type Run } from "./runLog"
export type { Run } from "./runLog"
import { fromPlacements } from "./placements"
import { announceResult, appliedEfficiency } from "./motion"
import { scheduleCheck } from "./editing"
import type { CheckResult, Key, Limits, Marker as ServerMarker, OptionDetail, PlanStatus } from "../../lib/api"
import { num } from "./format"
import { addPast, loadPast, storePast, type PastOrder } from "./pastOrders"
import {
  defaults, efficiencyOf, fabricOf, findProblems, findSpot, isValid, lengthOf, nextId, setsPerPly, shapeOf, slideDistance,
  turn, usableWidth, forcedAngle, type Angle, type Item, type Settings,
} from "./layout"
import { sortedSizes, type Order, type Point, type Ratio, type Size } from "../../lib/plan"
import { addOrder, identityOf, includeEstimates, keyOf, matchingOrder, orderOf, orders, pieces, sameOrderFile, samples, setSizes, type DemoOrder } from "../../demo/orders"

export const modes = ["free", "set", "one"] as const
export type Curve = [seconds: number, efficiency: number][]
export type Snapshot = { session: string; layout: string; draftId?: string; detached?: boolean; spreads: number[]; plies: number; items: Item[]; run: string; dirty: boolean }
export type Marker = Snapshot & {
  id: string
  code: string
  name: string
  option?: Key
  markerId: number
  accepted?: string
  validation?: { result?: CheckResult; error?: string }
  ratio: Ratio
  settings: Settings
  undo: Snapshot[]
  redo: Snapshot[]
  filling: boolean
}
export type Work = {
  ticket: symbol
  busy: boolean
  planId?: string
  serverOrderName?: string
  signature?: string
  requested?: Settings
  original?: { limits: Limits; ordered: Ratio }
  paused?: { previous?: Work }
  retry?: () => void
  saving?: boolean
  status?: PlanStatus
  detail?: OptionDetail
  curve: Curve
  error?: string
  warnings?: string[]
  stopping?: boolean
  stoppedEmpty?: string
  loading?: symbol
  wanted?: number
  nesting?: boolean
  submitting?: boolean
  restored?: boolean
  elapsed?: number
  /** Mốc elapsed_s khi bắt đầu tìm, gồm lượt trước và thời gian chờ. */
  waited?: number
}
export type Status = "running" | "done"
export type ImportRow = { name: string; code: string } | { name: string; error: string }
export type Tool = "select" | "ruler"
export type Command = "butt" | "turn" | "group" | "lock" | "tray" | "compact"
export type State = {
  markers: Marker[]
  id: string
  selection: ReadonlySet<number>
  tool: Tool
  solid: boolean
  tab: "piece" | "plans" | "run"
  solidTab: "layers" | "plans"
  code: string
  restoreFailure?: { id: string; reason: string }
  choices: Record<string, Key>
  settings: Record<string, Settings>
  limits: Record<string, Limits>
  work: Record<string, Work>
  /** Bàn trải đang xem trong 3D và số lớp đã trải, null là trải hết. */
  table: number
  layers: number | null
  highlight: Size | null
  grain: boolean
  /** Bước nhích bằng phím mũi tên, mm. */
  nudge: number
  toast: { text: string; undo?: () => void; action?: string } | null
  /** Số lượng đặt theo mã hàng. */
  ordered: Record<string, Ratio>
  single: Record<string, { sets: Ratio; automatic: boolean }>
  /** Giá vải theo mã hàng, đồng mỗi mét. */
  prices: Record<string, number>
  /** Các đơn đã chốt, mới nhất đứng đầu. */
  past: PastOrder[]
  imports: ImportRow[]
  /** Bộ lọc và các mã đang mở ra trong danh sách, giữ lại khi mở một sơ đồ rồi quay về. */
  list: { query: string; status: Status | null; open: ReadonlySet<string> }
}

const pick = ({ items, run, dirty, spreads, plies, detached, layout, draftId, session }: Marker): Snapshot =>
  ({ items, run, dirty, spreads, plies, detached, layout, draftId, session })
const historyLimit = 80

/* ---------- lần chạy ---------- */
function record(marker: Marker, kind: Run["kind"], data?: ServerMarker, seconds?: number): Omit<Run, "at"> {
  const { settings, code, items, markerId, name, ratio, layout } = marker
  const work = state.work[code], order = orderOf(code), width = usableWidth(settings)
  const length = data ? data.length_m * 1000 : lengthOf(pieces, items)
  const planId = kind === "plan" ? work.planId : planOwner(marker)
  const source = data ?? work.detail?.markers.find(m => m.marker_id === markerId)
  const version = planId && source ? fingerprint(source) : undefined
  const records = runLog.read()
  const id = kind === "draft" || kind === "hand" ? marker.draftId ?? newId() : newId()
  const estimates = order.pieceList.filter(p => p.estimated).map(({ id, size, quantity, points }) =>
    ({ id, size, quantity, vertices: points }))
  return {
    id, layout, kind, code, name, orderName: order.name, markerId, ratio, items, settings, width, length, seconds,
    planId, option: planId ? marker.option : undefined, fingerprint: version, spreads: data?.spreads ?? marker.spreads,
    number: records.filter(r => r.code === code && r.name === name && r.kind === kind).length + 1,
    signature: (kind === "plan" ? work.signature : undefined) ?? signature(code),
    efficiency: data?.efficiency ?? efficiencyOf(pieces, items, length, width),
    limits: kind === "plan" && work.original ? work.original.limits : state.limits[code],
    ordered: kind === "plan" && work.original ? work.original.ordered : state.ordered[code],
    base: order.base, estimates, orderIdentity: identityOf(order), serverOrderName: work.serverOrderName,
  }
}

function addRun(marker: Marker, kind: Run["kind"], seconds: number | undefined, items: Item[], data: ServerMarker): Marker {
  const fresh = record({ ...marker, items }, kind, data, seconds)
  const existing = kind === "plan" && fresh.planId && runLog.read().find(r => r.layout === fresh.layout
    && r.fingerprint === fresh.fingerprint && r.kind !== "draft")
  const run = existing || runLog.put(fresh, marker.session)
  return { ...marker, validation: undefined, accepted: marker.spreads.length ? run.id : marker.accepted,
    items: remap(run, marker.code), run: run.id, draftId: undefined, dirty: false }
}

// Chỉ ghi lúc kết thúc thao tác, không ghi từng bước di chuột hay mỗi lần kiểm tra.
function finishEdit(id: string) {
  const marker = state.markers.find(m => m.id === id)
  if (!marker) return
  if (marker.dirty) {
    const draft = runLog.put(record(marker, "draft"), marker.session)
    if (marker.draftId !== draft.id) patch(m => ({ ...m, draftId: draft.id }), id)
  } else if (marker.draftId) {
    const draft = runLog.get(marker.draftId)
    if (draft?.kind === "draft" && draft.owner === marker.session) runLog.put({ ...draft, resume: false }, marker.session)
  }
  scheduleCheck(id)
}

export const runName = ({ kind, number }: Run) =>
  kind === "plan" ? "Bản phương án" : kind === "draft" ? "Bản nháp" : kind === "hand" ? `Chỉnh tay ${number}` : `Lần ${number}`

const idle = (): Work => ({ ticket: Symbol(), busy: false, curve: [] })
const initialLimits = (): Limits => ({ max_plies: defaults.maxPlies, max_sets: null, table_len: defaults.maxLength })
const byCode = <T,>(value: (order: DemoOrder) => T) => Object.fromEntries(orders.map(o => [o.code, value(o)]))

/* ---------- kho trạng thái ---------- */
export const firstState = (): State => ({
  markers: [], id: "", code: orders[0].code, selection: new Set(), tool: "select", solid: false, tab: "plans", solidTab: "plans",
  table: 0, layers: null, highlight: null, grain: true, nudge: 10, toast: null, prices: {},
  restoreFailure: undefined, choices: {}, settings: byCode(o => ({ ...defaults, width: o.width })), limits: byCode(initialLimits), work: byCode(idle),
  ordered: byCode(o => o.ordered), single: byCode(() => ({ sets: {}, automatic: true })), past: loadPast(), imports: [],
  list: { query: "", status: null, open: new Set() },
})
let state = firstState()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export const getState = () => state
export const serverName = (code: string, name = state.work[code]?.serverOrderName) => name ?? code
export const orderName = (name: string) => name.replace(/, đã đổi$/, "")
export const costKey = (code: string, name?: string) => orderName(serverName(code, name))
export const sameOrder = (code: string, name?: string | null) =>
  !!name && orderName(name) === costKey(code)
let visit = 0
export const orderVisit = () => visit
export function setState(patch: Partial<State>) {
  if (patch.code !== undefined && patch.code !== state.code) visit++
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}

export function useEditor<T>(select: (state: State) => T) {
  const read = () => select(state)
  return useSyncExternalStore(subscribe, read, read)
}

export const activeMarker = (s: State) => s.markers.find(m => m.id === s.id)!
const active = () => activeMarker(state)
export const isRunning = (m: Marker) => m.filling || !!state.work[m.code]?.busy
export const isBusy = (s: State) => s.tool === "ruler" || !activeMarker(s) || !!s.work[s.code]?.busy || !!s.work[s.code]?.loading || activeMarker(s).filling
type Action = "plan" | "nest" | "renest" | "save" | "option" | "resume" | "dismiss"
export function blockedReason(action: Action, s = state, code = s.code, sets?: Ratio | null) {
  const work = s.work[code], marker = activeMarker(s), settings = s.settings[code]
  if (s.tool === "ruler") return "Chọn V hoặc Esc để thoát chế độ đo."
  if (work.saving || work.nesting || work.submitting || s.markers.some(m => m.code === code && m.filling)
    || work.busy && action !== "option") return "Đang chạy"
  if (work.loading && action !== "option") return "Đang tải phương án…"
  if (action === "resume" || action === "dismiss") return work.paused ? undefined : "Không có kế hoạch tạm dừng."
  if (work.paused && action !== "save") return "Đang tạm dừng. Chọn Thử lại hoặc Bỏ theo dõi."
  if (action === "option") return work.planId ? undefined : "Chưa có kế hoạch."
  if (!settings.width) return "Chưa có khổ vải"
  const ratio = action === "plan" ? null : sets === undefined ? marker?.ratio : sets
  if (ratio === undefined) return "Chưa chọn sơ đồ."
  if (ratio) {
    const missing = Object.keys(ratio).find(size => ratio[size] > 0 && !(s.ordered[code][size] > 0))
    if (missing) return `Đơn không còn cỡ ${missing}, hãy lập kế hoạch mới`
    if (!setsPerPly(ratio)) return "Chưa chọn số bộ."
  }
  if (!setsPerPly(s.ordered[code])) return "Chưa có số lượng đặt"
  if (action === "nest" && !settings.direction && Object.keys(settings.forced).length) return "Góc đã đặt chỉ áp dụng khi lập kế hoạch cho cả đơn."
  if (action === "renest" && !marker.items.some(i => i.placed && i.locked)) return "Chưa khóa chi tiết."
  if (action === "renest" && marker.items.some(i => !i.placed)) return "Đặt hết chi tiết trong khay lên sơ đồ trước khi giác lại."
  if (action === "save" && !marker.dirty) return "Không có chỉnh sửa cần lưu."
}

export const activeWork = (s: State) => s.work[s.code]
export function updateWork(code: string, change: Partial<Work>, rest: Partial<State> = {}) {
  setState({ ...rest, work: { ...state.work, [code]: { ...state.work[code], ...change } } })
}

export function patch(change: (marker: Marker) => Marker, id = state.id, rest: Partial<State> = {}) {
  setState({ ...rest, markers: state.markers.map(m => m.id === id ? change(m) : m) })
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string, undo?: () => void, action = "Hoàn tác", target = state.code) {
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => setState({ toast: null }), undo ? 9000 : 4200)
  const guarded = undo && action === "Hoàn tác" ? () => { if (!blockRunningOrder(target)) undo() } : undo
  setState({ toast: { text, undo: guarded, action } })
}
export function undoToast() {
  const undo = state.toast?.undo
  setState({ toast: null })
  undo?.()
}
const limitText = (s: Settings) => !Number.isFinite(s.maxLength) ? "khổ vải" : `${num(s.maxLength / 1000, s.maxLength % 1000 ? 1 : 0)} m`

/* ---------- hoàn tác ---------- */
const remember = (marker: Marker, before = pick(marker)): Marker =>
  ({ ...marker, undo: [...marker.undo, before].slice(-historyLimit), redo: [] })

/** Ghi một bước sửa; `before` là trạng thái trước khi kéo, vì lúc kéo chi tiết đã dời rồi. */
export function applyEdit(id: string, items: Item[], rest: Partial<State> = {}, before?: Snapshot) {
  // Khóa không đổi vị trí, nên hiệu suất của máy vẫn đúng.
  const old = state.markers.find(m => m.id === id)!.items, engine = appliedEfficiency.get(old)
  if (engine && !appliedEfficiency.has(items) && samePlaces(old, items)) appliedEfficiency.set(items, engine)
  patch(m => ({ ...remember(m, before), items, dirty: true, detached: !planOwner(m), validation: undefined }), id, rest)
  finishEdit(id)
}
const samePlaces = (a: Item[], b: Item[]) => a.length === b.length && a.every((p, i) =>
  p.id === b[i].id && p.placed === b[i].placed && p.angle === b[i].angle && p.tx === b[i].tx && p.ty === b[i].ty)
function commit(items: Item[], rest: Partial<State> = {}, before?: Snapshot) {
  if (!isBusy(state)) applyEdit(state.id, items, rest, before)
}
function travel(from: "undo" | "redo", to: "undo" | "redo") {
  if (isBusy(state)) return
  const last = active()[from].at(-1)
  if (!last) return
  patch(m => ({ ...m, ...last, session: m.session,
    draftId: last.layout === m.layout ? m.draftId : last.session === m.session ? last.draftId : undefined,
    validation: undefined, dirty: last.dirty || !!last.spreads.length && last.run !== m.accepted,
    [from]: m[from].slice(0, -1), [to]: [...m[to], pick(m)] }))
  finishEdit(state.id)
}
export const undo = () => travel("undo", "redo")
export const redo = () => travel("redo", "undo")

/* ---------- điều hướng ---------- */
const focus = (code: string, id: string, table = 0): Partial<State> =>
  ({ code, id, table, layers: null, highlight: null, selection: new Set(), tool: "select" })
export function openOrder(code: string) {
  if (state.settings[code]) setState(focus(code, state.markers.find(m => m.code === code)?.id ?? ""))
}
export function openMarker(id: string, table = 0) {
  const marker = state.markers.find(m => m.id === id)
  if (marker) setState(focus(marker.code, id, table))
}
export const showSolid = (solid: boolean) => setState({ solid, tool: "select" })
export const tablesOf = (m: Marker) => m.spreads
export const selectedRun = (m: Marker) => runLog.get(m.run)
// Khi kéo, mảng vị trí đã đổi dù chưa thả để ghi nháp.
const mappedRuns = new WeakMap<Item[], string>()
export function savedPicture(m: Marker) {
  const run = selectedRun(m)
  return !m.dirty && run && (run.items === m.items || mappedRuns.get(m.items) === run.id) ? run : undefined
}
export function markerLength(m: Marker) {
  return savedPicture(m)?.length ?? lengthOf(pieces, m.items)
}

/** Các tọa độ máy trả về cùng hệ mm với bàn giác. Giữ số đo gốc khi xem bản chưa sửa. */
export function serverMarker(code: string, data: ServerMarker, id: string, option?: Key, previous?: Marker, elapsed?: number, settings = state.settings[code]): Marker {
  const items = fromPlacements(code, data.placements)
  const ratio = Object.fromEntries(data.ratio.map(r => [r.size, r.sets]))
  const spreads = data.spreads, plies = spreads.reduce((sum, n) => sum + n, 0)
  const layout = option ? JSON.stringify([state.work[code].planId, option, data.marker_id]) : newId()
  const marker: Marker = previous ? { ...remember(previous), layout, draftId: undefined, detached: true, settings, spreads, plies, ratio } : {
    layout, session: newId(),
    code, id, option, markerId: data.marker_id, name: option ? "SD-" + String(data.marker_id).padStart(2, "0") : "Giác riêng " + id,
    settings, ratio, spreads, plies, items, run: "", dirty: false, undo: [], redo: [], filling: false,
  }
  const result = addRun(marker, option ? "plan" : "auto", elapsed, items, data)
  appliedEfficiency.set(result.items, { value: data.efficiency, width: usableWidth(settings) })
  return result
}

export function editLimits(limits: Limits, proposed?: Limits) {
  return { maxLength: limits.table_len ?? proposed?.table_len ?? Infinity, maxPlies: limits.max_plies ?? proposed?.max_plies ?? Infinity }
}

export function showOption(code: string, detail: OptionDetail, refresh = false) {
  const work = state.work[code], { planId, wanted } = work
  const live = state.settings[code]
  const settings = { ...(work.requested ?? live), width: detail.width, direction: modes.indexOf(detail.mode) as Settings["direction"],
    maxLength: detail.proposed.table_len ?? Infinity, maxPlies: detail.proposed.max_plies ?? Infinity }
  const restored = work.restored ? {
    settings: { ...state.settings, [code]: { ...live, width: settings.width, direction: settings.direction } },
  } : {}
  const current = restored.settings?.[code] ?? live
  const currentSettings = !work.restored && work.signature !== signature(code) ? current
    : { ...current, maxLength: settings.maxLength, maxPlies: settings.maxPlies }
  const input = signature(code, { ...state, ...restored })
  const pending = runLog.pendingLoad()
  function resume(m: Marker) {
    const version = selectedRun(m)?.fingerprint
    const draft = version && runLog.read().find(r => r.kind === "draft" && r.resume !== false && r.layout === m.layout
      && r.fingerprint === version && r.signature === input)
    return draft ? { ...m, items: remap(draft, code), dirty: true } : m
  }
  const next = detail.markers.map(data => {
    const id = planId + "-" + data.marker_id
    const m = { ...serverMarker(code, data, id, detail.key, undefined, undefined, settings), settings: currentSettings }
    return pending ? m : resume(m)
  })
  const selected = next.find(m => m.id === (wanted == null ? state.id : planId + "-" + wanted)) ?? next[0]
  if (refresh && selected && selected.id === state.id && work.detail?.key === detail.key && !selected.dirty) {
    announceResult(selected, detail.markers.find(m => m.marker_id === selected.markerId))
  }
  updateWork(code, { detail, signature: work.signature ?? input, restored: false, wanted: undefined, loading: undefined }, {
    ...restored,
    markers: [...state.markers.filter(m => m.code !== code || !m.option), ...next],
    ...(state.code === code && focus(code, selected?.id ?? "")),
  })
  recheck(code)
  // Chỉ khôi phục trên chính sơ đồ chưa bị sửa hoặc thay trong lúc đợi nhật ký.
  if (pending) void pending.then(() => {
    if (signature(code) !== input) return
    const markers = state.markers.map(m => next.some(n => n.session === m.session && n.items === m.items) && !m.dirty && !m.redo.length ? resume(m) : m)
    if (markers.some((m, i) => m !== state.markers[i])) {
      setState({ markers })
      recheck(code)
    }
  })
}

/* ---------- chọn ---------- */
export function withGroup(id: number): number[] {
  const { items } = active(), group = items.find(i => i.id === id)?.group
  return group ? items.filter(i => i.group === group).map(i => i.id) : [id]
}
export const select = (ids: Iterable<number>) => state.tool !== "ruler" && setState({ selection: new Set(ids) })
export function toggle(id: number) {
  if (state.tool === "ruler") return
  const next = new Set(state.selection), had = next.has(id)
  for (const i of withGroup(id)) if (had) next.delete(i); else next.add(i)
  setState({ selection: next, tab: "piece" })
}
const selected = () => active().items.filter(i => i.placed && state.selection.has(i.id))
const replace = (changed: Item[]) => {
  const byId = new Map(changed.map(i => [i.id, i]))
  return active().items.map(i => byId.get(i.id) ?? i)
}

/* ---------- kéo ---------- */
export type Drag = { before: Snapshot; moving: Item[]; room: number }
/** Bắt đầu kéo các chi tiết đang chọn; `from` là trạng thái để hoàn tác về. */
export function startDrag(from?: Snapshot): Drag | null {
  if (isBusy(state)) return null
  const moving = selected().filter(i => !i.locked)
  if (!moving.length) return null
  return { before: from ?? pick(active()), moving, room: roomRight(moving) }
}
const roomRight = (moving: Item[]) =>
  Math.max(0, active().settings.maxLength - Math.max(...moving.map(i => shapeOf(pieces, i).box.right)))

export function dragBy({ moving, room }: Drag, dx: number, dy: number) {
  if (isBusy(state)) return
  const items = replace(moving.map(i => ({ ...i, tx: i.tx + Math.min(dx, room), ty: i.ty + dy })))
  patch(m => ({ ...m, items }))
}
export function dropInTray({ before, moving }: Drag) {
  commit(replace(moving.map(i => ({ ...i, placed: false, group: 0 }))), { selection: new Set() }, before)
}
/** Thả tay: đẩy các chi tiết lọt ra ngoài mép vải vào lại trong khổ. */
export function drop({ before }: Drag) {
  const moved = selected().filter(i => !i.locked), boxes = moved.map(i => shapeOf(pieces, i).box)
  const width = usableWidth(active().settings)
  const left = Math.min(...boxes.map(b => b.left)), top = Math.min(...boxes.map(b => b.top))
  const bottom = Math.max(...boxes.map(b => b.bottom))
  const dx = Math.max(0, -left), dy = top < 0 ? -top : Math.min(0, width - bottom)
  commit(replace(moved.map(i => ({ ...i, tx: i.tx + dx, ty: i.ty + dy }))), {}, before)
}

/* ---------- khay ---------- */
const isPiece = (item: Item, name: string, size: Size) => {
  const piece = pieces.get(item.piece)!
  return piece.name === name && piece.size === size
}
/** Bấm vào ô cỡ trong khay: đặt một chi tiết, hoặc chọn các chi tiết đó nếu đã đặt hết. */
export function placeOne(name: string, size: Size) {
  if (isBusy(state)) return
  const { items, settings } = active(), mine = items.filter(i => isPiece(i, name, size))
  const waiting = mine.find(i => !i.placed)
  if (!waiting) return setState({ selection: new Set(mine.map(i => i.id)), tab: "piece", solid: false })
  const spot = findSpot(pieces, items, waiting, settings)
  if (!spot) return toast(`Không còn chỗ trống trong ${limitText(settings)}.`)
  commit(replace([spot]), { selection: new Set([spot.id]) })
}
/** Kéo một chi tiết từ khay ra vải, tâm chi tiết nằm dưới con trỏ. */
export function pullFromTray(name: string, size: Size, [x, y]: Point): Drag | null {
  if (isBusy(state)) return null
  const marker = active(), waiting = marker.items.find(i => !i.placed && isPiece(i, name, size))
  if (!waiting) return null
  const item: Item = { ...waiting, placed: true, angle: forcedAngle(pieces, waiting, marker.settings) ?? waiting.angle, tx: 0, ty: 0 }, { box } = shapeOf(pieces, item)
  item.tx = Math.min(x - (box.left + box.right) / 2, marker.settings.maxLength - box.right)
  item.ty = y - (box.top + box.bottom) / 2
  const items = replace([item])
  patch(m => ({ ...m, items }), state.id, { selection: new Set([item.id]), tool: "select" })
  return startDrag(pick(marker))
}

const frame = () => new Promise(resolve => setTimeout(resolve, 16))
/** Xếp lần lượt các chi tiết còn trong khay, to trước nhỏ sau. */
async function fill(id: string) {
  const marker = state.markers.find(m => m.id === id)!, { settings } = marker
  const waiting = marker.items.filter(i => !i.placed)
    .sort((a, b) => pieces.get(b.piece)!.area - pieces.get(a.piece)!.area)
  let { items } = marker, left = 0
  for (const item of waiting) {
    const spot = findSpot(pieces, items, item, settings)
    if (!spot) { left++; continue }
    items = items.map(i => i.id === spot.id ? spot : i)
    const next = items
    patch(m => ({ ...m, items: next }), id)
    await frame()
  }
  if (left) toast(`Hết ${limitText(settings)}, còn ${left} chi tiết trong khay.`)
}
export async function fillTray() {
  if (isBusy(state) || active().items.every(i => i.placed)) return
  const { id } = state
  patch(m => ({ ...remember(m), dirty: true, detached: !planOwner(m), validation: undefined, filling: true }), id)
  await fill(id)
  patch(m => ({ ...m, filling: false }), id)
  finishEdit(id)
}

/* ---------- công cụ ---------- */
export function butt(dx: number, dy: number) {
  const { items, settings } = active(), moving = selected().filter(i => !i.locked)
  if (!moving.length) return toast("Chi tiết đang khóa. Mở khóa trước khi sửa.")
  const distance = slideDistance(pieces, items, moving, settings, dx, dy)
  if (distance === null) return toast("Chi tiết đang chồng lấn hoặc quá sát, dời ra chỗ trống trước.")
  commit(replace(moving.map(i => ({ ...i, tx: i.tx + dx * distance, ty: i.ty + dy * distance }))))
}
export function nudge(dx: number, dy: number) {
  const moving = selected().filter(i => !i.locked)
  if (!moving.length) return toast("Chi tiết đang khóa. Mở khóa trước khi sửa.")
  const step = dx > 0 ? Math.min(dx * state.nudge, roomRight(moving)) : dx * state.nudge
  if (dx > 0 && step < 0.1) return toast(`Đã chạm giới hạn dài ${limitText(active().settings)}.`)
  commit(replace(moving.map(i => ({ ...i, tx: i.tx + step, ty: i.ty + dy * state.nudge }))))
}

/** Dồn các chi tiết chưa khóa về đầu bàn. */
function compact() {
  const { items: before, settings } = active()
  if (!isValid(findProblems(pieces, before, settings))) return toast("Sửa các chi tiết tô đỏ trước khi nén.")
  let items = before
  for (let round = 0; round < 3; round++) {
    const order = items.filter(i => i.placed && !i.locked)
      .sort((a, b) => shapeOf(pieces, a).box.left - shapeOf(pieces, b).box.left)
    for (const item of order) {
      const distance = slideDistance(pieces, items, [item], settings, -1, 0)
      if (distance) items = items.map(i => i.id === item.id ? { ...i, tx: i.tx - distance } : i)
    }
  }
  if (items === before) return toast("Không rút ngắn thêm được. Thử dời chi tiết ở cuối sơ đồ rồi nén lại.")
  const saved = lengthOf(pieces, before) - lengthOf(pieces, items)
  announceResult({ ...active(), items })
  commit(items)
  toast(saved > 0.5 ? `Đã rút ngắn ${num(saved / 10, 1)} cm.` : "Đã dồn chi tiết, nhưng sơ đồ chưa ngắn hơn.")
}

export function run(command: Command) {
  if (isBusy(state)) return
  if (command === "compact") return compact()
  const chosen = selected(), { settings } = active()
  if (!chosen.length) return toast("Chọn ít nhất một chi tiết trên sơ đồ trước.")
  if (command === "lock") {
    const locked = !chosen.every(i => i.locked)
    return commit(replace(chosen.map(i => ({ ...i, locked }))))
  }
  if (command === "group") {
    const { group } = chosen[0], grouped = group > 0 && chosen.every(i => i.group === group)
    if (chosen.length < 2) return toast("Giữ Shift và chọn từ hai chi tiết để nhóm.")
    let next = grouped ? 0 : nextId()
    while (next && active().items.some(i => i.group === next)) next = nextId()
    commit(replace(chosen.map(i => ({ ...i, group: next }))))
    return toast(grouped ? "Đã bỏ nhóm." : `Đã nhóm ${chosen.length} chi tiết. Chúng sẽ dời cùng nhau.`)
  }
  const free = chosen.filter(i => !i.locked)
  if (!free.length) return toast("Chi tiết đang khóa. Mở khóa trước khi sửa.")
  if (command === "butt") return butt(-1, 0)
  if (command === "tray") return commit(replace(free.map(i => ({ ...i, placed: false, group: 0 }))), { selection: new Set() })
  if (settings.direction === 2) return toast("Vải một chiều cả sơ đồ, không được xoay 180°.")
  if (free.some(i => forcedAngle(pieces, i, settings) === i.angle)) return toast("Góc chi tiết đã đặt ở bước Đơn hàng.")
  commit(replace(free.map(i => turn(pieces, i))))
}

/* ---------- cài đặt ---------- */
export function setMinutes(code: string, minutes: number) {
  changeFabric(code, { minutes })
}

export function setSingle(code: string, change: Partial<State["single"][string]>) {
  setState({ single: { ...state.single, [code]: { ...state.single[code], ...change } } })
}

export function setAngle(code: string, id: string, angle?: Angle) {
  const forced = { ...state.settings[code].forced }
  if (angle == null) delete forced[id]
  else forced[id] = angle
  changeFabric(code, { forced })
}

// So với thông số đã gửi, kể cả giới hạn tự động trước khi máy điền đề xuất.
export function signature(code: string, s = state) {
  const { width, direction, forced } = s.settings[code]
  const order = Object.entries(s.ordered[code]).filter(([, n]) => n > 0).sort()
  const { table_len, max_sets, max_plies } = s.limits[code]
  return JSON.stringify([width, order, direction, table_len, max_sets, max_plies, direction ? [] : Object.entries(forced).sort()])
}

export function planOwner(m: Marker, s = state) {
  const w = s.work[m.code]
  return m.option && m.spreads.length && !m.detached && w.planId && m.id === w.planId + "-" + m.markerId
    && m.option === w.detail?.key && w.signature === signature(m.code, s) ? w.planId : undefined
}
function outdates(now: Settings, { kind, settings: then }: Run) {
  if (now.width !== then.width || now.direction !== then.direction) return true
  if (kind === "plan") return now.minutes !== then.minutes
  return kind === "auto" && now.maxSeconds !== then.maxSeconds
}
export function isStale(m: Marker, run = selectedRun(m)) {
  return !!run && (run.signature !== signature(m.code) || outdates(state.settings[m.code], run))
}
export function changeSettings(change: Partial<Settings>) {
  if (isBusy(state)) return
  changeFabric(state.code, change)
}

export function setLimits(code: string, patch: Partial<Limits>) {
  const limits = { ...state.limits[code], ...patch }, proposed = state.work[code].detail?.proposed
  changeFabric(code, editLimits(limits, proposed), limits)
}

function updateMarkerSettings(markers: Marker[], code: string, settings: Settings, timeOnly?: Partial<Settings>) {
  return markers.map(m => m.code === code ? { ...m, settings: timeOnly ? { ...m.settings, ...timeOnly } : settings } : m)
}

export function changeFabric(code: string, change: Partial<Settings>, updated?: Limits) {
  const previous = signature(code)
  if (state.work[code].saving || state.work[code].nesting || state.markers.some(m => m.code === code && m.filling)) return false
  const settings = { ...state.settings[code], ...change }
  settings.maxLength ??= Infinity
  settings.maxPlies ??= Infinity
  const limits = { ...(updated ?? state.limits[code]) }
  if (!updated && change.maxLength !== undefined) limits.table_len = Number.isFinite(change.maxLength) ? change.maxLength : null
  if (!updated && change.maxPlies !== undefined) limits.max_plies = Number.isFinite(change.maxPlies) ? change.maxPlies : null
  const changed = (Object.keys(limits) as (keyof Limits)[]).some(k => limits[k] !== state.limits[code][k]) || Object.keys(change).some(k => settings[k as keyof Settings] !== state.settings[code][k as keyof Settings])
  const timeOnly = !updated && Object.keys(change).every(k => k === "minutes" || k === "maxSeconds")
  updateWork(code, changed && !timeOnly ? invalidate(code) : {}, {
    settings: { ...state.settings, [code]: settings }, limits: { ...state.limits, [code]: limits },
    markers: changed ? updateMarkerSettings(state.markers, code, settings, timeOnly ? change : undefined) : state.markers,
  })
  if (previous !== signature(code)) recheck(code)
  return true
}

function recheck(code: string) {
  for (const m of state.markers) if (m.code === code && m.dirty) scheduleCheck(m.id)
}

/* ---------- đơn hàng ---------- */
function invalidate(code: string): Partial<Work> {
  const work = state.work[code]
  if (!work.busy && !work.loading && !work.paused) return { ticket: Symbol(), error: undefined, retry: undefined }
  return { ...idle(), planId: undefined, status: undefined, detail: undefined, loading: undefined, submitting: false,
    nesting: false, warnings: undefined, stopping: false, paused: undefined, wanted: undefined, restored: false, error: undefined, retry: undefined }
}
export const runningOrderMessage = "Đơn đang chạy. Dừng hoặc chờ xong rồi đổi."
export function blockRunningOrder(code: string) {
  if (!state.work[code]?.busy) return false
  toast(runningOrderMessage)
  return true
}
export function setOrdered(code: string, ordered: Ratio) {
  if (state.work[code].saving || state.work[code].nesting) return () => {}
  const before = state.ordered[code]
  if (JSON.stringify(before) === JSON.stringify(ordered)) return () => {}
  setSizes(code, sortedSizes(Object.keys(ordered)))
  updateWork(code, invalidate(code), { ordered: { ...state.ordered, [code]: ordered } })
  recheck(code)
  return () => { if (!blockRunningOrder(code)) setOrdered(code, before) }
}

/** Dữ liệu nhập bù cho phần thiếu trong file gốc không tính là thay đổi. */
export function changedSizes(ordered: Ratio, now: Ratio) {
  if (!setsPerPly(ordered)) return []
  return [...new Set([...Object.keys(ordered), ...Object.keys(now)])].filter(k => (ordered[k] || 0) !== (now[k] || 0))
}
export function isChanged(code: string, s = state) {
  const { ordered, width } = orderOf(code), now = s.ordered[code]
  return (!!width && s.settings[code].width !== width) || changedSizes(ordered, now).length > 0
}
export function backToFile(code: string) {
  if (blockRunningOrder(code)) return
  const { ordered, width } = orderOf(code)
  if (setsPerPly(ordered)) setOrdered(code, { ...ordered })
  if (width) changeFabric(code, { width })
}

// Đơn chưa ai sửa hay chạy thì dùng lại được, không cần thêm một bản "(2)".
function untouched({ code, ordered, width }: DemoOrder) {
  const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b), work = state.work[code]
  return !work.planId && !work.busy && !state.markers.some(m => m.code === code) && same(state.ordered[code], ordered)
    && same(state.settings[code], { ...defaults, width }) && same(state.limits[code], initialLimits())
}

export function importOrder(name: string, file: Order, separate: boolean | "new" = false) {
  const match = separate === "new" ? undefined : matchingOrder(name, file)
  const known = match && (!separate || untouched(match)) ? match : undefined
  if (known) {
    setState({ markers: state.markers.map(m => m.code === known.code ? { ...m, session: newId(), draftId: undefined } : m) })
    openOrder(known.code)
    return known.code
  }
  const { code, ordered, width } = addOrder(name, file)
  includeEstimates(code, file.pieces)
  setState({ ...focus(code, ""),
    single: { ...state.single, [code]: { sets: {}, automatic: true } },
    work: { ...state.work, [code]: idle() }, settings: { ...state.settings, [code]: { ...defaults, width } },
    limits: { ...state.limits, [code]: initialLimits() }, ordered: { ...state.ordered, [code]: ordered },
  })
  return code
}

/* ---------- lịch sử đơn hàng ---------- */
export function orderNow(code: string): PastOrder {
  const { name, base } = orderOf(code)
  return { at: Date.now(), code, name, ordered: state.ordered[code], fabric: fabricOf(state.settings[code]),
    price: state.prices[costKey(code)] ?? null, base }
}
function setPast(past: PastOrder[]) {
  setState({ past })
  if (!storePast(past)) toast("Trình duyệt không cho lưu. Lịch sử chỉ còn đến khi tải lại trang.")
}
export const rememberOrder = (code: string) => { if (setsPerPly(state.ordered[code])) setPast(addPast(state.past, orderNow(code))) }
export function clearPast() {
  const { past } = state
  setPast([])
  toast("Đã xóa lịch sử đơn hàng.", () => setPast(past))
}
export function openPast(entry: PastOrder) {
  const { code, ordered, fabric } = entry
  const base = entry.base ?? (entry.pieces ? { W: fabric.width, order: ordered, pieces: entry.pieces } : samples.find(o => o.code === code)?.base)
  if (!base) return
  const current = orderOf(code)
  const target = current?.base === base || current && JSON.stringify(current.base) === JSON.stringify(base)
    ? code : matchingOrder(code, base)?.code ?? importOrder(code, base)
  if (blockRunningOrder(target)) return
  openOrder(target)
  const before = orderNow(target)
  const apply = (p: PastOrder) => {
    changeFabric(target, fabricOf(p.fabric))
    setOrdered(target, p.ordered)
    setPrice(target, p.price)
  }
  apply(entry)
  toast(`Đã mở lại đơn ${target}.`, () => apply(before))
  return target
}

/* ---------- các lần chạy ---------- */
function remap(run: Run, code: string) {
  if (code === run.code) return run.items
  const items = run.items.map(item => {
    const [, size, id] = JSON.parse(item.piece)
    return { ...item, piece: keyOf(code, { size, id }) }
  })
  mappedRuns.set(items, run.id)
  return items
}

let opening: symbol
/** Người dùng đã chọn phương án khác thì bản nháp mở chậm không được đè lên. */
export const cancelOpening = () => { opening = Symbol() }
// Khôi phục bằng dữ liệu riêng của bản ghi. Chỉ nối lại sau khi tải đúng phiên bản.
export async function openLogged(run: Run) {
  const initial = state, hash = globalThis.location?.hash, ticket = opening = Symbol()
  const detail = await currentOption(run)
  const status = detail && run.planId ? await getPlan(run.planId).catch(() => undefined) : undefined
  if (opening !== ticket || state.code !== initial.code || state.id !== initial.id || globalThis.location?.hash !== hash || state.tool === "ruler") return
  const { base, settings, ordered, limits, markerId, layout } = run
  const known = orderOf(run.code)
  const identity = run.orderIdentity
  const same = known && (identity ? sameOrderFile(known, known.base, identity, base) : JSON.stringify(known.base) === JSON.stringify(base))
  const file = identity ? { ...base, order: identity.ordered, pieces: [...base.pieces, ...identity.importedEstimates],
    estimated: identity.importedEstimates.map(p => p.size) } : base
  const code = same ? run.code : importOrder(identity?.stem ?? run.code, file)
  if (state.work[code].busy || state.work[code].loading) return toast("Đơn đang chạy hoặc đang tải phương án.")
  includeEstimates(code, run.estimates)
  setSizes(code, sortedSizes(Object.keys(ordered)))
  const attached = detail && status && run.planId && run.option
  const next = { ...idle(), serverOrderName: run.serverOrderName ?? state.work[code].serverOrderName,
    ...(attached && { planId: run.planId, detail, status, requested: settings, original: { ordered, limits } }) }
  setState({ ...focus(code, ""), solid: false,
    ordered: { ...state.ordered, [code]: ordered }, settings: { ...state.settings, [code]: settings },
    limits: { ...state.limits, [code]: limits }, work: { ...state.work, [code]: next },
    markers: updateMarkerSettings(state.markers.filter(m => m.code !== code || !m.option && m.layout !== layout), code, settings),
  })
  if (attached && detail && run.planId) {
    updateWork(code, { signature: signature(code), wanted: markerId }, { choices: { ...state.choices, [run.planId]: detail.key } })
    showOption(code, detail)
  }
  const id = attached ? run.planId + "-" + markerId : "local-" + run.id
  const dirty = run.kind === "draft", items = remap(run, code)
  const marker: Marker = {
    code, id, layout, markerId, items, settings, dirty, name: run.name, ratio: run.ratio, spreads: run.spreads,
    plies: run.spreads.reduce((a, b) => a + b, 0), option: attached || undefined, detached: !attached,
    run: run.id, session: newId(), accepted: attached && !dirty ? run.id : undefined,
    undo: [], redo: [], filling: false,
  }
  setState({ ...focus(code, id), markers: [...state.markers.filter(m => m.id !== id), marker] })
  recheck(code)
  return id
}

// Kết quả máy có mã riêng. Phần áp dụng lên sơ đồ đang mở vẫn là một bước chỉnh có thể hoàn tác.
export function applyRenest(marker: Marker, data: ServerMarker, items: Item[], maxSeconds: number) {
  const settings = { ...marker.settings, maxSeconds }
  const auto = record({ ...marker, layout: newId(), detached: true, settings, items, draftId: undefined }, "auto", data, state.work[marker.code].elapsed)
  runLog.put(auto, marker.session)
  appliedEfficiency.set(items, { value: data.efficiency, width: usableWidth(settings) })
  announceResult({ ...marker, items }, data)
  applyEdit(marker.id, items)
}

export function saveHand(marker: Marker, data: ServerMarker, single: boolean) {
  patch(m => addRun(single ? { ...m, detached: true, spreads: [], plies: 0 } : m, "hand", undefined, marker.items, data), marker.id)
  toast("Đã lưu bản chỉnh tay.")
}

export const statusOf = (m: Marker): Status => isRunning(m) ? "running" : "done"
export function setPrice(code: string, price: number | null) {
  const key = costKey(code)
  const { [key]: _, ...rest } = state.prices
  setState({ prices: price ? { ...rest, [key]: price } : rest })
}
