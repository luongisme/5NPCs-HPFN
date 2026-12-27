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

export const chosenPlan = (code: string) => chosen[code]
export const approvedPlan = (code: string) => approved[code]
export function choosePlan(code: string, plan: Chosen | undefined) {
  chosen = { ...chosen, [code]: plan }
  tell()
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
