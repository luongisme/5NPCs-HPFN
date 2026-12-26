import { useSyncExternalStore } from "react"

/** Chỗ đang mở trong trang giác: `#giac`, `#giac/danh-sach`, `#giac/m1`; thêm `/ca-ma` khi mở cả mã hàng, `/so-sanh` khi so sánh và duyệt. */
export type Place = { list: boolean; id?: string; whole: boolean; compare: boolean }

export const listHash = "#giac/danh-sach"
export const markerHash = (id: string, { whole = false, compare = false } = {}) =>
  `#giac/${id}${whole ? "/ca-ma" : ""}${compare ? "/so-sanh" : ""}`

export function readPlace(hash: string): Place {
  const [, id, ...rest] = hash.slice(1).split("/")
  return id === "danh-sach" ? { list: true, whole: false, compare: false }
    : { list: false, id: id || undefined, whole: rest.includes("ca-ma"), compare: rest.includes("so-sanh") }
}

function subscribe(onChange: () => void) {
  addEventListener("hashchange", onChange)
  return () => removeEventListener("hashchange", onChange)
}
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash)
