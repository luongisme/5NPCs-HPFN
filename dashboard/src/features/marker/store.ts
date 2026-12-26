import { useSyncExternalStore } from "react"
import { measure, splitPlies, type PlanKey } from "./cutplan"
import { num } from "./format"
import {
  defaults, efficiencyOf, emptyItems, findProblems, findSpot, isValid, lengthOf, nextId, shapeOf, slideDistance,
  turn, usableWidth, type Item, type Settings,
} from "./layout"
import { type Point, type Ratio, type Size, sizes } from "../../lib/plan"
import { ordered, pieceList, pieces, recorded, recordedWidth, type RecordedPlacement } from "../../demo/order228"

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
  placed: number
  items: Item[]
  curve: Curve
}
export type Snapshot = { items: Item[]; run: number | null; dirty: boolean }
export type Job = { time: number; speed: number; limit: number; frame: number; curve: Curve; before: Snapshot }
export type Marker = Snapshot & {
  id: string
  name: string
  /** Vị trí trong bộ đã ghi sẵn. */
  recording: number
  ratio: Ratio
  plies: number
  settings: Settings
  runs: Run[]
  /** Cài đặt vải đã đổi sau lần chạy gần nhất. */
  stale: boolean
  undo: Snapshot[]
  redo: Snapshot[]
  job: Job | null
}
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
  filling: boolean
  toast: string | null
}

const pick = ({ items, run, dirty }: Marker): Snapshot => ({ items, run, dirty })
const historyLimit = 80

/* ---------- lần chạy ---------- */
function placeRecorded(items: Item[], placements: RecordedPlacement[]): Item[] {
  const waiting = Map.groupBy(placements, ([piece]) => pieceList[piece].key)
  return items.map(item => {
    const spot = waiting.get(item.piece)?.shift()
    return spot ? { ...item, placed: true, tx: spot[1], ty: spot[2], angle: spot[3], locked: false, group: 0 } : item
  })
}

function addRun(marker: Marker, kind: Run["kind"], seconds: number, items: Item[], curve: Curve = []): Marker {
  const length = lengthOf(pieces, items), width = usableWidth(marker.settings)
  const run: Run = {
    id: nextId(), kind, number: marker.runs.filter(r => r.kind === kind).length + 1, seconds, length, width, items, curve,
    efficiency: efficiencyOf(pieces, items, length, width), placed: items.filter(i => i.placed).length,
  }
  return { ...marker, items, runs: [...marker.runs, run], run: run.id, dirty: false, stale: false }
}
export const runName = ({ kind, number }: Run) =>
  kind === "plan" ? "Bản phương án" : kind === "hand" ? `Chỉnh tay ${number}` : `Lần ${number}`

function firstMarkers(): Marker[] {
  return recorded.markers.map(({ ratio, draft, planned }, i) => {
    const items = emptyItems(pieces, ratio)
    const empty: Marker = {
      id: `m${i + 1}`, name: `SD-0${i + 1}`, recording: i, ratio, items, run: null, dirty: false, stale: false,
      plies: recorded.plans.A.find(([marker]) => marker === i)?.[1] ?? 0,
      settings: { ...defaults, width: recordedWidth, goal: i ? 84 : defaults.goal },
      runs: [], undo: [], redo: [], job: null,
    }
    const tried = draft ? addRun(empty, "auto", 15, placeRecorded(items, draft)) : empty
    return addRun(tried, "plan", 0, placeRecorded(items, planned))
  })
}

