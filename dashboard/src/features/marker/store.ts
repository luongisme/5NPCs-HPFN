import { useSyncExternalStore } from "react"
import type { Message } from "./ChatPanel"
import { measure, splitPlies, type PlanKey } from "./cutplan"
import { num } from "./format"
import { addPast, loadPast, storePast, type PastOrder } from "./pastOrders"
import {
  defaults, efficiencyOf, emptyItems, fabricOf, findProblems, findSpot, isValid, lengthOf, nextId, setsPerPly, shapeOf, slideDistance,
  turn, usableWidth, type Fabric, type Item, type Settings,
} from "./layout"
import { sizes, type Order, type Point, type Ratio, type Size } from "../../lib/plan"
import { addOrder, orderOf, orders, orderWithPattern, pieces, type RecordedPlacement } from "../../demo/orders"

export type Curve = [seconds: number, efficiency: number][]
export type Run = {
  id: number
  /** auto: một lần giác. plan: sơ đồ có sẵn trong phương án. hand: bản chỉnh tay đã lưu. */
  kind: "auto" | "plan" | "hand"
  number: number
  seconds: number
  length: number
  efficiency: number
  /** Khổ hữu ích lúc chạy, mm. */
  width: number
  /** Khoảng cách giữa các chi tiết lúc chạy, mm. */
  gap: number
  placed: number
  items: Item[]
  curve: Curve
}
export type Snapshot = { items: Item[]; run: number | null; dirty: boolean }
export type Job = { time: number; speed: number; limit: number; frame: number; curve: Curve; before: Snapshot }
export type Marker = Snapshot & {
  id: string
  /** Mã hàng, và tên sơ đồ trong mã đó. */
  code: string
  name: string
  team: string
  /** Vị trí trong bộ đã ghi sẵn của mã hàng, null là sơ đồ tự tạo. */
  recording: number | null
  ratio: Ratio
  plies: number
  settings: Settings
  runs: Run[]
  /** Cài đặt lúc có lần chạy gần nhất, để biết vải đã đổi từ đó hay chưa. */
  ran: Settings
  undo: Snapshot[]
  redo: Snapshot[]
  job: Job | null
  /** Đang tìm chỗ trống cho các chi tiết còn trong khay. */
  filling: boolean
  /** Đang chờ tới lượt giác. */
  queued: boolean
  /** Lần chạy đã gửi duyệt hoặc đã duyệt. Chọn lần chạy khác thì phải duyệt lại. */
  review: { run: number; approved: boolean } | null
}
export type Status = "new" | "queued" | "running" | "done" | "review" | "approved"
export type Tool = "select" | "ruler"
export type Command = "butt" | "turn" | "group" | "lock" | "tray" | "compact"
export type State = {
  markers: Marker[]
  id: string
  selection: ReadonlySet<number>
  tool: Tool
  solid: boolean
  tab: "piece" | "fabric" | "run"
  solidTab: "layers" | "plans"
  plan: PlanKey
  /** Bàn trải đang xem trong 3D và số lớp đã trải, null là trải hết. */
  table: number
  layers: number | null
  highlight: Size | null
  grain: boolean
  /** Bước nhích bằng phím mũi tên, mm. */
  nudge: number
  toast: { text: string; undo?: () => void } | null
  /** Số lượng đặt theo mã hàng. */
  ordered: Record<string, Ratio>
  /** Giá vải theo mã hàng, đồng mỗi mét. */
  prices: Record<string, number>
  /** Các đơn đã chốt, mới nhất đứng đầu. */
  past: PastOrder[]
  chat: Message[]
  /** Bộ lọc và các mã đang mở ra trong danh sách, giữ lại khi mở một sơ đồ rồi quay về. */
  list: { query: string; status: Status | null; open: ReadonlySet<string> }
}

const pick = ({ items, run, dirty }: Marker): Snapshot => ({ items, run, dirty })
const historyLimit = 80

