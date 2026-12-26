import { data, points, type Pose } from "./data.ts"

const { toy } = data
/** Visible cloth in mm, enough for the loose start. */
export const VIEW = 2150
/** Hand placing is coarse, so an overlap counts only when deeper than this (mm). */
const SLACK = 3

const outline = toy.s.map((s) => points(s[0]))
const samples = outline.map((poly) =>
  poly.flatMap(([ax, ay], i) => {
    const [bx, by] = poly[(i + 1) % poly.length]
    const n = Math.ceil(Math.hypot(bx - ax, by - ay) / 12)
    return Array.from({ length: n }, (_, k) => [ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n])
  }),
)
export const half = outline.map((poly) => [
  Math.max(...poly.map((p) => Math.abs(p[0]))),
  Math.max(...poly.map((p) => Math.abs(p[1]))),
])
export const longest = 2 * Math.max(...half.map((h) => h[0]))
const cutArea = toy.p.reduce((sum, p) => sum + toy.a[p[0]], 0)

export const usedLength = (poses: Pose[]) => Math.max(...poses.map((p) => p[1] + half[p[0]][0]))
export const efficiency = (poses: Pose[]) => (100 * cutArea) / toy.W / usedLength(poses)

/** Loose but valid: large pieces first, stacked in columns. */
export function looseStart(): Pose[] {
  const order = toy.p.map((_, i) => i).sort((a, b) => toy.a[toy.p[b][0]] - toy.a[toy.p[a][0]])
  const out: Pose[] = []
  let x = 0
  let y = 0
  let column = 0
  for (const i of order) {
    const shape = toy.p[i][0]
    const [w, h] = half[shape]
    if (y + 2 * h > toy.W) {
      x += column + 20
      y = 0
      column = 0
    }
    out[i] = [shape, x + w, y + h, 0]
    y += 2 * h + 12
    column = Math.max(column, 2 * w)
  }
  return out
}

export function moveTo([shape, , , turned]: Pose, x: number, y: number): Pose {
  const [w, h] = half[shape]
  return [shape, Math.max(w, Math.min(VIEW - w, x)), Math.max(h, Math.min(toy.W - h, y)), turned]
}

/** How far the point lies inside the piece, 0 when outside. */
function depth(x: number, y: number, [shape, cx, cy, turned]: Pose) {
  const g = turned ? -1 : 1
  const px = (x - cx) * g
  const py = (y - cy) * g
  if (Math.abs(px) > half[shape][0] || Math.abs(py) > half[shape][1]) return 0
  const poly = outline[shape]
  let inside = false
  let near = Infinity
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, ay] = poly[j]
    const [bx, by] = poly[i]
    const dx = bx - ax
    const dy = by - ay
    if (ay > py !== by > py && px < (dx * (py - ay)) / dy + ax) inside = !inside
    const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy || 1)))
    near = Math.min(near, Math.hypot(px - ax - t * dx, py - ay - t * dy))
  }
  return inside ? near : 0
}

const pokes = (a: Pose, b: Pose) => {
  const g = a[3] ? -1 : 1
  return samples[a[0]].some(([x, y]) => depth(a[1] + x * g, a[2] + y * g, b) > SLACK)
}

export function overlapping(poses: Pose[]) {
  const hits = new Set<number>()
  poses.forEach((a, i) =>
    poses.slice(0, i).forEach((b, j) => {
      const far =
        Math.abs(a[1] - b[1]) > half[a[0]][0] + half[b[0]][0] || Math.abs(a[2] - b[2]) > half[a[0]][1] + half[b[0]][1]
      if (!far && (pokes(a, b) || pokes(b, a))) hits.add(i).add(j)
    }),
  )
  return hits
}
