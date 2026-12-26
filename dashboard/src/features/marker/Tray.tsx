import { sortedSizes } from "../../lib/plan"
import { useMemo, type RefObject } from "react"
import { Button } from "./ui"
import { bounds, outline } from "./geometry"
import { type Size } from "../../lib/plan"
import { orderOf, pieces } from "../../demo/orders"
import { sizeColors } from "./colors"
import { dragPieces, onFabric, over, track, type Surfaces } from "./pointer"
import { activeMarker, fillTray, getState, isBusy, placeOne, pullFromTray, useEditor } from "./store"

/** Hình của từng loại chi tiết, ưu tiên cỡ M, thu vừa ô 96×32. */
function samplesOf(code: string) {
  const { pieceNames, pieceList } = orderOf(code)
  return pieceNames.map(name => {
    const same = pieceList.filter(p => p.name === name), { points } = same.find(p => p.size === "M") ?? same[0], box = bounds(points)
    const w = box.right - box.left, h = box.bottom - box.top, scale = Math.max(w / 92, h / 30)
    return { name, scale, path: outline(points.map(([x, y]) => [x, box.top + box.bottom - y])), viewBox: `${box.left - (96 * scale - w) / 2} ${box.top - (32 * scale - h) / 2} ${96 * scale} ${32 * scale}` }
  })
}

/** Khay chi tiết: mỗi ô cỡ ghi đã đặt / cần đặt. Bấm để đặt vào chỗ trống, hoặc kéo xuống vải. */
export function Tray({ surfaces }: { surfaces: Surfaces }) {
  const { code, items, ratio } = useEditor(activeMarker), selection = useEditor(s => s.selection), busy = useEditor(isBusy)
  const measuring = useEditor(s => s.tool === "ruler")
  const count = new Map<string, { placed: number; total: number; selected: boolean }>()
  for (const item of items) {
    const { name, size } = pieces.get(item.piece)!, key = `${name}|${size}`
    const c = count.get(key) ?? { placed: 0, total: 0, selected: false }
    count.set(key, { placed: c.placed + Number(item.placed), total: c.total + 1, selected: c.selected || selection.has(item.id) })
  }
  const left = items.filter(i => !i.placed).length, samples = useMemo(() => samplesOf(code), [code])

  function press(e: React.PointerEvent, name: string, size: Size) {
    if (e.button || isBusy(getState())) return
    const start = { clientX: e.clientX, clientY: e.clientY }, stop = new AbortController()
    let pulled = false
    addEventListener("pointermove", move => {
      if (pulled || !surfaces.svg.current || over(surfaces.tray.current, move)
        || Math.hypot(move.clientX - start.clientX, move.clientY - start.clientY) < 8) return
      const drag = pullFromTray(name, size, onFabric(surfaces.svg.current, move))
      if (!drag) return
      pulled = true
      dragPieces(surfaces, drag, move, true)
    }, { signal: stop.signal })
    track(() => {}, up => {
      stop.abort()
      if (!pulled && up.type === "pointerup" && over(surfaces.tray.current, up)) placeOne(name, size)
    })
  }

  return <section inert={measuring} ref={surfaces.tray as RefObject<HTMLElement>} aria-label="Khay chi tiết"
    className="flex shrink-0 gap-3 border-b border-line bg-panel px-4 py-1 data-drop:bg-accent-soft">
    <div className="flex min-w-0 flex-1 gap-1.5 overflow-x-auto p-0.5">
      {samples.map(({ name, scale, path, viewBox }) => {
        const mine = sortedSizes(Object.keys(ratio)).flatMap(size => count.has(`${name}|${size}`) ? [{ size, ...count.get(`${name}|${size}`)! }] : [])
        return <div key={name} className={`flex max-w-57.5 flex-col items-center gap-1 rounded border py-1.5 ${mine.length === 4 ? "flex-[1_0_98px] px-0.5" : "flex-[1_0_90px] px-1"} ${mine.some(m => m.selected) ? "border-accent bg-accent-soft" : "border-line bg-surface"}`}>
          <strong className="text-xs">{name}</strong>
          <svg aria-hidden="true" viewBox={viewBox} className="h-6.5 w-24 max-w-full"><path d={path} fill="var(--color-line)" stroke="var(--color-ink)" strokeWidth={scale} /></svg>
          <span className="flex w-full flex-wrap gap-0.5">
            {mine.map(({ size, placed, total }) => <button key={size} disabled={busy} type="button" style={{ background: sizeColors[size].fill }}
              aria-label={`${name}, cỡ ${size}, đã đặt ${placed} trên ${total}`}
              title={placed < total ? "Đặt một chi tiết vào chỗ trống" : "Chọn các chi tiết này trên sơ đồ"}
              onPointerDown={e => press(e, name, size)} onClick={e => { if (!e.detail) placeOne(name, size) }}
              className={`flex-1 touch-none rounded-[3px] py-px text-xs leading-[1.35] hover:ring-1 hover:ring-ink ${placed < total ? "outline-2 -outline-offset-1 outline-warn" : "opacity-85 hover:opacity-100"}`}>
              {size}<br /><strong>{placed}/{total}</strong>
            </button>)}
          </span>
        </div>
      })}
    </div>
    {left > 0 && !busy && <Button className="self-center" disabled={busy} onClick={fillTray} title="Tìm chỗ trống cho các chi tiết còn trong khay">Đặt nốt {left}</Button>}
  </section>
}
