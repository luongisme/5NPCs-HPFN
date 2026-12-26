import { useEffect, useState } from "react"
import { request, type Waste } from "./api"

type Marker = {
  marker_id: number, length_m: number, efficiency: number, spreads: number[]
  ratio: { size: string, sets: number }[]
  placements: { size: string, piece_id: string, angle: 0 | 180, tx: number, ty: number }[]
}
type Piece = { size: string, id: string, vertices: [number, number][] }
type Drawing = { length: number, width: number, polygons: string[] }
const unavailable = "Không tải được hình sơ đồ."
const changed = "Sơ đồ đã đổi sau câu trả lời này."

// Kiểm tra số liệu gốc trước khi vẽ vì sơ đồ có thể đã được chỉnh hoặc chạy tiếp.
async function loadDrawing(waste: Waste, signal: AbortSignal): Promise<Drawing | string> {
  const url = "/api/final/plans/" + waste.plan_id
  const [option, order] = await Promise.all([
    request<{ width: number, markers: Marker[] }>(url + "/options/" + waste.option, { signal }),
    request<{ pieces: Piece[] }>(url + "/order", { signal }),
  ])
  const marker = option.markers.find(m => m.marker_id === waste.marker_id)
  const row = waste.rows.find(r => r.marker_id === waste.marker_id)
  if (!marker || !row) return unavailable
  const plies = marker.spreads.reduce((sum, n) => sum + n, 0)
  const sets = marker.ratio.map(r => r.sets + " " + r.size).join(" · ")
  if (marker.length_m !== row.length_m || marker.efficiency !== row.efficiency ||
      plies !== row.plies || sets !== row.sets) return changed

  const { width } = option
  if (!Number.isFinite(width) || width <= 0 || !marker.placements.length) return unavailable
  const polygons = marker.placements.map(({ size, piece_id, tx, ty, angle }) => {
    const piece = order.pieces.find(p => p.size === size && p.id === piece_id)
    if (!piece || piece.vertices.length < 3 || ![0, 180].includes(angle)) throw new Error(unavailable)
    const sign = angle === 0 ? 1 : -1
    return piece.vertices.map(([x, y]) => {
      if (![tx, ty, x, y].every(Number.isFinite)) throw new Error(unavailable)
      return (tx + sign * x) + "," + (width - (ty + sign * y))
    }).join(" ")
  })
  return { length: marker.length_m * 1000, width, polygons }
}

export function MarkerDrawing({ waste }: { waste: Waste }) {
  const [loaded, setLoaded] = useState<{ waste: Waste, result: Drawing | string }>()
  useEffect(() => {
    if (waste.marker_id === null) return
    const controller = new AbortController()
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(15000)])
    loadDrawing(waste, signal).catch(() => unavailable).then(result => {
      if (!controller.signal.aborted) setLoaded({ waste, result })
    })
    return () => controller.abort()
  }, [waste])

  if (waste.marker_id === null) return null
  if (loaded?.waste !== waste) return <p className="hint">Đang tải hình sơ đồ…</p>
  const { result } = loaded
  if (typeof result === "string") return <p className="hint" role="status">{result}</p>
  const caption = `Sơ đồ ${waste.marker_id}. Phần màu vàng là vải thừa.`
  return <figure className="mt-3 min-w-0">
    <svg role="img" aria-label={caption} viewBox={`0 0 ${result.length} ${result.width}`}
      className="block h-auto w-full max-w-full bg-amber-200">
      {result.polygons.map((points, i) => <polygon key={i} points={points} fill="var(--surface)"
        stroke="var(--fg-muted)" strokeWidth="1" vectorEffect="non-scaling-stroke" />)}
    </svg>
    <figcaption className="mt-1.5 text-sm">{caption}</figcaption>
  </figure>
}
