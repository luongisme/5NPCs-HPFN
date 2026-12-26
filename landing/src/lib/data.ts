import raw from "../data.json?raw"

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
  files: Record<string, Job>
  tot: Record<Mode, [mm: number, efficiency: number]>
  replay: Record<Mode, Frame[]>
  toy: { W: number; s: Shape[]; p: Pose[]; L: number; e: number; a: number[] }
  plans: { A: Table[]; C: Table[] }
  /** Which jobs were run and how. */
  how: {
    run: { secs: number; threads: number; machine: string }
    replay: { job: string; secs: number; threads: number }
    order: { name: string; minutes: number; mode: Mode }
  }
}

export const data = JSON.parse(raw) as Data
export const SIZES = ["S", "M", "L", "XL"]
export const MODES: { key: Mode; label: string }[] = [
  { key: "all", label: "Tất cả một chiều" },
  { key: "set", label: "Mỗi bộ một chiều" },
  { key: "free", label: "Tự do" },
]
/** Job names, best efficiency under the free rule first. */
export const JOBS = Object.keys(data.files).sort((a, b) => data.files[b].r.free.e - data.files[a].r.free.e)
/** The best marker at least twice as long as the cloth is wide, because the first frame on the page is a wide one. */
export const HERO_JOB = JOBS.find((name) => data.files[name].r.free.L > 2 * data.files[name].W) ?? JOBS[0]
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
  compare: `${dashboard}#giac/m1/so-sanh`,
  run: `${dashboard}#xep`,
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
