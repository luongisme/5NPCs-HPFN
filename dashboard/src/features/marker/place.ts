import { useSyncExternalStore } from "react"
import { samples } from "../../demo/orders"
import type { Work } from "./store"

/** Các bước của một sơ đồ. `price` là bước đơn hàng với con trỏ đặt sẵn ở ô giá vải. */
const steps = { order: "/don", price: "/don/gia-vai", marker: "", compare: "/so-sanh", cost: "/chi-phi", report: "/ban-giao" }
export type Step = keyof typeof steps

/** Chỗ đang mở trong trang giác: `#giac`, `#giac/danh-sach`, `#giac/m1`; thêm `/ca-ma` khi mở cả mã hàng, rồi tới bước đang làm. */
export type Place = { list: boolean; id?: string; whole: boolean; step: Step }

export const listHash = "#giac/danh-sach"
export const orderId = (code: string) => "order-" + encodeURIComponent(code)
export const savedMarker = (id?: string) => /^([a-f0-9]{16})-(\d+)$/i.exec(id ?? "")
export const stepId = (code: string, planId?: string) =>
  planId && !samples.some(order => order.code === code) ? planId + "-1" : orderId(code)
export const progressId = (work: Work) =>
  work.busy && !work.submitting && !work.nesting && work.planId && !work.detail ? work.planId + "-1" : undefined
export const markerHash = (id: string, { whole = false, step = "marker" as Step } = {}) =>
  `#giac/${id}${whole ? "/ca-ma" : ""}${steps[step]}`

export function readPlace(hash: string): Place {
  const [, id, ...rest] = hash.slice(1).split("/")
  if (id === "danh-sach") return { list: true, whole: false, step: "marker" }
  const step = rest.includes("gia-vai") ? "price" : rest.includes("don") ? "order" : rest.includes("chi-phi") ? "cost" : rest.includes("ban-giao") ? "report" : rest.includes("so-sanh") ? "compare" : "marker"
  return { list: false, id: id || undefined, whole: rest.includes("ca-ma"), step }
}

export function replaceMarker(hash: string) {
  if (hash === location.hash || !globalThis.history) return
  history.replaceState(null, "", hash)
  dispatchEvent(new Event("hashchange"))
}

// Dùng địa chỉ lúc máy nhận, kể cả khi vừa đổi bước.
export function acceptedAddress(code: string, planId: string, previous?: string, marker?: string) {
  const hash = globalThis.location?.hash
  if (hash == null || !currentStep(hash)) return
  const place = readPlace(hash)
  if (place.id && place.id !== orderId(code) && place.id !== marker
    && (!previous || savedMarker(place.id)?.[1] !== previous)) return
  return markerHash(planId + "-1", { whole: place.whole, step: place.id ? place.step : "order" })
}

function subscribe(onChange: () => void) {
  addEventListener("hashchange", onChange)
  return () => removeEventListener("hashchange", onChange)
}
const currentHash = () => location.hash
export const useHash = () => useSyncExternalStore(subscribe, currentHash, currentHash)

/** Địa chỉ trống và #giac mở đơn hàng dù vẫn còn sơ đồ trong bộ nhớ. */
export function currentStep(hash: string): Step | undefined {
  if (!hash || hash === "#giac") return "order"
  const place = readPlace(hash)
  if (!hash.startsWith("#giac/") || place.list) return
  return !place.id || place.step === "price" ? "order" : place.step
}

export function pickerHash(code: string, hash: string) {
  const { id, whole, step } = readPlace(hash)
  return markerHash(orderId(code), { whole, step: id && currentStep(hash) ? step : "order" })
}
