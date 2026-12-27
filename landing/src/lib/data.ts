import raw from "../data.json?raw"
import benchRaw from "../bench.json?raw"

export type Mode = "all" | "set" | "free"
/** Outline centred on its bounding box, arrow position, free radius there, size index, piece name. */
export type Shape = [path: string, arrowX: number, arrowY: number, radius: number, size: number, id: string]
export type Pose = [shape: number, x: number, y: number, turned: number]
export type Run = { L: number; e: number; p: Pose[] }
export type Job = { W: number; s: Shape[]; r: Record<Mode, Run> }
/** Only the pieces that changed since the previous frame are in `moves`. */
export type Frame = [
  step: number,
  seconds: number,
  width: number,
  best: number,
  text: string,
  hits: number[],
  moves: [piece: number, ...Pose][],
]
export type Table = [length: number, plies: number, sets: [size: string, count: number][]]
export type BigRun = {
  n: number
  ok: number
  avg: number
  med: number
  secs: number
  w: number
  h: [from: number, count: number][]
  note: string
}

type Data = {
  k: BigRun | null
  /** The job of the replay. */
  job: Job
  replay: Record<Mode, Frame[]>
  toy: { W: number; s: Shape[]; p: Pose[]; L: number; e: number; a: number[] }
  plans: { A: Table[]; C: Table[] }
  /** Which jobs were run and how. */
  how: {
    replay: { job: string; secs: number; threads: number }
    order: { name: string; minutes: number; mode: Mode }
  }
}

/** One measured order: efficiency of plan A, its fabric, then plans B and C. `minutes` and `threads` are there only when they differ from the long run. */
export type BenchRow = { order: string; a: number; metres: number; longest: number; b: number; c: number; minutes?: number; threads?: number }
/** The marker of plan A that uses the most fabric. */
export type Picture = { W: number; L: number; e: number; sets: [size: string, count: number][]; s: Shape[]; p: Pose[] }
type Bench = { minutes: number; threads: number; rows: BenchRow[]; pictures: Record<string, Picture> }

export const data = JSON.parse(raw) as Data
/** Never mix these with runs.json: the runs there take fewer minutes. */
export const bench = JSON.parse(benchRaw) as Bench
export const SIZES = ["S", "M", "L", "XL"]
export const MODES: { key: Mode; label: string }[] = [
  { key: "all", label: "Tất cả một chiều" },
  { key: "set", label: "Mỗi bộ một chiều" },
  { key: "free", label: "Tự do" },
]
/** Measured orders, best efficiency first. */
export const ROWS = [...bench.rows].sort((a, b) => b.a - a.a)
export const JOBS = ROWS.map((r) => r.order)
const mean = (pick: (row: BenchRow) => number) => ROWS.reduce((sum, r) => sum + pick(r), 0) / ROWS.length
export const averageNow = mean((r) => r.a)
export const averageB = mean((r) => r.b)
export const averageC = mean((r) => r.c)
export const totalMetres = ROWS.reduce((sum, r) => sum + r.metres, 0)
export const conditions = `${bench.minutes} phút mỗi đơn, ${bench.threads} luồng`
/** Orders that ran for a different time. Say so wherever the average is shown. */
export const SHORT_ROWS = ROWS.filter((r) => r.minutes)
export const averageConditions = SHORT_ROWS.length ? [`${ROWS.length - SHORT_ROWS.length} đơn chạy ${bench.minutes} phút`, ...SHORT_ROWS.map((r) => `${r.order} chạy ${r.minutes} phút`)].join(", ") : conditions
/** The best contest marker at least twice as long as the cloth is wide, because the first frame on the page is a wide one. The practice order dev3 is left out. */
export const HERO_JOB = ROWS.find((r) => r.order !== "dev3-105-pcs" && bench.pictures[r.order].L > 2 * bench.pictures[r.order].W)?.order ?? JOBS[0]
export const ORDER = data.how.order.name
export const ruleName = (mode: Mode) => MODES.find((m) => m.key === mode)!.label.toLowerCase()
/** The dashboard is one level up, except when `npm run dev` runs in landing/ (port 5175).
 *  Empty when the page is hosted on its own (build:host) and VITE_DASHBOARD_URL is not set yet. */
const dashboard: string =
  import.meta.env.VITE_DASHBOARD_URL ||
  (import.meta.env.DEV && import.meta.env.BASE_URL === "/" ? "http://localhost:5173/" : import.meta.env.MODE === "host" ? "" : "../")
/** Without an address, everything that opens the dashboard is left out. */
export const HAS_DASHBOARD = dashboard !== ""
/** Pages of the dashboard. */
export const DASHBOARD = {
  list: `${dashboard}#giac/danh-sach`,
  marker: `${dashboard}#giac`,
  compare: `${dashboard}#giac/order-228/so-sanh`,
  run: `${dashboard}#giac/order-228/don`,
}

export function num(value: number, digits = 0) {
  return value.toLocaleString("vi-VN", { minimumFractionDigits: digits, maximumFractionDigits: digits })
}
export const points = (path: string) =>
  path
    .slice(1, -1)
    .split("L")
    .map((q) => q.split(" ").map(Number) as [number, number])

export const meters = (plan: Table[]) => plan.reduce((sum, [length, plies]) => sum + length * plies, 0) / 1000
/** Fabric the HPFN plan saves on the whole order, in metres. */
export const orderSaved = meters(data.plans.C) - meters(data.plans.A)
