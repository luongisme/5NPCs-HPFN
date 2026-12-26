import { useEffect, useLayoutEffect, useRef, useState } from "react"
import { boxesNear, unite, type Box } from "./geometry"
import { cm } from "./format"
import { Cloth, EndLine } from "./Cloth"
import { shapeOf, usableWidth, type Problems } from "./layout"
import type { Point } from "../../lib/plan"
import { pieces } from "../../demo/orders"
import { FabricPiece } from "./FabricPiece"
import { dragPieces, onFabric, track, type Surfaces } from "./pointer"
import { activeMarker, getState, isBusy, markerLength, select, startDrag, toggle, useEditor, withGroup, type Marker } from "./store"
import { useSize } from "./useSize"
import { glide, targetAfterGlide, watchResults } from "./motion"

const pad = { left: 30, top: 124, right: 10, bottom: 50 }
const maxZoom = 8

type Props = {
  surfaces: Surfaces
  problems: Problems
  zoom: number
  onZoom: (zoom: number) => void
  onMeasure: (text: string | null) => void
}

/** Sơ đồ 2D. Hệ tọa độ của SVG là mm trên vải, gốc ở góc đầu bàn. */
export function Fabric({ surfaces, problems, zoom, onZoom, onMeasure }: Props) {
  const marker = useEditor(activeMarker), selection = useEditor(s => s.selection)
  const tool = useEditor(s => s.tool), grain = useEditor(s => s.grain)
  const view = useRef<HTMLDivElement>(null), size = useSize(view)
  const [frame, setFrame] = useState<Box | null>(null)
  const [ruler, setRuler] = useState<[Point, Point] | null>(null)
  /** Điểm trên vải phải đứng yên khi phóng to: tọa độ mm và vị trí trên màn hình. */
  const anchor = useRef<{ fabric: Point; x: number; y: number } | null>(null)

  const { items, settings } = marker, width = usableWidth(settings), length = markerLength(marker)
  const stop = useGlide(surfaces.svg, marker, length, zoom)
  const shown = Math.max(3300, length + 160)
  const w = shown + pad.left + pad.right, h = width + pad.top + pad.bottom
  const scale = Math.max(0, Math.min((size.width - 2) / w, (size.height - 2) / h)) * zoom

  const zoomAt = (next: number, e?: { clientX: number; clientY: number }) => {
    const box = view.current!.getBoundingClientRect()
    const at = e ?? { clientX: box.left + box.width / 2, clientY: box.top + box.height / 2 }
    anchor.current = { fabric: onFabric(surfaces.svg.current!, at), x: at.clientX - box.left, y: at.clientY - box.top }
    onZoom(Math.max(1, Math.min(maxZoom, next)))
  }
  useLayoutEffect(() => {
    if (!anchor.current) return
    const { fabric: [fx, fy], x, y } = anchor.current
    view.current!.scrollTo((fx + pad.left) * scale - x, (width - fy + pad.top) * scale - y)
    anchor.current = null
  }, [scale])
  // React gắn sự kiện wheel ở chế độ passive nên phải tự gắn để chặn trình duyệt phóng to cả trang.
  const onWheel = useRef<(e: WheelEvent) => void>(() => {})
  onWheel.current = e => {
    if (!e.ctrlKey && !e.metaKey) return
    e.preventDefault()
    zoomAt(zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e)
  }
  useEffect(() => {
    const element = view.current!, listener = (e: WheelEvent) => onWheel.current(e)
    element.addEventListener("wheel", listener, { passive: false })
    return () => element.removeEventListener("wheel", listener)
  }, [])
  useEffect(() => { if (tool !== "ruler") { setRuler(null); onMeasure(null) } }, [tool, onMeasure])

  function measure(from: Point) {
    track(e => {
      if (getState().tool !== "ruler" || !surfaces.svg.current) return
      const to = onFabric(surfaces.svg.current!, e), dx = Math.abs(to[0] - from[0]), dy = Math.abs(to[1] - from[1])
      setRuler([from, to])
      onMeasure(`Khoảng cách ${cm(Math.hypot(dx, dy))} cm. Ngang ${cm(dx)}, dọc ${cm(dy)}`)
    })
  }
  function lasso(from: Point, base: ReadonlySet<number>) {
    const boxes = items.filter(i => i.placed).map(i => ({ id: i.id, box: shapeOf(pieces, i).box }))
    track(e => {
      const [x, y] = onFabric(surfaces.svg.current!, e)
      const area = { left: Math.min(from[0], x), top: Math.min(from[1], y), right: Math.max(from[0], x), bottom: Math.max(from[1], y) }
      const caught = boxes.filter(b => boxesNear(area, b.box, 0) && b.box.left >= area.left - 30 && b.box.right <= area.right + 30)
      setFrame(area)
      select([...base, ...caught.flatMap(b => withGroup(b.id))])
    }, () => setFrame(null))
  }
  function press(e: React.PointerEvent<SVGSVGElement>) {
    const target = targetAfterGlide(e, stop.current)
    if (e.button || tool !== "ruler" && isBusy(getState())) return
    e.preventDefault()
    view.current!.focus({ preventScroll: true })
    const from = onFabric(e.currentTarget, e)
    if (tool === "ruler") return measure(from)
    const id = Number(target?.closest<SVGGElement>("[data-item]")?.dataset.item)
    if (!id) {
      const base = e.shiftKey ? selection : new Set<number>()
      select(base)
      return lasso(from, base)
    }
    if (e.shiftKey) return toggle(id)
    if (!selection.has(id)) toggleOnly(id)
    const drag = startDrag()
    if (drag) dragPieces(surfaces, drag, e)
  }

  const cloth = Math.min(shown, settings.maxLength)
  const label = Math.min(104, Math.max(42, 10.5 / scale))
  const step = scale < 0.10 ? 1000 : 500
  const placed = items.filter(i => i.placed).sort((a, b) => Number(selection.has(a.id)) - Number(selection.has(b.id)))
  const chosen = placed.filter(i => selection.has(i.id))
  const around = chosen.length > 1 ? unite(chosen.map(i => shapeOf(pieces, i).box)) : null

  return <div ref={view} tabIndex={-1} className="relative min-h-0 flex-1 overflow-auto outline-none">
    <svg data-width={width} ref={surfaces.svg} role="img" aria-label={`Sơ đồ ${marker.name}, ${placed.length} chi tiết`}
      viewBox={`${-pad.left} ${-pad.top} ${w} ${h}`} width={w * scale} height={h * scale} onPointerDown={press}
      className={`editor-sheet block touch-none select-none ${tool === "ruler" ? "cursor-crosshair" : ""}`}>
      <Cloth cloth={cloth} width={width} end={length} step={step} label={label} />
      <g transform={`translate(0 ${width}) scale(1 -1)`}>
      {placed.map(item => <FabricPiece key={item.id} item={item} pieces={pieces} grain={grain} selected={selection.has(item.id)}
        bad={problems.overlapping.has(item.id) || problems.outside.has(item.id) || problems.wrongWay.has(item.id)} />)}
      <g pointerEvents="none">
        {around && <rect x={around.left - 10} y={around.top - 10} width={around.right - around.left + 20} height={around.bottom - around.top + 20}
          fill="none" stroke="var(--color-accent)" strokeWidth={6} strokeDasharray="25 18" />}
        {frame && <rect x={frame.left} y={frame.top} width={frame.right - frame.left} height={frame.bottom - frame.top}
          fill="var(--color-accent)" fillOpacity={0.08} stroke="var(--color-accent)" strokeWidth={5} />}
        {ruler && <g stroke="var(--measure)" fill="var(--measure)">
          <path d={`M${ruler[0]}L${ruler[1]}`} strokeWidth={9} />
          {ruler.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={12} />)}
        </g>}
      </g>
      </g>
      {length > 0 && <EndLine length={length} width={width} label={label} />}
    </svg>
  </div>
}

function useGlide(svg: Surfaces["svg"], marker: Marker, length: number, zoom: number) {
  const { id, option, items } = marker
  const stop = useRef<(() => void) | undefined>(undefined)
  const pending = useRef<Marker["items"] | undefined>(undefined)
  const previous = useRef({ marker, length })
  useLayoutEffect(() => watchResults(result => {
    if (result.id !== id || result.option !== option) return
    stop.current?.()
    pending.current = result.items
  }), [id, option])
  useLayoutEffect(() => {
    const before = previous.current
    previous.current = { marker, length }
    const target = pending.current
    pending.current = undefined
    if (svg.current && target === items && before.marker.items !== items) {
      stop.current = glide(svg.current, before.marker, marker, before.length - length, () => { stop.current = undefined })
      return () => stop.current?.()
    }
  }, [svg, id, option, items, length, zoom])
  return stop
}

function toggleOnly(id: number) {
  select([])
  toggle(id)
}
