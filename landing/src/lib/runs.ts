import raw from "../runs.json?raw"
import type { Pose, Shape } from "./data.ts"

export type PlanRun = {
  order: string
  mode: "free" | "set" | "one"
  width: number
  efficiency: number
  /** Metres for the whole order. */
  total: number
  markers: number
  seconds: number
  minutes: number
  products: number
  /** Plans of this run that passed the separate checker. The data script stops when one fails. */
  options: number
  /** The marker that uses the most fabric. */
  marker: { ratio: string; length: number; efficiency: number; s: Shape[]; p: Pose[] }
}

export const { date, runs } = JSON.parse(raw) as { date: string; runs: PlanRun[] }
export const checkedOptions = runs.reduce((sum, r) => sum + r.options, 0)
