import { useSyncExternalStore } from "react"

/** Các bước của một sơ đồ. `price` là bước đơn hàng với con trỏ đặt sẵn ở ô giá vải. */
const steps = { order: "/don", price: "/don/gia-vai", marker: "", compare: "/so-sanh", cost: "/chi-phi", report: "/ban-giao" }
export type Step = keyof typeof steps

/** Chỗ đang mở trong trang giác: `#giac`, `#giac/danh-sach`, `#giac/m1`; thêm `/ca-ma` khi mở cả mã hàng, rồi tới bước đang làm. */
export type Place = { list: boolean; id?: string; whole: boolean; step: Step }

export const listHash = "#giac/danh-sach"
export const orderId = (code: string) => "order-" + encodeURIComponent(code)
export const markerHash = (id: string, { whole = false, step = "marker" as Step } = {}) =>
  `#giac/${id}${whole ? "/ca-ma" : ""}${steps[step]}`

export function readPlace(hash: string): Place {
  const [, id, ...rest] = hash.slice(1).split("/")
  if (id === "danh-sach") return { list: true, whole: false, step: "marker" }
  const step = rest.includes("gia-vai") ? "price" : rest.includes("don") ? "order" : rest.includes("chi-phi") ? "cost" : rest.includes("ban-giao") ? "report" : rest.includes("so-sanh") ? "compare" : "marker"
  return { list: false, id: id || undefined, whole: rest.includes("ca-ma"), step }
}

function subscribe(onChange: () => void) {
  addEventListener("hashchange", onChange)
  return () => removeEventListener("hashchange", onChange)
}
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash)
