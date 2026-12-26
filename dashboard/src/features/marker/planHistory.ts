import { continuePlan, getPlanOrder, rerunPlan, type PlanRow } from "../../lib/api"
import { markerHash } from "./place"
import { planSettings, restorePlan } from "./server"
import { getState, toast } from "./store"

export const pinnedFirst = (rows: PlanRow[]) => [...rows.filter(r => r.pinned), ...rows.filter(r => !r.pinned)]
export const canRerun = (r: PlanRow) => r.state !== "queued" && r.state !== "running"
export const canContinue = (r: PlanRow, hasOption: boolean) => canRerun(r) && hasOption

const pending = new Set<string>()
export async function historyAction(row: PlanRow, action: "continue" | "rerun") {
  const { plan_id } = row, { code, settings, work, limits } = getState()
  if (pending.has(plan_id) || !canRerun(row)) return
  if (action === "continue" && Object.values(work).some(w => w.planId === plan_id && w.busy)) return
  pending.add(plan_id)
  try {
    if (action === "continue") {
      await continuePlan(plan_id, settings[code].minutes)
      return row
    }
    const order = await getPlanOrder(plan_id)
    if (getState().settings[code] !== settings[code] || getState().limits[code] !== limits[code]) throw Error("Thiết lập đã đổi. Hãy chạy lại.")
    const input = planSettings(code, order.pieces)
    const result = await rerunPlan(plan_id, input)
    return { ...result, order_name: row.order_name, mode: input.mode, limits: input.limits, max_minutes: input.max_minutes, angles: input.angles }
  } finally {
    pending.delete(plan_id)
  }
}

export async function runHistory(row: PlanRow, action: "open" | "continue" | "rerun", close: () => void) {
  const { code, id } = getState(), hash = location.hash
  const target = action === "open" ? row : await historyAction(row, action)
  if (!target) return toast("Kế hoạch đang chạy.")
  const open = () => {
    location.hash = markerHash(target.plan_id + "-1")
    void restorePlan(target.plan_id, 1, target, true)
    close()
  }
  if (getState().code !== code || getState().id !== id || location.hash !== hash || getState().tool === "ruler") {
    toast("Đã nhận yêu cầu chạy kế hoạch " + (row.order_name || row.name), open, "Mở")
  } else open()
}
