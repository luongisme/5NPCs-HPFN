import { sortedSizes } from "../../lib/plan"
import { useLayoutEffect, useRef, useState } from "react"
import { Button, Row, Tabs } from "./ui"
import { playLayers } from "./motion"
import { cm, num } from "./format"
import { setsPerPly } from "./layout"
import { sizeColors } from "./colors"
import { CutPlans } from "./CutPlans"
import { PreviousSettings } from "./Inspector"
import { activeMarker, markerLength, setState, tablesOf, useEditor } from "./store"

/** Khung bên phải của chế độ 3D. */
export function SolidInspector() {
  const tab = useEditor(s => s.solidTab)
  return <>
    <Tabs value={tab} tabs={[["layers", "Thông số 3D"], ["plans", "Phương án"]]} onChange={next => setState({ solidTab: next })} />
    <div className="flex animate-panel flex-col gap-3">{tab === "layers" ? <Layers /> : <CutPlans />}</div>
    <PreviousSettings />
  </>
}

function Layers() {
  const marker = useEditor(activeMarker), table = useEditor(s => s.table), layers = useEditor(s => s.layers), highlight = useEditor(s => s.highlight)
  const ordered = useEditor(s => s.ordered[marker.code]), tables = tablesOf(marker), full = tables[table]
  const [playing, setPlaying] = useState(false)
  const cancel = useRef<(() => void) | undefined>(undefined)
  function stop() {
    cancel.current?.()
    cancel.current = undefined
    setPlaying(false)
  }
  useLayoutEffect(() => {
    setPlaying(false)
    return () => { cancel.current?.(); cancel.current = undefined }
  }, [marker.id, marker.layout, marker.items, tables, table, full])
  function play() {
    if (playing) return stop()
    cancel.current = playLayers(full, layers => {
      setState({ layers })
      if (layers == null) {
        cancel.current = undefined
        setPlaying(false)
      }
    })
    setPlaying(!!cancel.current)
  }
  const button = <Button kind="small" disabled={!full} onClick={play}>{playing ? "Dừng" : "Trải vải"}</Button>
  if (!full) return <>{button}<p className="mt-2 text-muted">Sơ đồ này chưa có lớp vải nào trong phương án đang chọn.</p></>
  const { ratio } = marker, shown = Math.min(layers ?? full, full), length = markerLength(marker)
  const before = tables.slice(0, table).reduce((sum, n) => sum + n, 0)
  return <>
    <label className="flex flex-col gap-1 text-xs text-muted">Bàn cắt
      <select value={table} onChange={e => setState({ table: +e.target.value, layers: null })}
        className="min-h-8.5 rounded border border-control bg-surface px-2 text-[13px] font-semibold text-ink">
        {tables.map((n, i) => <option key={i} value={i}>Bàn {i + 1}, {n} lớp</option>)}
      </select>
    </label>
    <div className="flex flex-col gap-1 text-xs text-muted">
      <div className="flex flex-wrap items-center justify-between gap-1">
        <label htmlFor="spread-layers">Trải tới lớp <strong className="text-ink">{shown}/{full}</strong></label>
        {button}
      </div>
      <input id="spread-layers" type="range" min={1} max={full} value={shown}
        onChange={e => { stop(); setState({ layers: +e.target.value }) }} />
    </div>
    <div>
      <Row label="Sản phẩm trên bàn">{num(shown * setsPerPly(ratio))}</Row>
      <Row label="Vải đã trải">{length ? `${cm(shown * length / 100)} m` : "–"}</Row>
    </div>
    <div className="flex flex-col gap-1.5">
      <strong>Số lượng từng cỡ, cộng dồn</strong>
      {sortedSizes(Object.keys(ratio)).filter(size => ratio[size]).map(size => {
        const done = before * ratio[size], now = done + shown * ratio[size], share = (n: number) => `${ordered[size] && n ? Math.min(100, n / ordered[size] * 100) : 0}%`
        return <button key={size} type="button" title={`Làm nổi cỡ ${size}`} aria-pressed={highlight === size}
          onClick={() => setState({ highlight: highlight === size ? null : size })}
          className="w-full rounded border border-line bg-surface px-2.25 py-1.75 text-left hover:border-control aria-pressed:border-accent aria-pressed:bg-accent-soft">
          <span className="flex justify-between"><span>Cỡ {size}</span><strong>{num(now)}/{ordered[size] == null ? "–" : num(ordered[size])}</strong></span>
          <span className="relative mt-1.25 block h-2 overflow-hidden rounded-xs bg-line *:absolute *:inset-y-0 *:left-0">
            <span className="opacity-50" style={{ width: share(now), background: sizeColors[size].line }} />
            <span style={{ width: share(done), background: sizeColors[size].line }} />
          </span>
        </button>
      })}
    </div>
  </>
}
