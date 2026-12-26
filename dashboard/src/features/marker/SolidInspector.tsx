import { Row, Tabs } from "./ui"
import { cm, num } from "./format"
import { lengthOf, setsPerPly } from "./layout"
import { sizes } from "../../lib/plan"
import { pieces } from "../../demo/orders"
import { sizeColors } from "./colors"
import { CutPlans } from "./CutPlans"
import { activeMarker, orderedOf, setState, tablesOf, useEditor } from "./store"

/** Khung bên phải của chế độ 3D. */
export function SolidInspector() {
  const tab = useEditor(s => s.solidTab)
  return <>
    <Tabs value={tab} tabs={[["layers", "Thông số 3D"], ["plans", "Phương án cắt"]]} onChange={next => setState({ solidTab: next })} />
    <div className="flex animate-panel flex-col gap-3">{tab === "layers" ? <Layers /> : <CutPlans />}</div>
  </>
}

function Layers() {
  const marker = useEditor(activeMarker), table = useEditor(s => s.table), layers = useEditor(s => s.layers), highlight = useEditor(s => s.highlight)
  const colors = useEditor(s => s.colors[marker.code]), tables = tablesOf(marker), full = tables[table]
  if (!full) return <p className="mt-2 text-muted">Sơ đồ này chưa có lớp vải nào trong phương án đang chọn.</p>
  const { ratio, items, settings } = marker, ordered = orderedOf(colors), shown = Math.min(layers ?? full, full), length = lengthOf(pieces, items)
  const before = tables.slice(0, table).reduce((sum, n) => sum + n, 0)
  return <>
    <label className="flex flex-col gap-1 text-xs text-muted">Bàn cắt
      <select value={table} onChange={e => setState({ table: +e.target.value, layers: null })}
        className="min-h-8.5 rounded border border-control bg-surface px-2 text-[13px] font-semibold text-ink">
        {tables.map((n, i) => <option key={i} value={i}>Bàn {i + 1}, {n} lớp</option>)}
      </select>
    </label>
    <label className="flex flex-col gap-1 text-xs text-muted">
      <span>Trải tới lớp <strong className="text-ink">{shown}/{full}</strong></span>
      <input type="range" min={1} max={full} value={shown} onChange={e => setState({ layers: +e.target.value })} />
    </label>
    <div>
      <Row label="Sản phẩm trên bàn">{num(shown * setsPerPly(ratio))}</Row>
      <Row label="Vải đã trải">{length ? `${cm(shown * (length + settings.endLoss) / 100)} m` : "–"}</Row>
    </div>
    <div className="flex flex-col gap-1.5">
      <strong>Số lượng từng cỡ, cộng dồn</strong>
      {sizes.filter(size => ratio[size]).map(size => {
        const done = before * ratio[size], now = done + shown * ratio[size], share = (n: number) => `${n && Math.min(100, n / ordered[size] * 100)}%`
        return <button key={size} type="button" title={`Làm nổi cỡ ${size}`} aria-pressed={highlight === size}
          onClick={() => setState({ highlight: highlight === size ? null : size })}
          className="w-full rounded border border-line bg-surface px-2.25 py-1.75 text-left hover:border-control aria-pressed:border-accent aria-pressed:bg-accent-soft">
          <span className="flex justify-between"><span>Cỡ {size}</span><strong>{num(now)}/{num(ordered[size])}</strong></span>
          <span className="relative mt-1.25 block h-2 overflow-hidden rounded-xs bg-line *:absolute *:inset-y-0 *:left-0">
            <span className="opacity-50" style={{ width: share(now), background: sizeColors[size].line }} />
            <span style={{ width: share(done), background: sizeColors[size].line }} />
          </span>
        </button>
      })}
    </div>
  </>
}