/* ---------- lần chạy ---------- */
export function placeRecorded(code: string, items: Item[], placements: RecordedPlacement[]): Item[] {
  const { pieceList } = orderOf(code)
  const waiting = Map.groupBy(placements, ([piece]) => pieceList[piece].key)
  return items.map(item => {
    const spot = waiting.get(item.piece)?.shift()
    return spot ? { ...item, placed: true, tx: spot[1], ty: spot[2], angle: spot[3], locked: false, group: 0 } : item
  })
}

function addRun(marker: Marker, kind: Run["kind"], seconds: number, items: Item[], curve: Curve = []): Marker {
  const length = lengthOf(pieces, items), width = usableWidth(marker.settings)
  const run: Run = {
    id: nextId(), kind, number: marker.runs.filter(r => r.kind === kind).length + 1, seconds, length, width, gap: marker.settings.gap, items, curve,
    efficiency: efficiencyOf(pieces, items, length, width), placed: items.filter(i => i.placed).length,
  }
  return { ...marker, items, runs: [...marker.runs, run], run: run.id, dirty: false, ran: marker.settings }
}
export const runName = ({ kind, number }: Run) =>
  kind === "plan" ? "Bản phương án" : kind === "hand" ? `Chỉnh tay ${number}` : `Lần ${number}`

const sameCode = (markers: Marker[], code: string) => markers.filter(m => m.code === code)

function newMarker(markers: Marker[], code: string, ratio: Ratio, plies: number): Marker {
  const { pieces, width } = orderOf(code), mates = sameCode(markers, code), fabric = mates[0] ? fabricOf(mates[0].settings) : { width }
  const settings = { ...defaults, ...fabric, goal: markers.length ? 84 : defaults.goal }
  return {
    id: `m${markers.length + 1}`, code, name: `SD-${String(mates.length + 1).padStart(2, "0")}`, team: mates[0]?.team ?? "Tổ sơ đồ 1",
    recording: null, ratio, plies, settings, ran: settings,
    items: emptyItems(pieces, ratio), run: null, dirty: false, runs: [], undo: [], redo: [],
    job: null, filling: false, queued: false, review: null,
  }
}

function firstMarkers(): Marker[] {
  const markers: Marker[] = []
  for (const { code, recorded, cutting } of orders) recorded.forEach(({ ratio, plies = 0, draft, planned }, recording) => {
    const planPlies = cutting?.plans.A.find(([marker]) => marker === recording)?.[1]
    const empty = { ...newMarker(markers, code, ratio, planPlies ?? plies), recording }
    const tried = draft ? addRun(empty, "auto", 15, placeRecorded(code, empty.items, draft)) : empty
    markers.push(addRun(tried, "plan", 0, placeRecorded(code, empty.items, planned)))
  })
  // Trạng thái mẫu để danh sách có đủ các bước từ chờ chạy tới đã duyệt.
  const sample: Record<string, (m: Marker) => Partial<Marker>> = {
    m2: m => ({ review: { run: m.run!, approved: false } }),
    m4: () => ({ queued: true, team: "Tổ sơ đồ 2" }), m5: () => ({ queued: true, team: "Tổ sơ đồ 2" }), m6: () => ({ queued: true, team: "Tổ sơ đồ 2" }),
    m7: m => ({ review: { run: m.run!, approved: true } }),
    m8: m => ({ review: { run: m.run!, approved: false } }),
  }
  return markers.map(m => ({ ...m, ...sample[m.id]?.(m) }))
}

/* ---------- kho trạng thái ---------- */
export const firstState = (): State => ({
  markers: firstMarkers(), id: "m1", selection: new Set(), tool: "select", solid: false, tab: "piece", solidTab: "layers",
  plan: "A", table: 0, layers: null, highlight: null, grain: true, nudge: 10, toast: null, prices: {},
  ordered: Object.fromEntries(orders.map(o => [o.code, o.ordered])), past: loadPast(), chat: [],
  list: { query: "", status: null, open: new Set() },
})
let state = firstState()
const listeners = new Set<() => void>()
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener) } }

