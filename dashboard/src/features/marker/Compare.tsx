import { useState, type ReactNode } from "react"
import { Download } from "lucide-react"
import { money, parseBig } from "../../lib/format"
import { save } from "../../lib/save"
import { pieces } from "../../demo/orders"
import { Button, Dialog, NumberField, Row } from "./ui"
import { Cloth, EndLine } from "./Cloth"
import { normsCsv, savings, usage } from "./usage"
import { markerDxf, markerPlt, toSvg } from "./exportMarker"
import { FabricPiece } from "./FabricPiece"
import { meters, num, percent } from "./format"
import { setsPerPly } from "./layout"
import { markerHash } from "./place"
import { changeSettings, runName, setPrice, useEditor, type Marker, type Run } from "./store"

export type Pair = { chosen?: Run; other?: Run }
const lower = (run: Run) => runName(run).toLowerCase()
/** Chênh lệch có dấu; nhỏ tới mức làm tròn thành 0 thì chỉ ghi 0. */
const signed = (value: number, digits: number, unit: string) => {
  const text = num(Math.abs(value), digits)
  return text === num(0, digits) ? "0" : `${value > 0 ? "+" : "−"}${text}${unit}`
}

/** So hai bản đã đặt đủ chi tiết của một sơ đồ, rồi duyệt bản bên phải. */
export function Compare({ marker, runs, pair, approved, whole, onPick }: {
  marker: Marker
  runs: Run[]
  pair: Pair
  /** Bản bên phải đã được duyệt. */
  approved: boolean
  whole: boolean
  onPick: (pair: Pair) => void
}) {
  const { chosen, other } = pair, back = markerHash(marker.id, { whole })
  if (!chosen) return <div className="mx-auto flex w-full max-w-350 flex-col items-start gap-3 px-4 py-6">
    <h2 className="text-xl">Chưa có kết quả để so sánh</h2>
    <p>{marker.job ? "Sơ đồ đang chạy. Đợi chạy xong hoặc dừng để giữ kết quả tốt nhất."
      : marker.stale ? "Cài đặt vải đã đổi, các lần chạy cũ không còn đúng. Giác lại để so sánh."
        : "Cần ít nhất một lần chạy hợp lệ, đặt đủ chi tiết."}</p>
    <a href={back} className="font-semibold text-accent hover:underline">Đến màn giác</a>
  </div>

  const saved = other && usage(marker, other).total - usage(marker, chosen).total
  const visible = Math.max(chosen.length, other?.length ?? 0) + 160
  return <div className="mx-auto flex w-full max-w-350 flex-col gap-4 px-4 py-5">
    <h2 className="text-xl">{!other || saved === undefined ? `${runName(chosen)}: ${percent(chosen.efficiency)}`
      : Math.abs(saved) < 0.05 ? `${runName(chosen)} và ${lower(other)} dùng lượng vải như nhau`
        : `${runName(chosen)} ${saved > 0 ? "tiết kiệm" : "tốn thêm"} ${num(Math.abs(saved), 1)} m vải so với ${lower(other)}`}</h2>
    {marker.dirty && <p className="text-warn">Bản đang chỉnh tay chưa lưu nên chưa có trong danh sách. <a href={back} className="font-semibold underline">Lưu ở màn giác</a></p>}
    <div className="grid gap-4 md:grid-cols-2">
      {other ? <RunCard label="So với" run={other} runs={runs.filter(r => r !== chosen)} visible={visible} onPick={run => onPick({ chosen, other: run })} />
        : <div className="grid place-content-center justify-items-center gap-1 rounded border border-dashed border-control p-6 text-center text-muted">
          Sơ đồ này mới có một bản. Giác thêm một lần để so sánh.
          <a href={back} className="font-semibold text-accent hover:underline">Đến màn giác</a>
        </div>}
      <RunCard label="Chọn duyệt" run={chosen} runs={runs} visible={visible} main
        onPick={run => onPick({ chosen: run, other: run === other ? chosen : other })} />
    </div>
    <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-[2fr_1.1fr_1fr]">
      <Figures marker={marker} chosen={chosen} other={other} />
      <Norms marker={marker} run={chosen} />
      <Handover marker={marker} run={chosen} approved={approved} />
    </div>
  </div>
}

