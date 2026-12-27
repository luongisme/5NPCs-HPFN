import { continuePlan, getPlanOrder, rerunPlan, type PlanRow } from "../../lib/api"
import { acceptedAddress, markerHash, replaceMarker } from "./place"
import { acceptInBackground, planSettings, rememberSearch, restorePlan } from "./server"
import { getState, sameOrder, toast } from "./store"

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
      const minutes = settings[code].minutes
      await continuePlan(plan_id, minutes)
      const continuedAt = row.elapsed_s ?? Object.values(work).find(w => w.planId === plan_id)?.status?.elapsed_s
      if (continuedAt != null) rememberSearch(plan_id, continuedAt, minutes)
      return { ...row, max_minutes: minutes, continuedAt }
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
  const { code, work } = getState()
  const target = action === "open" ? row : await historyAction(row, action)
  if (!target) return toast("Kế hoạch đang chạy.")
  const open = () => {
    location.hash = markerHash(target.plan_id + "-1")
    void restorePlan(target.plan_id, 1, target)
    close()
  }
  if (action === "open") return open()
  const state = getState()
  const address = state.code === code && (!row.order_name || sameOrder(code, row.order_name))
    && acceptedAddress(code, target.plan_id, work[code].planId, state.id)
  if (address && state.tool !== "ruler") {
    replaceMarker(address)
    void restorePlan(target.plan_id, 1, target, true)
    close()
  } else {
    acceptInBackground(code, target.plan_id, target)
    toast("Đã nhận yêu cầu chạy kế hoạch " + (row.order_name || row.name), open, "Mở")
  }
}