export const getState = () => state
export function setState(patch: Partial<State>) {
  state = { ...state, ...patch }
  listeners.forEach(listener => listener())
}
export const useEditor = <T,>(select: (state: State) => T) => useSyncExternalStore(subscribe, () => select(state))

export const activeMarker = (s: State) => s.markers.find(m => m.id === s.id)!
const active = () => activeMarker(state)
export const isRunning = (m: Marker) => m.filling || !!m.job
export const isBusy = (s: State) => isRunning(activeMarker(s))

function patch(change: (marker: Marker) => Marker, id = state.id, rest: Partial<State> = {}) {
  setState({ ...rest, markers: state.markers.map(m => m.id === id ? change(m) : m) })
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string, undo?: () => void) {
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => setState({ toast: null }), undo ? 9000 : 4200)
  setState({ toast: { text, undo } })
}
export function undoToast() {
  const undo = state.toast?.undo
  setState({ toast: null })
  undo?.()
}
const limitText = (s: Settings) => `${num(s.maxLength / 1000, s.maxLength % 1000 ? 1 : 0)} m`

/* ---------- hoàn tác ---------- */
const remember = (marker: Marker, before = pick(marker)): Marker =>
  ({ ...marker, undo: [...marker.undo, before].slice(-historyLimit), redo: [] })

/** Ghi một bước sửa; sơ đồ đang chờ chạy thì thôi chờ, để lần giác không đè lên bản sửa tay. `before` là trạng thái trước khi kéo, vì lúc kéo chi tiết đã dời rồi. */
function commit(items: Item[], rest: Partial<State> = {}, before?: Snapshot) {
  patch(m => ({ ...remember(m, before), items, dirty: true, queued: false }), state.id, rest)
}
function travel(from: "undo" | "redo", to: "undo" | "redo") {
  const last = active()[from].at(-1)
  if (!last || isBusy(state)) return
  patch(m => ({ ...m, ...last, [from]: m[from].slice(0, -1), [to]: [...m[to], pick(m)] }))
}
export const undo = () => travel("undo", "redo")
export const redo = () => travel("redo", "undo")

/* ---------- điều hướng ---------- */
export function openMarker(id: string, table = 0) {
  setState({ id, table, layers: null, highlight: null, selection: new Set(), tool: "select" })
}
export const showSolid = (solid: boolean) => setState({ solid, tool: "select" })

/** Chọn phương án: cùng một sơ đồ có số lớp khác nhau giữa hai phương án. */
export function choosePlan(plan: PlanKey) {
  const { code, recording } = active(), plies = new Map<number | null, number>(orderOf(code).cutting?.plans[plan])
  const markers = state.markers.map(m => m.code === code ? { ...m, plies: plies.get(m.recording) ?? m.plies } : m)
  setState({ plan, markers, table: 0, layers: null })
  if (!plies.has(recording)) openMarker(sameCode(markers, code)[0].id)
}

/** Các sơ đồ trong một phương án của mã hàng; mỗi sơ đồ lấy bản ngắn nhất đã có. */
export function planSheets(markers: Marker[], code: string, plan: PlanKey) {
  const { cutting, width } = orderOf(code)
  return (cutting?.plans[plan] ?? []).map(([recording, plies]) => {
    const marker = markers.find(m => m.code === code && m.recording === recording)!
    const lengths = marker.runs.filter(r => r.placed === r.items.length && r.width === width).map(r => r.length)
    return { marker: marker.id, ratio: marker.ratio, plies, length: Math.min(...lengths) }
  })
}
export function planMetrics(markers: Marker[], code: string, plan: PlanKey, { maxPlies, endLoss }: Settings) {
  const { pieces, width } = orderOf(code)
  return measure(planSheets(markers, code, plan), pieces, width, maxPlies, endLoss)
}
export const tablesOf = (m: Marker) => splitPlies(m.plies, m.settings.maxPlies)

