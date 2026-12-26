import type { RefObject } from "react"
import type { Point } from "../../lib/plan"
import { drop, dropInTray, dragBy, type Drag } from "./store"

/** Theo con trỏ tới khi thả, kể cả khi ra ngoài phần tử ban đầu. */
export function track(move: (e: PointerEvent) => void, end?: (e: PointerEvent) => void) {
  const controller = new AbortController(), { signal } = controller
  const stop = (e: PointerEvent) => { controller.abort(); end?.(e) }
  addEventListener("pointermove", move, { signal })
  addEventListener("pointerup", stop, { signal })
  addEventListener("pointercancel", stop, { signal })
}

/** Vị trí con trỏ trên vải, mm. */
export function onFabric(svg: SVGSVGElement, e: { clientX: number; clientY: number }): Point {
  const { x, y } = new DOMPoint(e.clientX, e.clientY).matrixTransform(svg.getScreenCTM()!.inverse())
  return [x, Number(svg.dataset.width) - y]
}

export function over(element: Element | null, e: PointerEvent) {
  const box = element?.getBoundingClientRect()
  return !!box && e.clientY >= box.top && e.clientY <= box.bottom && e.clientX >= box.left && e.clientX <= box.right
}

export type Surfaces = { svg: RefObject<SVGSVGElement | null>; tray: RefObject<HTMLElement | null> }

/** Kéo chi tiết trên vải; thả vào khay thì trả về khay. `moved` đúng khi chi tiết vừa được kéo ra từ khay. */
export function dragPieces({ svg, tray }: Surfaces, drag: Drag, start: { clientX: number; clientY: number }, moved = false) {
  const from = onFabric(svg.current!, start)
  track(e => {
    if (!moved && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 4) return
    moved = true
    const [x, y] = onFabric(svg.current!, e)
    dragBy(drag, x - from[0], y - from[1])
    tray.current?.toggleAttribute("data-drop", over(tray.current, e))
  }, e => {
    tray.current?.removeAttribute("data-drop")
    if (!moved) return
    if (over(tray.current, e)) dropInTray(drag)
    else drop(drag)
  })
}
