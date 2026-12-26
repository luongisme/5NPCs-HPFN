import { afterEach, beforeEach, expect, test, vi } from "vitest"
import { orderOf, pieces } from "../../demo/orders"
import { forServer } from "./exportMarker"
import { shapeOf, turn } from "./layout"
import { activeMarker, firstState, getState, selectedRun, serverMarker, setState } from "./store"
import { gainText, glide, playLayers, targetAfterGlide } from "./motion"

const code = "228"
const piece = orderOf(code).pieceList.find(p => p.id === "BK" && p.size === "S")!
const placement = { size: piece.size, piece_id: piece.id, set_id: 1, copy: 0, tx: 100, ty: 50, locked: false, angle: 0 as const }
const data = { marker_id: 1, ratio: [{ size: "S", sets: 2 }], spreads: [80, 20], length_m: 2.7, efficiency: 83.44,
  placements: [placement, { ...placement, copy: 1, tx: 900 }, { ...placement, set_id: 2, tx: 1600 }] }
const media = Object.assign(new EventTarget(), { matches: false })
const sheet = () => serverMarker(code, data, "m")
const hit = vi.fn()
beforeEach(() => {
  setState(firstState())
  media.matches = false
  vi.stubGlobal("matchMedia", () => media)
  vi.stubGlobal("document", Object.assign(new EventTarget(), { hidden: false, elementFromPoint: hit }))
})
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks() })

function drawing(ids: number[]) {
  const animations: Animation[] = []
  const node = (item?: number) => ({
    dataset: { item },
    animate: vi.fn(() => {
      const animation = Object.assign(new EventTarget(), { cancel: vi.fn() }) as unknown as Animation
      animations.push(animation)
      return animation
    }),
  })
  const groups = ids.map(node), end = node()
  const svg = { querySelectorAll: () => groups, querySelector: () => end, getAnimations: () => animations } as unknown as SVGSVGElement
  return { svg, groups, end, animations }
}

test("trượt theo bộ và bản sao, xoay tại tâm, giữ nguyên kho và JSON xuất", () => {
  const before = sheet()
  const turned = turn(pieces, before.items[1])
  const placements = [data.placements[2], { ...placement, tx: 40 }, { ...data.placements[1], angle: turned.angle, tx: turned.tx, ty: turned.ty }]
  const after = serverMarker(code, { ...data, placements }, "m")
  setState({ markers: [after], id: after.id })
  const snapshot = () => {
    const m = activeMarker(getState())
    return structuredClone({ items: m.items, placements: forServer(selectedRun(m)!).marker.placements })
  }
  const expected = snapshot()
  expect(expected.placements).toEqual(placements)
  const { svg, groups, end, animations } = drawing(after.items.map(i => i.id))
  const stop = glide(svg, before, after, 60)!
  expect(groups[0].animate).not.toHaveBeenCalled()
  expect(groups[1].animate).toHaveBeenCalledWith([{ transform: "translate(60px, 0px)" }, { transform: "none" }], { duration: 450, easing: "ease-out" })
  const box = shapeOf(pieces, turned).box
  const x = (box.left + box.right) / 2, y = (box.top + box.bottom) / 2
  expect(groups[2].animate).toHaveBeenCalledWith([
    { transform: `translate(${x}px, ${y}px) rotate(180deg) translate(${-x}px, ${-y}px)` },
    { transform: `translate(${x}px, ${y}px) rotate(0deg) translate(${-x}px, ${-y}px)` },
  ], { duration: 450, easing: "ease-out" })
  expect(end.animate).toHaveBeenCalledWith(...groups[1].animate.mock.calls[0])
  expect(snapshot()).toEqual(expected)
  stop()
  expect(animations.every(a => vi.mocked(a.cancel).mock.calls.length === 1)).toBe(true)
  expect(snapshot()).toEqual(expected)
})

test.each(["id", "option", "set", "copy", "piece", "count", "hidden", "reduce"])("không trượt khi đổi %s", reason => {
  const before = sheet(), after = sheet()
  if (reason === "id") after.id = "khác"
  if (reason === "option") after.option = "B"
  if (reason === "count") after.items.pop()
  if (reason === "set" || reason === "copy") after.items[0][reason]++
  if (reason === "piece") after.items[0].piece = "khác"
  if (reason === "hidden") Object.assign(document, { hidden: true })
  media.matches = reason === "reduce"
  const { svg, animations } = drawing(after.items.map(i => i.id))
  expect(glide(svg, before, after, 60)).toBeUndefined()
  expect(animations).toHaveLength(0)
})