/* ---------- kho trạng thái ---------- */
export const firstState = (): State => ({
  markers: firstMarkers(), id: "m1", selection: new Set(), tool: "select", solid: false, tab: "piece", solidTab: "layers",
  plan: "A", table: 0, layers: null, highlight: null, grain: true, nudge: 10, filling: false, toast: null,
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
export const isBusy = (s: State) => s.filling || !!activeMarker(s).job

function patch(change: (marker: Marker) => Marker, id = state.id, rest: Partial<State> = {}) {
  setState({ ...rest, markers: state.markers.map(m => m.id === id ? change(m) : m) })
}

let toastTimer: ReturnType<typeof setTimeout> | undefined
export function toast(text: string) {
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => setState({ toast: null }), 4200)
  setState({ toast: text })
}
const limitText = (s: Settings) => `${num(s.maxLength / 1000, s.maxLength % 1000 ? 1 : 0)} m`

/* ---------- hoàn tác ---------- */
const remember = (marker: Marker, before = pick(marker)): Marker =>
  ({ ...marker, undo: [...marker.undo, before].slice(-historyLimit), redo: [] })

/** Ghi một bước sửa. `before` là trạng thái trước khi kéo, vì lúc kéo chi tiết đã dời rồi. */
function commit(items: Item[], rest: Partial<State> = {}, before?: Snapshot) {
  patch(m => ({ ...remember(m, before), items, dirty: true }), state.id, rest)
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
  const plies = new Map(recorded.plans[plan])
  const markers = state.markers.map(m => ({ ...m, plies: plies.get(m.recording) ?? m.plies }))
  setState({ plan, markers, table: 0, layers: null })
  if (!plies.has(active().recording)) openMarker(markers[0].id)
}

/** Các sơ đồ của một phương án; mỗi sơ đồ lấy bản ngắn nhất đã có. */
export function planSheets(markers: Marker[], plan: PlanKey) {
  return recorded.plans[plan].map(([recording, plies]) => {
    const marker = markers.find(m => m.recording === recording)!
    const lengths = marker.runs.filter(r => r.placed === r.items.length && r.width === recordedWidth).map(r => r.length)
    return { marker: marker.id, ratio: marker.ratio, plies, length: Math.min(...lengths) }
  })
}
export function planMetrics(markers: Marker[], plan: PlanKey, { maxPlies, endLoss }: Settings) {
  return measure(planSheets(markers, plan), pieces, recordedWidth, maxPlies, endLoss)
}
export const orderTotal = sizes.reduce((sum, size) => sum + ordered[size], 0)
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
  patch(m => ({ ...remember(m), dirty: true }), id, { filling: true })
  await fill(id)
  setState({ filling: false })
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
const fabricKeys: (keyof Settings)[] = ["width", "margin", "gap", "direction"]
export function changeSettings(change: Partial<Settings>) {
  patch(m => ({
    ...m, settings: { ...m.settings, ...change },
    stale: m.stale || m.runs.length > 0 && fabricKeys.some(key => key in change && change[key] !== m.settings[key]),
  }))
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

/** Bộ ghi sẵn chỉ đúng với khổ, khoảng cách và chiều vải lúc ghi. */
const canReplay = ({ settings }: Marker) =>
  usableWidth(settings) === recordedWidth && !settings.gap && settings.direction === 0

let timer: ReturnType<typeof setInterval> | undefined
/** Giác tự động. Bản mẫu phát lại lần giác đã ghi; cài đặt khác lúc ghi thì xếp tạm vào chỗ trống. */
export async function nest() {
  if (isBusy(state)) return
  const { id } = state, marker = active(), { settings } = marker
  if (canReplay(marker)) {
    if (marker.items.some(i => i.locked)) toast("Bản mẫu phát lại kết quả ghi sẵn nên chưa giữ các chi tiết đã khóa.")
    const limit = settings.quick ? Math.min(5, settings.maxSeconds) : settings.maxSeconds
    const speed = settings.quick ? 1 : Math.max(1, settings.maxSeconds / 12)
    patch(m => ({ ...remember(m), job: { time: 0, speed, limit, frame: -1, curve: [], before: pick(m) } }), id, { selection: new Set() })
    if (!timer) timer = setInterval(() => tick(0.08), 80)
    return
  }
  toast("Chưa có lần giác ghi sẵn cho cài đặt này. Bản mẫu xếp tạm vào chỗ trống, hiệu suất sẽ thấp hơn lõi thật.")
  const started = Date.now()
  patch(m => ({ ...remember(m), items: emptyItems(pieces, m.ratio) }), id, { filling: true, selection: new Set() })
  await fill(id)
  patch(m => addRun(m, "auto", Math.max(1, Math.round((Date.now() - started) / 1000)), m.items), id, { filling: false })
}

/** Tiến mọi lần phát lại thêm `seconds` giây thật. */
export function tick(seconds: number) {
  for (const { id, job } of state.markers) if (job) patch(m => advance(m, seconds), id)
  if (!state.markers.some(m => m.job)) { clearInterval(timer); timer = undefined }
}
function advance(marker: Marker, seconds: number): Marker {
  const { settings, recording } = marker, { frames } = recorded.markers[recording]
  const job = { ...marker.job!, time: Math.min(marker.job!.limit, marker.job!.time + seconds * marker.job!.speed) }
  let { items } = marker
  while (job.frame + 1 < frames.length && frames[job.frame + 1].at <= job.time) {
    const { at, placements } = frames[++job.frame]
    items = placeRecorded(items, placements)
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
export const stopJob = () => { if (active().job) patch(finish) }
