import { useSyncExternalStore } from "react"

/** Kế hoạch và phương án mà các bước So sánh, Chi phí, Bàn giao và NPC-Bot cùng nói tới. */
export type Chosen = { planId: string; option: "A" | "B" | "C" }
export type Approved = Chosen & { at: number }

const storageKey = "hpfn-approved"
const listeners = new Set<() => void>()
/** Bản người dùng vừa chọn, chỉ giữ trong lần mở trang này. */
let chosen: Record<string, Chosen | undefined> = {}
let approved: Record<string, Approved | undefined> = read()

function read(): Record<string, Approved | undefined> {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(storageKey) ?? "{}")
    if (!saved || typeof saved !== "object") return {}
    return Object.fromEntries(Object.entries(saved).filter(([, v]) =>
      /^[a-f0-9]{16}$/i.test(v?.planId) && ["A", "B", "C"].includes(v.option) && Number.isFinite(v.at)))
  } catch {
    return {}
  }
}
const tell = () => listeners.forEach(listener => listener())
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

// Lần chọn ở so sánh không nhất thiết là sơ đồ đang mở.
const picks = new Map<string, Map<string, Chosen>>()
export const chosenPlan = (code: string, id?: string) => id ? picks.get(code)?.get(id) : chosen[code]
export const approvedPlan = (code: string) => approved[code]
export function choosePlan(code: string, plan: Chosen | undefined) {
  if (plan) {
    const byPlan = picks.get(code) ?? new Map<string, Chosen>()
    byPlan.set(plan.planId, plan)
    picks.set(code, byPlan)
  } else picks.delete(code)
  chosen = { ...chosen, [code]: plan }
  tell()
}
// Ẩn lựa chọn khi gửi, chỉ bỏ hẳn sau khi máy nhận. Lựa chọn mới hơn vẫn thắng.
export function holdChoice(code: string) {
  const before = chosen[code]
  if (before) {
    chosen = { ...chosen, [code]: undefined }
    tell()
  }
  return (accepted: boolean) => {
    if (!before) return
    if (!accepted && !chosen[code] && chosenPlan(code, before.planId) === before) choosePlan(code, before)
    if (accepted && chosenPlan(code, before.planId) === before) picks.get(code)?.delete(before.planId)
  }
}

/** Trả về false khi trình duyệt không cho lưu. Bản duyệt khi đó chỉ còn đến lúc tải lại trang. */
export function approvePlan(code: string, plan: Chosen | undefined) {
  approved = { ...approved, [code]: plan && { ...plan, at: Date.now() } }
  tell()
  try {
    localStorage.setItem(storageKey, JSON.stringify(approved))
    return true
  } catch {
    return false
  }
}
export const useChosenPlan = (code: string) => useSyncExternalStore(subscribe, () => chosen[code], () => chosen[code])
export const useApprovedPlan = (code: string) => useSyncExternalStore(subscribe, () => approved[code], () => approved[code])

// Hàng thực sự hiển thị có thể là lựa chọn thay thế khi kế hoạch cũ không còn.
const shown = new Map<string, string>()
export function showPlan(code: string, planId?: string) {
  if (planId) {
    shown.set(code, planId)
    tell()
  }
  return () => {
    if (shown.get(code) === planId && shown.delete(code)) tell()
  }
}

export function useShownPlan(code: string) {
  const read = () => shown.get(code)
  return useSyncExternalStore(subscribe, read, read)
}