/* ---------- chọn ---------- */
export function withGroup(id: number): number[] {
  const { items } = active(), group = items.find(i => i.id === id)?.group
  return group ? items.filter(i => i.group === group).map(i => i.id) : [id]
}
export const select = (ids: Iterable<number>) => setState({ selection: new Set(ids) })
export function toggle(id: number) {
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
export function startDrag(from = pick(active())): Drag | null {
  const moving = selected().filter(i => !i.locked)
  if (!moving.length) return null
  return { before: from, moving, room: roomRight(moving) }
}
const roomRight = (moving: Item[]) =>
  Math.max(0, active().settings.maxLength - Math.max(...moving.map(i => shapeOf(pieces, i).box.right)))

export function dragBy({ moving, room }: Drag, dx: number, dy: number) {
  const items = replace(moving.map(i => ({ ...i, tx: i.tx + Math.min(dx, room), ty: i.ty + dy })))
  patch(m => ({ ...m, items, queued: false }))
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
  const marker = active(), waiting = marker.items.find(i => !i.placed && isPiece(i, name, size))
  if (!waiting) return null
  const item: Item = { ...waiting, placed: true, angle: 0, tx: 0, ty: 0 }, { box } = shapeOf(pieces, item)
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
  patch(m => ({ ...remember(m), dirty: true, queued: false, filling: true }), id)
  await fill(id)
  patch(m => ({ ...m, filling: false }), id)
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
    const next = grouped ? 0 : nextId()
    commit(replace(chosen.map(i => ({ ...i, group: next }))))
    return toast(grouped ? "Đã bỏ nhóm." : `Đã nhóm ${chosen.length} chi tiết. Chúng sẽ dời cùng nhau.`)
  }
  const free = chosen.filter(i => !i.locked)
  if (!free.length) return toast("Chi tiết đang khóa. Mở khóa trước khi sửa.")
  if (command === "butt") return butt(-1, 0)
  if (command === "tray") return commit(replace(free.map(i => ({ ...i, placed: false, group: 0 }))), { selection: new Set() })
  if (settings.direction === 2) return toast("Vải một chiều cả sơ đồ, không được xoay 180°.")
  commit(replace(free.map(i => turn(pieces, i))))
}

/* ---------- cài đặt ---------- */
/** Đổi một trong các mục này thì các lần chạy cũ không còn đúng. */
const fabricKeys: (keyof Settings)[] = ["width", "margin", "gap", "direction", "shrinkX", "shrinkY", "print"]
const outdates = (m: Marker, change: Partial<Settings>) => fabricKeys.some(key => key in change && change[key] !== m.settings[key])
export const isStale = (m: Marker) => m.runs.length > 0 && outdates(m, m.ran)
const withSettings = (m: Marker, change: Partial<Settings>): Marker => ({ ...m, settings: { ...m.settings, ...change } })
export const changeSettings = (change: Partial<Settings>) => patch(m => withSettings(m, change))

/** Bỏ lần giác đang chạy hoặc đang chờ, trả sơ đồ về như trước khi chạy. */
const halt = (m: Marker): Marker =>
  ({ ...m, ...(m.job && { ...m.job.before, undo: m.undo.slice(0, -1) }), job: null, queued: false })

/** Đổi vải cho mọi sơ đồ của mã hàng. Trả về false khi chưa đổi được. */
export function changeFabric(code: string, change: Partial<Fabric>) {
  const mates = sameCode(state.markers, code), affected = mates.some(m => outdates(m, change))
  if (affected && mates.some(m => m.filling)) {
    toast("Đang xếp chi tiết cho mã này. Đợi xong rồi đổi vải.")
    return false
  }
  const stops = affected && mates.some(m => m.job || m.queued)
  setState({
    markers: state.markers.map(m => m.code === code ? withSettings(affected ? halt(m) : m, change) : m), table: 0, layers: null,
  })
  if (stops) {
    toast(`Đã dừng các sơ đồ đang chạy và đang chờ của mã ${code} vì vải thay đổi.`)
    runQueue()
  }
  return true
}

