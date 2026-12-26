import { bounds, boxesNear, moveBox, moveShape, overlaps, signedArea, type Shape } from "./geometry"
import { type OrderPiece, type Point, type Ratio, type Size } from "../../lib/plan"
import { num } from "../../lib/format"

export type Angle = 0 | 180
export type Piece = { id: string; key: string; size: Size; estimated?: boolean; name: string; quantity: number; points: Point[]; area: number }
export type Pieces = Map<string, Piece>

/** Một chi tiết của sơ đồ. `placed` sai nghĩa là còn nằm trong khay. */
export type Item = {
  id: number
  piece: string
  /** Bộ tính từ 1 trên mọi cỡ. Bản sao tính từ 0 trong từng bộ và mã rập. */
  set: number
  copy: number
  placed: boolean
  tx: number
  ty: number
  angle: Angle
  locked: boolean
  /** Số nhóm, 0 là không thuộc nhóm nào. */
  group: number
}

/** 0: tự do 0° hoặc 180°. 1: mỗi bộ một chiều. 2: cả sơ đồ một chiều. */
export type Direction = 0 | 1 | 2
export type Settings = {
  /** Khổ vải, mm. */
  width: number
  maxLength: number
  /** Hao phí đầu bàn cho mỗi lớp, mm. */
  endLoss: number
  maxPlies: number
  /** Phần trăm vải dự phòng cộng vào định mức. */
  reserve: number
  direction: Direction
  maxSeconds: number
  forced: Record<string, Angle>
  minutes: number
}
/** Phần cài đặt thuộc về vải, dùng chung cho mọi sơ đồ của một mã hàng. */
export type Fabric = Pick<Settings, "width" | "direction" | "maxLength" | "maxPlies">
export const fabricOf = ({ width, direction, maxLength, maxPlies }: Fabric): Fabric =>
  ({ width, direction, maxLength, maxPlies })

export const lengthLimit = 8000
export const pliesLimit = 80
/** Mức trần của ban tổ chức. Xóa trống thì về mức trần, không để máy tự đề xuất cao hơn. */
export function capLimit(key: "max_plies" | "table_len" | "max_sets", value: number | null) {
  const cap = key === "max_plies" ? pliesLimit : key === "table_len" ? lengthLimit : null
  return cap == null ? value : Math.min(value ?? cap, cap)
}
export const defaults: Settings = {
  width: 1500, maxLength: lengthLimit, endLoss: 0, maxPlies: pliesLimit, reserve: 3,
  direction: 0, maxSeconds: 100, forced: {}, minutes: 5,
}

export function toPiece({ id, size, quantity, vertices }: OrderPiece, name: string): Piece {
  return { id, key: `${size}|${id}`, size, name, quantity, points: vertices, area: Math.abs(signedArea(vertices)) }
}

let lastId = 0
export const nextId = () => ++lastId

/** Đủ chi tiết cho tỉ lệ cỡ đã cho, tất cả còn trong khay. */
export function emptyItems(pieces: Pieces, ratio: Ratio, allocate = nextId): Item[] {
  const offsets = new Map<string, number>()
  let count = 0
  for (const [size, sets] of Object.entries(ratio)) {
    offsets.set(size, count)
    count += sets
  }
  return [...pieces.values()].flatMap(({ key, size, quantity }) =>
    Array.from({ length: quantity * (ratio[size] ?? 0) }, (_, i): Item => ({
      id: allocate(), piece: key, set: offsets.get(size)! + Math.floor(i / quantity) + 1, copy: i % quantity,
      placed: false, tx: 0, ty: 0, angle: 0, locked: false, group: 0,
    })))
}

export function shapeOf(pieces: Pieces, { piece, angle, tx, ty }: Item): Shape {
  const sign = angle ? -1 : 1
  const points = pieces.get(piece)!.points.map(([x, y]): Point => [sign * x + tx, sign * y + ty])
  return { points, box: bounds(points) }
}

export const usableWidth = (s: Settings) => s.width
export const setsPerPly = (ratio: Ratio) => Object.values(ratio).reduce((sum, n) => sum + n, 0)

export const lengthOf = (pieces: Pieces, items: Item[]) =>
  items.reduce((max, item) => item.placed ? Math.max(max, shapeOf(pieces, item).box.right) : max, 0)

/** Hiệu suất (%) của các chi tiết đã đặt trên đoạn vải dài `length`. */
export function efficiencyOf(pieces: Pieces, items: Item[], length: number, width: number) {
  const area = items.reduce((sum, item) => item.placed ? sum + pieces.get(item.piece)!.area : sum, 0)
  return length ? area / (length * width) * 100 : 0
}

export type Problems = {
  overlaps: number
  overlapping: Set<number>
  outside: Set<number>
  wrongWay: Set<number>
}
export const isValid = (p: Problems) => !p.overlaps && !p.outside.size && !p.wrongWay.size
/** Liệt kê lỗi vị trí thành một câu. */
export function problemText({ overlaps, outside, wrongWay }: Problems, { maxLength }: Settings) {
  return [
    overlaps && `${overlaps} chỗ chồng lấn`,
    outside.size && `${outside.size} chi tiết ra ngoài khổ vải` + (Number.isFinite(maxLength) ? ` hoặc quá ${num(maxLength / 1000, maxLength % 1000 ? 1 : 0)} m` : ""),
    wrongWay.size && `${wrongWay.size} chi tiết sai chiều vải`,
  ].filter(Boolean).join(", ")
}
export const problemCount = (p: Problems) => p.overlaps + p.outside.size + p.wrongWay.size

const setKey = (pieces: Pieces, item: Item) => `${pieces.get(item.piece)!.size}|${item.set}`