function RunCard({ label, run, runs, visible, main, onPick }: {
  label: string
  run: Run
  runs: Run[]
  visible: number
  main?: boolean
  onPick: (run: Run) => void
}) {
  const { width, length, items } = run
  return <section aria-label={`${label}: ${runName(run)}`} className={`rounded border bg-surface px-4 py-3.5 ${main ? "border-accent outline outline-accent" : "border-line"}`}>
    <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-1">
      <label className="flex items-center gap-3 text-muted">{label}
        <select value={run.id} onChange={e => onPick(runs.find(r => r.id === +e.target.value)!)}
          className="min-h-8.5 rounded border border-control bg-surface px-2 font-semibold text-ink">
          {runs.map(r => <option key={r.id} value={r.id}>{runName(r)}, {percent(r.efficiency)}</option>)}
        </select>
      </label>
      <strong className="ml-auto text-xl">{percent(run.efficiency)}</strong>
    </div>
    <svg role="img" aria-label={`${runName(run)}, dài ${meters(length)} m`} viewBox={`-30 -100 ${visible + 40} ${width + 150}`}
      className="block h-auto w-full [&_g]:cursor-default">
      <Cloth cloth={visible} width={width} end={length} step={500} />
      {items.filter(i => i.placed).map(item => <FabricPiece key={item.id} item={item} pieces={pieces} grain selected={false} bad={false} />)}
      <EndLine length={length} width={width} />
    </svg>
  </section>
}

function Card({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return <section className="rounded border border-line bg-surface px-4.5 py-4">
    <h2 className="text-base">{title}</h2>
    <p className="mt-0.5 mb-3 text-muted">{note}</p>
    {children}
  </section>
}

function Figures({ marker, chosen, other }: { marker: Marker; chosen: Run; other?: Run }) {
  const price = useEditor(s => s.prices[marker.code]), [asking, setAsking] = useState(false)
  const now = usage(marker, chosen), before = other && usage(marker, other)
  const shorter = other && signed((chosen.length - other.length) / 10, 1, " cm")
  const rows: [string, string | undefined, string, string | undefined][] = [
    ["Hiệu suất", other && percent(other.efficiency), percent(chosen.efficiency), other && signed(chosen.efficiency - other.efficiency, 2, " điểm")],
    ["Dài sơ đồ", other && `${meters(other.length)} m`, `${meters(chosen.length)} m`, shorter],
    ["Dài bàn, gồm đầu bàn", before && `${meters(before.spread)} m`, `${meters(now.spread)} m`, shorter],
    ["Tổng vải trải", before && `${num(before.total, 1)} m`, `${num(now.total, 1)} m`, before && signed(now.total - before.total, 1, " m")],
  ]
  const gain = before && price ? savings(before.total, now.total, price) : null
  return <Card title="So sánh" note={`Tính cho ${num(marker.plies)} lớp, ${num(marker.plies * setsPerPly(marker.ratio))} sản phẩm.`}>
    <div className="overflow-x-auto">
      <table className="data-table [&_td]:whitespace-nowrap">
        <thead><tr>
          <th scope="col">Chỉ số</th>{other && <th scope="col">{runName(other)}</th>}<th scope="col">{runName(chosen)}</th>{other && <th scope="col">Chênh lệch</th>}
        </tr></thead>
        <tbody>
          {rows.map(([label, theirs, ours, change]) => <tr key={label}>
            <th scope="row">{label}</th>{other && <td>{theirs}</td>}<td>{ours}</td>{other && <td><strong>{change}</strong></td>}
          </tr>)}
          {other && <tr>
            <th scope="row">Tiền tiết kiệm được</th>
            <td colSpan={2} className="text-muted">
              {gain ? <>{gain.metres < 0 && "−"}{num(Math.abs(gain.metres), 3)} m × {money(price)}/m </> : "Chưa có giá vải"}
              {gain && <button type="button" onClick={() => setAsking(true)} className="ml-1 font-semibold text-accent hover:underline">Sửa giá</button>}
            </td>
            <td>{gain ? <strong className="whitespace-nowrap">{gain.money < 0 && "−"}{money(Math.abs(gain.money))}</strong>
              : <Button onClick={() => setAsking(true)}>Nhập giá</Button>}</td>
          </tr>}
        </tbody>
      </table>
    </div>
    {asking && <PriceDialog code={marker.code} price={price} onClose={() => setAsking(false)} />}
  </Card>
}

/** Giá vải dùng chung cho mọi sơ đồ của mã hàng. */
function PriceDialog({ code, price, onClose }: { code: string; price?: number; onClose: () => void }) {
  const [text, setText] = useState(price ? num(price) : ""), value = parseBig(text), wrong = text.trim() !== "" && value === null
  const submit = () => { if (!wrong) { setPrice(code, value); onClose() } }
  return <Dialog title={`Giá vải của mã ${code}`} onClose={onClose} actions={<>
    <Button onClick={onClose}>Hủy</Button><Button kind="primary" disabled={wrong} onClick={submit}>Lưu</Button>
  </>}>
    <label className="flex flex-col gap-1 text-xs text-muted">Đơn giá (đ/m)
      <input inputMode="numeric" autoComplete="off" autoFocus placeholder="Ví dụ 95.000" value={text} aria-invalid={wrong}
        onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); submit() } }}
        className="min-h-9 rounded border border-control bg-surface px-2.5 text-[13px] font-semibold text-ink aria-[invalid=true]:border-bad" />
      {wrong && <span className="text-bad">Đơn giá phải là số lớn hơn 0.</span>}
    </label>
  </Dialog>
}