/* ---------- đơn hàng ---------- */
/** Trả về hàm khôi phục số lượng trước khi đổi. */
export function setOrdered(code: string, ordered: Ratio) {
  const before = state.ordered[code]
  setState({ ordered: { ...state.ordered, [code]: ordered } })
  return () => { setOrdered(code, before) }
}
/** Lý do chưa xem được phương án cắt; các phương án ghi sẵn chỉ đúng với số lượng và vải lúc lập. */
export function missingPlans(code: string, ordered: Ratio, { width, direction, margin, gap }: Settings) {
  const order = orderOf(code)
  if (!order.cutting) return "Mã hàng này chưa có phương án ghi sẵn."
  const changed = sizes.some(size => ordered[size] !== order.ordered[size]) ? ["số lượng", "bước Đơn, rập, vải"]
    : width !== order.width || direction ? ["khổ và chiều vải", "bước Đơn, rập, vải"]
      : margin || gap ? ["biên và khoảng cách", "tab Vải của chế độ 2D"] : null
  return changed && `Chưa có phương án ghi sẵn cho ${changed[0]} này. Đổi lại ở ${changed[1]} để xem.`
}

/** Thay số lượng, vải và giá của một mã đang có, hoàn tác được. Trả về sơ đồ cần mở, hoặc null khi chưa đổi được. */
function replaceOrder(code: string, next: { ordered: Ratio; fabric: Partial<Fabric>; price: number | null }, message: string) {
  const [first] = sameCode(state.markers, code), before = { ordered: state.ordered[code], fabric: fabricOf(first.settings), price: state.prices[code] ?? null }
  const put = ({ ordered, fabric, price }: typeof next) => {
    if (!changeFabric(code, fabric)) return false
    setOrdered(code, ordered)
    setPrice(code, price)
    return true
  }
  if (!put(next)) return null
  toast(message, () => { put(before) })
  return active().code === code ? state.id : first.id
}

/**
 * Nhận đơn từ file JSON của đề và trả về sơ đồ cần mở. Rập đã có thì chỉ thay số lượng và khổ vải của mã đó;
 * rập mới thì thêm một mã hàng với một sơ đồ trống, mỗi cỡ có đặt một bộ.
 */
export function importOrder(name: string, order: Order) {
  const known = orderWithPattern(order.pieces), amounts: Ratio = { S: 0, M: 0, L: 0, XL: 0, ...order.order }
  if (!known) {
    const { code } = addOrder(name, order), ratio = Object.fromEntries(sizes.map(size => [size, amounts[size] ? 1 : 0])) as Ratio
    setOrdered(code, amounts)
    toast(`Đã thêm mã hàng ${code}.`)
    return addMarker(code, ratio, Math.min(...sizes.filter(size => ratio[size]).map(size => amounts[size])))
  }
  const { code } = known, price = state.prices[code] ?? null
  return replaceOrder(code, { ordered: amounts, fabric: { width: order.W }, price }, `Đã nhập đơn của mã ${code}.`)
}