test.each(["pointerdown", "click", "hidden", "reduce", "finish"])("hủy trượt và gỡ sự kiện khi %s", reason => {
  const before = sheet(), after = sheet()
  const { svg, animations } = drawing(after.items.map(i => i.id))
  const removed = vi.spyOn(document, "removeEventListener"), unwatch = vi.spyOn(media, "removeEventListener")
  const ended = vi.fn()
  glide(svg, before, after, 60, ended)
  if (reason === "hidden") {
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event("visibilitychange"))
  } else if (reason === "reduce") {
    media.matches = true
    media.dispatchEvent(new Event("change"))
  } else if (reason === "finish") {
    vi.spyOn(svg, "getAnimations").mockReturnValue([])
    animations[0].onfinish!({} as AnimationPlaybackEvent)
  } else document.dispatchEvent(new Event(reason))
  expect(ended).toHaveBeenCalledOnce()
  expect(removed.mock.calls.map(([name]) => name)).toEqual(["visibilitychange", "pointerdown", "click"])
  expect(unwatch).toHaveBeenCalledOnce()
  expect(animations[0].cancel).toHaveBeenCalledOnce()
})

test.each([null, { dataset: { item: "2" } }])("bấm khi trượt tìm lại đích %j sau khi dừng", final => {
  const stop = vi.fn()
  hit.mockImplementation(() => { expect(stop).toHaveBeenCalledOnce(); return final })
  const event = { target: {} as Element, clientX: 20, clientY: 30 }
  expect(targetAfterGlide(event, stop)).toBe(final)
  expect(hit).toHaveBeenCalledWith(20, 30)
  expect(targetAfterGlide(event)).toBe(event.target)
})

test.each([
  [83.44, 83.86, "+0,42 điểm"], [83.86, 83.86, ""], [83.86, 83.44, ""],
  [83.01, 83.02, "+0,01 điểm"], [83.44, 83.4499, ""], [83.44, 83.45, "+0,01 điểm"], [undefined, 83, ""], [83, undefined, ""],
] as const)("mức tăng thật %s tới %s", (from, to, text) => {
  expect(gainText(from, to)).toBe(text)
})

function clock() {
  let frame: FrameRequestCallback | undefined
  vi.spyOn(performance, "now").mockReturnValue(100)
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => { frame = callback; return 1 })
  vi.stubGlobal("cancelAnimationFrame", () => { frame = undefined })
  return { advance(ms: number) { const next = frame; frame = undefined; next?.(100 + ms) }, pending: () => !!frame }
}

test.each([20, 80, 180])("trải %i lớp theo thời gian rồi trả về null", full => {
  const timer = clock(), draw = vi.fn()
  playLayers(full, draw)
  expect(draw).toHaveBeenLastCalledWith(1)
  timer.advance(1400)
  expect(draw.mock.lastCall![0]).toBeGreaterThanOrEqual(full / 2)
  expect(draw.mock.lastCall![0]).toBeLessThanOrEqual(full / 2 + 1)
  timer.advance(3000)
  expect(draw).toHaveBeenLastCalledWith(null)
  expect(timer.pending()).toBe(false)
})

test.each(["stop", "hidden", "reduce"])("dừng giữa chừng khi %s, hủy cả khung hình", reason => {
  const timer = clock(), draw = vi.fn()
  const stop = playLayers(80, draw)!
  timer.advance(1020)
  expect(draw.mock.lastCall![0]).toBe(30)
  if (reason === "stop") stop()
  if (reason === "hidden") {
    Object.assign(document, { hidden: true })
    document.dispatchEvent(new Event("visibilitychange"))
  }
  if (reason === "reduce") {
    media.matches = true
    media.dispatchEvent(new Event("change"))
  }
  expect(timer.pending()).toBe(false)
  timer.advance(3000)
  expect(draw.mock.lastCall![0]).toBe(reason === "stop" ? 30 : null)
})

test.each(["hidden", "reduce", "single"])("trải hết ngay khi %s", reason => {
  const timer = clock(), draw = vi.fn()
  if (reason === "hidden") Object.assign(document, { hidden: true })
  media.matches = reason === "reduce"
  playLayers(reason === "single" ? 1 : 80, draw)
  expect(draw.mock.calls).toEqual([[null]])
  expect(timer.pending()).toBe(false)
})