function Norms({ marker, run }: { marker: Marker; run: Run }) {
  const { perSet, reservedPerSet, needed } = usage(marker, run)
  return <Card title="Định mức" note={`Theo ${lower(run)}.`}>
    <Row label="Mỗi sản phẩm">{meters(perSet)} m</Row>
    <Row label="Quy đổi yard">{num(perSet / 914.4, 3)} yd</Row>
    <div className="border-b border-line py-1.75">
      <NumberField label="Dự phòng" unit="%" max={50} step={0.5} value={marker.settings.reserve} onChange={reserve => changeSettings({ reserve })} />
    </div>
    <Row label="Gồm dự phòng">{meters(reservedPerSet)} m</Row>
    <Row label="Vải cần cho sơ đồ này">{num(needed, 1)} m</Row>
  </Card>
}

const files: [label: string, ending: string, type: string, write: (marker: Marker, run: Run) => string][] = [
  ["Sơ đồ mini (SVG)", "-mini.svg", "image/svg+xml", toSvg],
  ["Bảng định mức (CSV)", "-dinh-muc.csv", "text/csv", normsCsv],
  ["Tệp in sơ đồ (PLT)", ".plt", "application/octet-stream", markerPlt],
  ["Tệp cho máy cắt (DXF)", ".dxf", "application/dxf", markerDxf],
]
function Handover({ marker, run, approved }: { marker: Marker; run: Run; approved: boolean }) {
  return <Card title="Xuất và bàn giao" note={approved ? "Đã duyệt, có thể xuất." : "Mở sau khi duyệt."}>
    <div className="flex flex-col gap-2">
      {files.map(([label, ending, type, write]) => <Button key={ending} disabled={!approved} className="justify-start!"
        onClick={() => save(write(marker, run), type, `${marker.code}-${marker.name}${ending}`)}>
        <Download className="size-4" aria-hidden="true" />{label}
      </Button>)}
    </div>
  </Card>
}