/* ---------- lịch sử đơn hàng ---------- */
export function orderNow(code: string): PastOrder {
  const { name, recorded, source } = orderOf(code), { settings } = sameCode(state.markers, code)[0]
  return {
    at: Date.now(), code, name, ordered: state.ordered[code], fabric: fabricOf(settings), price: state.prices[code] ?? null,
    ...(!recorded.length && { pieces: source }),
  }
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
/** Mở lại một đơn cũ, trả về sơ đồ cần mở. Mã nhập từ file không còn sau khi tải lại trang thì thêm lại. */
export function openPast({ code, ordered, fabric, price, pieces }: PastOrder) {
  const known = pieces ? orderWithPattern(pieces) : orderOf(code)
  if (known) return replaceOrder(known.code, { ordered, fabric, price }, `Đã mở lại đơn ${known.code}, ${num(setsPerPly(ordered))} sản phẩm.`)
  const id = importOrder(code, { W: fabric.width, order: ordered, pieces: pieces! })!, added = state.markers.find(m => m.id === id)!.code
  changeFabric(added, fabric)
  setPrice(added, price)
  return id
}

/* ---------- các lần chạy ---------- */
export function viewRun(id: number) {
  const marker = active(), found = marker.runs.find(r => r.id === id)
  if (!found || isBusy(state) || id === marker.run && !marker.dirty) return
  patch(m => ({ ...remember(m), items: found.items, run: id, dirty: false }), state.id, { selection: new Set() })
}
export function saveHand() {
  const { items, settings } = active()
  if (!isValid(findProblems(pieces, items, settings))) return toast("Sơ đồ chưa hợp lệ. Sửa các chi tiết tô đỏ trước khi lưu.")
  patch(m => addRun(m, "hand", 0, items))
  toast(`Đã lưu ${runName(active().runs.at(-1)!).toLowerCase()}.`)
}

/* ---------- duyệt ---------- */
export function statusOf(m: Marker): Status {
  if (isRunning(m)) return "running"
  if (m.queued) return "queued"
  if (m.run === null) return "new"
  if (m.review?.run === m.run && !isStale(m)) return m.review.approved ? "approved" : "review"
  return "done"
}
/** Các lần chạy đủ chi tiết và còn đúng với cài đặt vải hiện tại; chỉ những bản này được so sánh và duyệt. */
export const readyRuns = ({ runs, settings }: Pick<Marker, "runs" | "settings">) => runs.filter(r =>
  r.placed === r.items.length && r.width === usableWidth(settings) && r.gap >= settings.gap && isValid(findProblems(pieces, r.items, settings)))

/** Gửi lần chạy đang xem sang bước duyệt. Chỉ nhận sơ đồ đã lưu, hợp lệ và đủ chi tiết. */
export function requestReview() {
  const marker = active(), { run, dirty, items, settings, name, code } = marker
  if (isBusy(state) || run === null) return
  if (dirty) return toast("Lưu bản chỉnh tay trước khi duyệt.")
  if (isStale(marker)) return toast("Cài đặt vải đã đổi. Giác lại trước khi duyệt.")
  if (items.some(i => !i.placed) || !isValid(findProblems(pieces, items, settings))) return toast("Sơ đồ chưa đủ chi tiết hoặc chưa hợp lệ.")
  patch(m => ({ ...m, review: { run, approved: false } }))
  toast(`Đã gửi duyệt ${name} của mã ${code}.`)
}
/** Duyệt một lần chạy và đưa nó lên màn giác. Bản đang chỉnh dở vẫn hoàn tác về được. */
export function approve(id: number) {
  const marker = active(), found = readyRuns(marker).find(r => r.id === id)
  if (!found || isBusy(state)) return
  patch(m => ({
    ...(id === m.run && !m.dirty ? m : remember(m)),
    items: found.items, run: id, dirty: false, ran: m.settings, queued: false, review: { run: id, approved: true },
  }), state.id, { selection: new Set() })
  toast(`Đã duyệt ${runName(found).toLowerCase()} của ${marker.code} ${marker.name}.`)
}
export const reopen = () => patch(m => ({ ...m, review: null }))

export function setPrice(code: string, price: number | null) {
  const { [code]: _, ...rest } = state.prices
  setState({ prices: price ? { ...rest, [code]: price } : rest })
}

/* ---------- danh sách ---------- */
/** Thêm một sơ đồ trống vào mã hàng, trả về id của nó. */
export function addMarker(code: string, ratio: Ratio, plies: number) {
  const marker = newMarker(state.markers, code, ratio, plies)
  setState({ markers: [...state.markers, marker], list: { ...state.list, open: new Set([...state.list.open, code]) } })
  return marker.id
}

/* ---------- giác tự động ---------- */
/** Bộ ghi sẵn chỉ đúng với khổ, khoảng cách và chiều vải lúc ghi. */
const framesOf = ({ code, recording, settings }: Marker) => {
  const { recorded, width } = orderOf(code)
  if (recording === null || usableWidth(settings) !== width || settings.gap || settings.direction) return
  return recorded[recording].frames
}

let timer: ReturnType<typeof setInterval> | undefined
/** Giác tự động. Bản mẫu phát lại lần giác đã ghi; không có bản ghi thì xếp tạm vào chỗ trống. */
export async function nest(id = state.id, pace?: number) {
  const marker = state.markers.find(m => m.id === id)!, { settings } = marker
  if (isRunning(marker)) return
  const rest: Partial<State> = id === state.id ? { selection: new Set() } : {}
  if (framesOf(marker)) {
    if (marker.items.some(i => i.locked)) toast("Bản mẫu phát lại kết quả ghi sẵn nên chưa giữ các chi tiết đã khóa.")
    const limit = settings.quick ? Math.min(5, settings.maxSeconds) : settings.maxSeconds
    const speed = pace ?? (settings.quick ? 1 : Math.max(1, settings.maxSeconds / 12))
    patch(m => ({ ...remember(m), queued: false, job: { time: 0, speed, limit, frame: -1, curve: [], before: pick(m) } }), id, rest)
    if (!timer) timer = setInterval(() => tick(0.08), 80)
    return
  }
  toast("Chưa có lần giác ghi sẵn cho sơ đồ hoặc cài đặt này. Bản mẫu xếp tạm vào chỗ trống, hiệu suất sẽ thấp hơn lõi thật.")
  const started = Date.now()
  patch(m => ({ ...remember(m), items: emptyItems(orderOf(m.code).pieces, m.ratio), queued: false, filling: true }), id, rest)
  await fill(id)
  patch(m => addRun({ ...m, filling: false }, "auto", Math.max(1, Math.round((Date.now() - started) / 1000)), m.items), id)
  runQueue()
}
/** Khi không còn sơ đồ nào đang giác thì chạy sơ đồ chờ đầu tiên, đúng tốc độ lúc ghi. */
export function runQueue() {
  const next = state.markers.find(m => m.queued)
  if (next && !state.markers.some(isRunning)) nest(next.id, 1)
}

/** Tiến mọi lần phát lại thêm `seconds` giây thật. */
export function tick(seconds: number) {
  const running = state.markers.filter(m => m.job)
  for (const { id } of running) patch(m => advance(m, seconds), id)
  if (state.markers.filter(m => m.job).length < running.length) runQueue()
  if (!state.markers.some(m => m.job)) { clearInterval(timer); timer = undefined }
}
function advance(marker: Marker, seconds: number): Marker {
  const { settings, code } = marker, { frames } = orderOf(code).recorded[marker.recording!]
  const job = { ...marker.job!, time: Math.min(marker.job!.limit, marker.job!.time + seconds * marker.job!.speed) }
  let { items } = marker
  while (frames && job.frame + 1 < frames.length && frames[job.frame + 1].at <= job.time) {
    const { at, placements } = frames[++job.frame]
    items = placeRecorded(code, items, placements)
    job.curve = [...job.curve, [at, efficiencyOf(pieces, items, lengthOf(pieces, items), usableWidth(settings))]]
  }
  const next = { ...marker, items, job }
  const reached = settings.stopAtGoal && (job.curve.at(-1)?.[1] ?? 0) >= settings.goal
  return job.time >= job.limit || reached ? finish(next) : next
}
function finish(marker: Marker): Marker {
  const job = marker.job!, idle = { ...marker, job: null }
  if (job.frame < 0) return { ...idle, ...job.before, undo: marker.undo.slice(0, -1) }
  return addRun(idle, "auto", Math.max(1, Math.round(job.time)), marker.items, job.curve)
}
export function stopJob(id = state.id) {
  if (!state.markers.find(m => m.id === id)?.job) return
  patch(finish, id)
  runQueue()
}
