import { useLayoutEffect, useState, type RefObject } from "react"

/** Kích thước bên trong của phần tử, cập nhật khi khung đổi cỡ. */
export function useSize(ref: RefObject<HTMLElement | null>) {
  const [size, setSize] = useState({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current!
    const read = () => setSize(old => old.width === element.offsetWidth && old.height === element.offsetHeight
      ? old : { width: element.offsetWidth, height: element.offsetHeight })
    read()
    const observer = new ResizeObserver(read)
    observer.observe(element)
    return () => observer.disconnect()
  }, [ref])
  return size
}
