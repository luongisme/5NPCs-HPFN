import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { lengthOf, usableWidth } from "./layout"
import { pieces } from "../../demo/order228"
import { track } from "./pointer"
import { createScene, type Scene } from "./scene"
import { activeMarker, tablesOf, useEditor } from "./store"
import { useSize } from "./useSize"

type Props = { zoom: number; onZoom: (zoom: number) => void }

const readTheme = () => document.documentElement.dataset.theme ?? ""
function watchTheme(onChange: () => void) {
  const observer = new MutationObserver(onChange)
  observer.observe(document.documentElement, { attributeFilter: ["data-theme"] })
  return () => observer.disconnect()
}

/** Chồng vải 3D trên bàn cắt: kéo để xoay, lăn chuột để phóng to. */
export function Solid({ zoom, onZoom }: Props) {
  const marker = useEditor(activeMarker), highlight = useEditor(s => s.highlight)
  const table = useEditor(s => s.table), layers = useEditor(s => s.layers), theme = useSyncExternalStore(watchTheme, readTheme)
  const canvas = useRef<HTMLCanvasElement>(null), scene = useRef<Scene | null>(null)
  const view = useRef<HTMLDivElement>(null), size = useSize(view)
  const [angle, setAngle] = useState({ yaw: -0.42, pitch: 0.75 })
  const [supported, setSupported] = useState(true)

  useEffect(() => {
    scene.current = createScene(canvas.current!)
    setSupported(!!scene.current)
    return () => scene.current?.dispose()
  }, [])
  useEffect(() => {
    if (!scene.current || !size.width || !size.height) return
    const element = canvas.current!, density = Math.min(2, devicePixelRatio || 1)
    const w = Math.round(size.width * density), h = Math.round(size.height * density)
    if (element.width !== w || element.height !== h) Object.assign(element, { width: w, height: h })
    const tableLayers = Math.max(1, tablesOf(marker)[table] ?? 1)
    scene.current.draw({
      pieces, items: marker.items, length: lengthOf(pieces, marker.items), width: usableWidth(marker.settings),
      layers: Math.min(layers ?? tableLayers, tableLayers), tableLayers, highlight, theme,
    }, { ...angle, zoom })
  })

  const onWheel = useRef<(e: WheelEvent) => void>(() => {})
  onWheel.current = e => {
    e.preventDefault()
    onZoom(Math.max(1, Math.min(8, zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15))))
  }
  useEffect(() => {
    const element = view.current!, listener = (e: WheelEvent) => onWheel.current(e)
    element.addEventListener("wheel", listener, { passive: false })
    return () => element.removeEventListener("wheel", listener)
  }, [])

  function rotate(e: React.PointerEvent) {
    if (e.button) return
    e.preventDefault()
    const { clientX, clientY } = e
    track(({ clientX: x, clientY: y }) => setAngle({
      yaw: angle.yaw + (x - clientX) * 0.008,
      pitch: Math.max(0.15, Math.min(1.5, angle.pitch + (y - clientY) * 0.006)),
    }))
  }

  return <div ref={view} className="relative min-h-65 flex-1 overflow-hidden">
    {!supported && <p className="p-5 text-muted">Trình duyệt này không hiển thị được 3D (thiếu WebGL). Bạn vẫn dùng được chế độ 2D.</p>}
    <canvas ref={canvas} hidden={!supported} role="img" aria-label={`Chồng vải 3D của ${marker.name}`} onPointerDown={rotate}
      className="absolute inset-0 size-full cursor-grab touch-none active:cursor-grabbing" />
  </div>
}
