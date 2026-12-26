import { pieces } from "../../demo/orders"
import { num } from "./format"
import { shapeOf, type Item } from "./layout"
import type { Marker } from "./store"

// Chỉ báo lúc áp dụng kết quả, trước khi thay sơ đồ. Hoàn tác dùng lại cùng mảng nhưng không phát lại.
// Không lưu hiệu ứng trong kho. Kiểm tra thêm thời gian khung hình trên máy thi.
type Layout = Pick<Marker, "id" | "option" | "items">
type Result = Layout & { server?: { efficiency: number } }
const viewers = new Set<(result: Result) => void>()
export function watchResults(viewer: (result: Result) => void) {
  viewers.add(viewer)
  return () => { viewers.delete(viewer) }
}

// Bản giác lại vẫn là bản chỉnh. Gắn số máy trả với chính mảng đã áp dụng, không giữ mảng sống.
// Hiệu suất chỉ đúng với khổ đã giác, nên giữ kèm khổ đó.
export const appliedEfficiency = new WeakMap<Item[], { value: number; width: number }>()
export function announceResult({ id, option, items }: Layout, server?: Result["server"]) {
  viewers.forEach(viewer => viewer({ id, option, items, server }))
}

const reduced = () => matchMedia("(prefers-reduced-motion: reduce)")
function watchMotion(media: MediaQueryList, stop: () => void) {
  const change = () => { if (media.matches || document.hidden) stop() }
  media.addEventListener("change", change)
  document.addEventListener("visibilitychange", change)
  return () => {
    media.removeEventListener("change", change)
    document.removeEventListener("visibilitychange", change)
  }
}

const key = ({ piece, set, copy }: Item) => JSON.stringify([piece, set, copy])
function centre(item: Item) {
  const { left, right, top, bottom } = shapeOf(pieces, item).box
  return [(left + right) / 2, (top + bottom) / 2]
}

const translate = (x: number, y: number) => `translate(${x}px, ${y}px)`
function transforms(before: Item, after: Item) {
  if (!before.placed || !after.placed) return
  const [x, y] = centre(after), [oldX, oldY] = centre(before)
  if (before.angle !== after.angle) {
    // Hai khung có cùng chuỗi phép biến đổi, nên tâm đi thẳng trong khi xoay.
    const back = translate(-x, -y)
    return [`${translate(oldX, oldY)} rotate(180deg) ${back}`, `${translate(x, y)} rotate(0deg) ${back}`]
  }
  if (x !== oldX || y !== oldY) return [translate(oldX - x, oldY - y), "none"]
}

export function glide(svg: SVGSVGElement, before: Marker, after: Marker, endDelta: number, ended?: () => void) {
  const media = reduced()
  if (document.hidden || media.matches || before.id !== after.id || before.option !== after.option
    || before.items.length !== after.items.length) return
  const old = new Map(before.items.map(item => [key(item), item]))
  const pairs = new Map<number, [Item, Item]>()
  for (const item of after.items) {
    const match = old.get(key(item))
    if (!match) return
    old.delete(key(item))
    pairs.set(item.id, [match, item])
  }

  const running = new Set<Animation>()
  function move(element: Element, [from, to]: string[]) {
    const animation = element.animate([{ transform: from }, { transform: to }], { duration: 450, easing: "ease-out" })
    running.add(animation)
  }
  for (const group of svg.querySelectorAll<SVGGElement>("[data-item]")) {
    const pair = pairs.get(Number(group.dataset.item))
    const frames = pair && transforms(...pair)
    if (frames) move(group, frames)
  }
  const end = svg.querySelector("[data-end]")
  if (end && endDelta) move(end, [translate(endDelta, 0), "none"])
  if (!running.size) return

  function stop() {
    if (!running.size) return
    unwatch()
    document.removeEventListener("pointerdown", stop)
    document.removeEventListener("click", stop, true)
    for (const animation of running) {
      animation.onfinish = animation.oncancel = null
      animation.cancel()
    }
    running.clear()
    ended?.()
  }
  const unwatch = watchMotion(media, stop)
  document.addEventListener("pointerdown", stop)
  // Bắt ở pha đi xuống để chính cú bấm Nén không hủy chuyển động vừa tạo.
  document.addEventListener("click", stop, true)
  function finish() {
    if (!svg.getAnimations({ subtree: true }).some(a => running.has(a))) stop()
  }
  for (const animation of running) animation.onfinish = animation.oncancel = finish
  return stop
}

export function targetAfterGlide(e: { target: EventTarget; clientX: number; clientY: number }, stop?: () => void) {
  if (!stop) return e.target as Element
  stop()
  return document.elementFromPoint(e.clientX, e.clientY)
}

// So với chính hình đang hiện lúc kết quả về. Hình đã sửa tay hoặc khác khổ thì không báo.
export function gainOf(before: Item[], after: Item[]) {
  const from = appliedEfficiency.get(before), to = appliedEfficiency.get(after)
  return from && to && from.width === to.width ? gainText(from.value, to.value) : ""
}
export function gainText(from?: number, to?: number) {
  if (from == null || to == null) return ""
  const difference = to - from
  // Bù sai số nhị phân của phép trừ (83,02 - 83,01), không làm tròn trước khi so.
  if (!Number.isFinite(difference) || difference + Number.EPSILON * Math.abs(to) < 0.01) return ""
  return `+${num(difference, 2)} điểm`
}

export function playLayers(full: number, draw: (layers: number | null) => void) {
  const media = reduced()
  if (full <= 1 || document.hidden || media.matches) {
    draw(null)
    return
  }
  let frame: number, shown = 1
  const started = performance.now()
  const unwatch = watchMotion(media, finish)
  function stop() {
    cancelAnimationFrame(frame)
    unwatch()
  }
  function finish() {
    stop()
    draw(null)
  }
  function tick(time: number) {
    // Chừa 200 ms cho khung cuối khi máy bận vẽ 3D.
    const layer = 1 + Math.floor(Math.max(0, time - started) * full / 2800)
    if (layer >= full) return finish()
    if (layer !== shown) {
      shown = layer
      draw(shown)
    }
    frame = requestAnimationFrame(tick)
  }
  draw(shown)
  frame = requestAnimationFrame(tick)
  return stop
}
