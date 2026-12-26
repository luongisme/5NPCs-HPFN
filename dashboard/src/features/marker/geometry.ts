import type { Point } from "../../lib/plan"

// Mọi độ dài tính bằng mm.
export type Box = { left: number; top: number; right: number; bottom: number }
export type Shape = { points: Point[]; box: Box }

/** Chi tiết được chạm nhau. Lấn dưới mức này là sai số làm tròn, không phải chồng lấn. */
export const tolerance = 0.01

export function bounds(points: Point[]): Box {
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity }
  for (const [x, y] of points) {
    if (x < box.left) box.left = x
    if (x > box.right) box.right = x
    if (y < box.top) box.top = y
    if (y > box.bottom) box.bottom = y
  }
  return box
}

export function unite(boxes: Box[]): Box {
  return {
    left: Math.min(...boxes.map(b => b.left)),
    top: Math.min(...boxes.map(b => b.top)),
    right: Math.max(...boxes.map(b => b.right)),
    bottom: Math.max(...boxes.map(b => b.bottom)),
  }
}

export function signedArea(points: Point[]) {
  return points.reduce((sum, [x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length]
    return sum + x * ny - nx * y
  }, 0) / 2
}

export function moveShape({ points, box }: Shape, dx: number, dy: number): Shape {
  return { points: points.map(([x, y]) => [x + dx, y + dy]), box: moveBox(box, dx, dy) }
}
export const moveBox = (b: Box, dx: number, dy: number): Box =>
  ({ left: b.left + dx, top: b.top + dy, right: b.right + dx, bottom: b.bottom + dy })

/** Hai khung bao cách nhau dưới `gap`. */
export const boxesNear = (a: Box, b: Box, gap: number) =>
  a.left < b.right + gap && b.left < a.right + gap && a.top < b.bottom + gap && b.top < a.bottom + gap

export function inside([x, y]: Point, points: Point[]) {
  let odd = false
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    const [ax, ay] = points[i], [bx, by] = points[j]
    if (ay > y !== by > y && x < (bx - ax) * (y - ay) / (by - ay) + ax) odd = !odd
  }
  return odd
}

function toSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) {
  const dx = bx - ax, dy = by - ay
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)))
  return Math.hypot(x - ax - t * dx, y - ay - t * dy)
}

function toOutline(point: Point, points: Point[]) {
  let least = Infinity
  for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
    least = Math.min(least, toSegment(point, points[j], points[i]))
  }
  return least
}

function edgesCross(a: Point[], b: Point[]) {
  for (let i = 0, j = a.length - 1; i < a.length; j = i++) {
    const [ax, ay] = a[j], [bx, by] = a[i], ab = Math.hypot(bx - ax, by - ay) * tolerance
    for (let k = 0, l = b.length - 1; k < b.length; l = k++) {
      const [cx, cy] = b[l], [dx, dy] = b[k]
      if (Math.max(ax, bx) < Math.min(cx, dx) || Math.max(cx, dx) < Math.min(ax, bx)
        || Math.max(ay, by) < Math.min(cy, dy) || Math.max(cy, dy) < Math.min(ay, by)) continue
      const c = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax)
      const d = (bx - ax) * (dy - ay) - (by - ay) * (dx - ax)
      const p = (dx - cx) * (ay - cy) - (dy - cy) * (ax - cx)
      const q = (dx - cx) * (by - cy) - (dy - cy) * (bx - cx)
      const cd = Math.hypot(dx - cx, dy - cy) * tolerance
      if (c * d < 0 && p * q < 0 && Math.min(Math.abs(c), Math.abs(d)) > ab
        && Math.min(Math.abs(p), Math.abs(q)) > cd) return true
    }
  }
  return false
}

/** Một điểm nằm trong hình: giữa đoạn đầu tiên mà đường ngang qua tâm khung bao cắt được. */
function innerPoint({ points, box }: Shape): Point {
  const y = (box.top + box.bottom) / 2, cuts: number[] = []
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]
    if (ay > y !== by > y) cuts.push(ax + (bx - ax) * (y - ay) / (by - ay))
  })
  const [left, right] = cuts.sort((a, b) => a - b)
  return [(left + right) / 2, y]
}

/** Có đỉnh, trung điểm cạnh hoặc điểm trong của `a` nằm sâu trong `b`. Bắt các trường hợp mép trùng nhau mà không cắt nhau. */
function reachesInto(a: Shape, b: Shape) {
  const deep = (x: number, y: number) => x > b.box.left && x < b.box.right && y > b.box.top && y < b.box.bottom
    && inside([x, y], b.points) && toOutline([x, y], b.points) > tolerance
  return deep(...innerPoint(a)) || a.points.some(([x, y], i) => {
    const [nx, ny] = a.points[(i + 1) % a.points.length]
    return deep(x, y) || deep((x + nx) / 2, (y + ny) / 2)
  })
}

export const overlaps = (a: Shape, b: Shape) => boxesNear(a.box, b.box, -tolerance)
  && (edgesCross(a.points, b.points) || reachesInto(a, b) || reachesInto(b, a))

/** Hai hình chồng nhau hoặc cách nhau chưa đủ `gap`. */
export function tooClose(a: Shape, b: Shape, gap: number) {
  if (!boxesNear(a.box, b.box, gap)) return false
  if (overlaps(a, b)) return true
  if (!gap) return false
  return a.points.some(p => toOutline(p, b.points) < gap - tolerance)
    || b.points.some(p => toOutline(p, a.points) < gap - tolerance)
}

/** Chia đa giác thành tam giác bằng cách cắt tai, trả về chỉ số đỉnh. */
export function triangulate(points: Point[]) {
  const cross = (a: Point, b: Point, c: Point) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])
  const left = points.map((_, i) => i), triangles: number[] = []
  if (signedArea(points) < 0) left.reverse()
  while (left.length > 3) {
    const n = left.length
    const ear = left.findIndex((_, k) => {
      const i = left[(k + n - 1) % n], j = left[k], l = left[(k + 1) % n]
      const a = points[i], b = points[j], c = points[l]
      return cross(a, b, c) > 1e-6 && !left.some(t => t !== i && t !== j && t !== l
        && cross(a, b, points[t]) >= 0 && cross(b, c, points[t]) >= 0 && cross(c, a, points[t]) >= 0)
    })
    // Không còn tai nào nghĩa là các đỉnh còn lại gần như thẳng hàng: bỏ một đỉnh, không vẽ gì.
    if (ear < 0) { left.shift(); continue }
    triangles.push(left[(ear + n - 1) % n], left[ear], left[(ear + 1) % n])
    left.splice(ear, 1)
  }
  return [...triangles, ...left]
}

/** Đường bao viết thành lệnh vẽ của SVG. */
export const outline = (points: Point[]) => `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join("L")}Z`