/** Các chi tiết phải cùng chiều với nhau theo chiều vải đang chọn. */
function wayGroups(pieces: Pieces, items: Item[], direction: Direction) {
  if (!direction) return []
  const groups = Map.groupBy(items.filter(i => i.placed), i => direction === 2 ? "" : setKey(pieces, i))
  return [...groups.values()]
}

export function findProblems(pieces: Pieces, items: Item[], settings: Settings): Problems {
  const width = usableWidth(settings), slack = 0.05
  const placed = items.filter(i => i.placed).map(item => ({ id: item.id, shape: shapeOf(pieces, item) }))
  const problems: Problems = { overlaps: 0, overlapping: new Set(), outside: new Set(), wrongWay: new Set() }
  placed.forEach(({ id, shape }, i) => {
    const { left, top, right, bottom } = shape.box
    if (left < -slack || top < -slack || bottom > width + slack || right > settings.maxLength + slack) problems.outside.add(id)
    for (const other of placed.slice(0, i)) if (overlaps(shape, other.shape)) {
      problems.overlaps++
      problems.overlapping.add(id).add(other.id)
    }
  })
  for (const item of items) {
    const forced = forcedAngle(pieces, item, settings)
    if (item.placed && forced != null && item.angle !== forced) problems.wrongWay.add(item.id)
  }
  for (const group of wayGroups(pieces, items, settings.direction)) {
    const turned = group.filter(i => i.angle), straight = group.filter(i => !i.angle)
    for (const { id } of turned.length < straight.length ? turned : straight) {
      if (turned.length && straight.length) problems.wrongWay.add(id)
    }
  }
  return problems
}

/** Xoay 180° tại chỗ, tâm khung bao giữ nguyên. */
export function turn(pieces: Pieces, item: Item): Item {
  const { left, right, top, bottom } = shapeOf(pieces, item).box
  return { ...item, angle: item.angle ? 0 : 180, tx: left + right - item.tx, ty: top + bottom - item.ty }
}

/** Quãng đường (mm) mà `moving` đi được theo hướng (dx, dy) trước khi chạm; null nếu đang chồng lấn sẵn. */
export function slideDistance(pieces: Pieces, items: Item[], moving: Item[], settings: Settings, dx: number, dy: number) {
  const width = usableWidth(settings), ids = new Set(moving.map(i => i.id))
  const others = items.filter(i => i.placed && !ids.has(i.id)).map(i => shapeOf(pieces, i))
  const shapes = moving.map(i => shapeOf(pieces, i))
  const free = (d: number) => shapes.every(shape => {
    const box = moveBox(shape.box, dx * d, dy * d)
    if (box.left < -tiny || box.top < -tiny || box.bottom > width + tiny || box.right > settings.maxLength + tiny) return false
    const near = others.filter(o => boxesNear(box, o.box, 0))
    if (!near.length) return true
    const moved = moveShape(shape, dx * d, dy * d)
    return !near.some(o => overlaps(moved, o))
  })
  if (!free(0)) return null
  let distance = 0
  while (distance < 2 * lengthLimit && free(distance + 5)) distance += 5
  for (let step = 2.5; step > 0.1; step /= 2) if (free(distance + step)) distance += step
  return distance
}
const tiny = 0.01

export function forcedAngle(pieces: Pieces, item: Item, settings: Settings) {
  const id = pieces.get(item.piece)!.id
  return !settings.direction && Object.hasOwn(settings.forced, id) ? settings.forced[id] : undefined
}

/** Các góc được phép cho một chi tiết sắp đặt, theo chiều vải và những chi tiết đã đặt. */
function anglesFor(pieces: Pieces, items: Item[], item: Item, direction: Direction): Angle[] {
  if (!direction) return [0, 180]
  const mate = items.find(i => i.placed && i.id !== item.id && (direction === 2 || setKey(pieces, i) === setKey(pieces, item)))
  return mate ? [mate.angle] : direction === 2 ? [0] : [0, 180]
}

/** Chỗ trống gần đầu bàn nhất cho một chi tiết, dò theo lưới 15 mm; null nếu hết chiều dài cho phép. */
export function findSpot(pieces: Pieces, items: Item[], item: Item, settings: Settings): Item | null {
  const step = 15, width = usableWidth(settings)
  const others = items.filter(i => i.placed && i.id !== item.id).map(i => shapeOf(pieces, i))
  const end = others.reduce((max, o) => Math.max(max, o.box.right), 0)
  let best: { item: Item; right: number } | null = null
  const forced = forcedAngle(pieces, item, settings)
  for (const angle of forced == null ? anglesFor(pieces, items, item, settings.direction) : [forced]) {
    const spot = { ...item, angle, tx: 0, ty: 0, placed: true }
    const shape = shapeOf(pieces, spot), { box } = shape
    const w = box.right - box.left, h = box.bottom - box.top
    search: for (let x = 0; x <= end; x = x < end ? Math.min(x + step, end) : Infinity) {
      if (x + w > settings.maxLength || best && x + w >= best.right) break
      for (let y = 0; y <= width - h; y = y < width - h ? Math.min(y + step, width - h) : Infinity) {
        const dx = x - box.left, dy = y - box.top, moved = moveBox(box, dx, dy)
        const near = others.filter(o => boxesNear(moved, o.box, 0))
        if (near.length) {
          const there = moveShape(shape, dx, dy)
          if (near.some(o => overlaps(there, o))) continue
        }
        best = { item: { ...spot, tx: dx, ty: dy }, right: x + w }
        break search
      }
    }
  }
  return best?.item ?? null
}
