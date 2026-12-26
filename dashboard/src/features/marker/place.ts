import { useSyncExternalStore } from "react"

/** Chỗ đang mở trong trang giác: `#giac`, `#giac/danh-sach`, `#giac/m1` hoặc `#giac/m1/ca-ma` khi mở cả mã hàng. */
export type Place = { list: boolean; id?: string; whole: boolean }

export const listHash = "#giac/danh-sach"
export const markerHash = (id: string, whole = false) => `#giac/${id}${whole ? "/ca-ma" : ""}`

export function readPlace(hash: string): Place {
  const [, id, rest] = hash.slice(1).split("/")
  return id === "danh-sach" ? { list: true, whole: false } : { list: false, id: id || undefined, whole: rest === "ca-ma" }
}

function subscribe(onChange: () => void) {
  addEventListener("hashchange", onChange)
  return () => removeEventListener("hashchange", onChange)
}
export const useHash = () => useSyncExternalStore(subscribe, () => location.hash)
