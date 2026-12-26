import { data, num, points, SIZES, type Frame, type Mode, type Pose } from "./data.ts"

export const job = data.files[data.how.replay.job]
export const PIECES = job.r.free.p.length
export const VIEW = 4500
const SCALE = 0.4
type Drawn = { x: number; y: number; deg: number; scale: number; shown: boolean }

/** One row per size, the same piece type in the same column. */
function catalogue(shapes: number[]): Drawn[] {
  const size = job.s.map((s) => {
    const p = points(s[0])
    return [Math.max(...p.map((q) => q[0])) * 2 * SCALE, Math.max(...p.map((q) => q[1])) * 2 * SCALE]
  })
  const rows = SIZES.map((_, z) =>
    shapes.map((s, i) => [s, i]).filter(([s]) => job.s[s][4] === z).sort((a, b) => a[0] - b[0]),
  )
  const area = (c: number) => size[rows[0][c][0]][0] * size[rows[0][c][0]][1]
  const columns = rows[0].map((_, c) => c)
  const big = [...columns].sort((a, b) => area(b) - area(a)).slice(0, 4)
  const small = columns.filter((c) => !big.includes(c))
  const widest = (c: number) => Math.max(...rows.map((r) => size[r[c][0]][0]))
  const bigW = Math.max(...big.map(widest)) + 30
  const left = 240 + 2 * bigW
  const gap = (VIEW - 20 - left - small.reduce((sum, c) => sum + widest(c), 0)) / small.length
  const out: Drawn[] = []
  rows.forEach((row, z) => {
    const y = job.W - ((z + 0.5) * job.W) / 4
    const put = (c: number, x: number, dy = 0) => {
      out[row[c][1]] = { x, y: y + dy, deg: 0, scale: SCALE, shown: true }
    }
    big.forEach((c, j) => put(c, 240 + bigW * ((j % 2) + 0.5), j < 2 ? 84 : -84))
    let x = left + gap / 2
    for (const c of small) {
      put(c, x + widest(c) / 2)
      x += widest(c) + gap
    }
  })
  return out
}

const INTRO: Record<Mode, string> = {
  all: "Mọi mảnh quay cùng một phía",
  set: "Mỗi bộ quay một phía",
  free: "Mỗi mảnh được quay một trong hai phía",
}

export function buildReplay(mode: Mode) {
  const log = data.replay[mode]
  const states: (Pose | undefined)[][] = []
  let state: (Pose | undefined)[] = []
  for (const frame of log) {
    state = [...state]
    for (const [i, ...pose] of frame[6]) state[i] = pose
    states.push(state)
  }
  const last = state as Pose[]
  const shapes = last.map((p) => p[0])
  const shelf = catalogue(shapes)
  const drawn: Drawn[][] = [
    shelf,
    shelf.map((d, i) => ({ ...d, deg: mode === "set" ? last[i][3] * 180 : 0 })),
    ...states.map((s) =>
      shelf.map((d, i) => {
        const p = s[i]
        return p ? { x: p[1], y: p[2], deg: p[3] * 180, scale: 1, shown: true } : { ...d, shown: false }
      }),
    ),
  ]
  const frames: Frame[] = [
    [0, 0, VIEW, 0, `${num(SIZES.length)} bộ quần: mỗi hàng là một cỡ`, [], []],
    [1, 0, VIEW, 0, INTRO[mode], [], []],
    ...log,
  ]
  return { frames, drawn, shapes }
}
