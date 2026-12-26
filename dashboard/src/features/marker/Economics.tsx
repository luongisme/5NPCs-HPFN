import { useMemo, useState, type ReactNode } from "react"
import { Info, SlidersHorizontal } from "lucide-react"
import { orderOf } from "../../demo/orders"
import { assumptions, calculate, scenarios, type Inputs } from "./costModel"
import { num, ratioText } from "./format"
import { setsPerPly } from "./layout"
import { markerHash, orderId } from "./place"
import { signature, useEditor } from "./store"
import { Button, Choices, Dialog, NumberField, primaryLink, Row } from "./ui"
import "./economics.css"

const widthText = (w: number) => num(w / 10, w % 10 ? 1 : 0) + " cm"
const duration = (v: number) => Math.floor(Math.round(v) / 60) + " giờ " + Math.round(v) % 60 + " phút"
const cssPercent = (v: number) => v * 100 + "%"
const pct = (v: number) => num(v * 100, 1) + "%"
const allocationNames = ["Trong sản phẩm", "Khoảng trống", "Dự phòng", "Đầu bàn"]

export default function Economics({ header }: { header: (actions: ReactNode) => ReactNode }) {
  const code = useEditor(s => s.code), settings = useEditor(s => s.settings[code]), order = orderOf(code)
  const ordered = useEditor(s => s.ordered[code]), qty = setsPerPly(ordered)
  const price = useEditor(s => s.prices[code])
  const [inputs, setInputs] = useState(() => assumptions(settings))
  const detail = useEditor(s => s.work[code].signature === signature(code, s) ? s.work[code].detail : undefined)
  const [trialPrice, setPrice] = useState<number>()
  const [fob, setFob] = useState(true), [usd, setUsd] = useState(false)
  const [modal, show] = useState("")
  const [actual, setActual] = useState<{ meters: number; price: number; good: number }>()
  const plan = useMemo(() => scenarios(order, detail), [order, detail])
  const unitPrice = trialPrice ?? (price ? price / inputs.rate : inputs.quotePrice)
  const chosen = calculate(plan, qty, inputs, unitPrice, fob)
  const money = (v: number) => usd ? num(v / inputs.rate, 2) + " USD" : num(v) + " đ"
  const compact = (v: number) => usd || Math.abs(v) < 1000 ? money(v) : Math.abs(v) < 1e6
    ? num(v / 1000, 1) + " nghìn đ" : num(v / 1e6, 1) + " triệu đ"
  const signed = (v: number) => Math.abs(v) < (usd ? inputs.rate / 200 : 0.5) ? money(0) : (v > 0 ? "+" : "") + compact(v)
  const close = () => show("")
  const controls = header(<>
    <div className="flex" role="group" aria-label="Đơn vị tiền">
      <Button aria-pressed={!usd} onClick={() => setUsd(false)}>VND</Button>
      <Button aria-pressed={usd} onClick={() => setUsd(true)}>USD</Button>
    </div>
    <Button onClick={() => show("Giả định")}><SlidersHorizontal size={16}/>Giả định</Button>
  </>)
  const field = (key: keyof Inputs, label: string, unit: string, min = 0, max = Infinity, step = 1) =>
    <NumberField label={label} unit={unit} value={inputs[key]} min={min} max={max} step={step}
      onChange={n => { setInputs(a => ({ ...a, [key]: step === 1 ? Math.round(n) : n })) }} />
  const config = modal === "Giả định" && <Dialog title={modal} wide onClose={close} actions={<>
    <Button onClick={() => { setInputs(assumptions(settings)); setPrice(undefined); setFob(true) }}>Đặt lại</Button>
    <Button kind="primary" onClick={close}>Xong</Button></>}>
    <Choices label="Hình thức đơn hàng" value={fob ? 1 : 0} options={[[1, "FOB"], [0, "Gia công"]]}
      onChange={v => { setFob(!!v) }} />
    <p className="text-muted">Ước tính theo giá của đơn. Khi chưa nhập giá, dùng giá báo giá. Các giả định chỉ giữ trong lần xem này.</p>
    <div className="grid gap-2 sm:grid-cols-3">
      <NumberField label="Giá vải ước tính" unit="USD/m" value={+unitPrice.toFixed(4)} step={0.01} onChange={setPrice} />
      {field("rate", "Tỷ giá", "đ/USD", 1)}
      {field("quoteMeters", "Định mức báo giá", "m/sp", 0.001, Infinity, 0.01)}
      {field("quotePrice", "Giá vải báo giá", "USD/m", 0, Infinity, 0.01)}
      {field("quoteLabor", "Công báo giá", "đ/sp")}
      {fob ? <>{field("sale", "Giá bán", "USD/sp", 0, Infinity, 0.01)}{field("other", "Chi phí khác", "USD/sp", 0, Infinity, 0.01)}</>
        : field("share", "Tỷ lệ hưởng vải dư", "%", 0, 100)}
      {field("wage", "Lương mỗi người", "đ/phút")}
      {field("crew", "Tổ cắt", "người", 1)}
      {field("setup", "Chuẩn bị", "phút/bàn")}
      {field("spreading", "Tốc độ trải", "m/phút", 0.1, Infinity, 0.1)}
      {field("cutting", "Tốc độ cắt", "m/phút", 0.1, Infinity, 0.1)}
      {field("endLoss", "Hao đầu bàn (Ước tính)", "mm/lớp")}
      {field("reserve", "Dự phòng (Ước tính)", "%", 0, 100, 0.1)}
    </div>
  </Dialog>
  const title = <h1 className="text-[22px]">Chi phí &amp; lợi nhuận</h1>
  if (!chosen) return <>{controls}{config}
    <div className="wrap cost-page py-6">
      {title}
      <section className="page-card max-w-[560px]" role="status">
        <h2>Chưa tính được chi phí</h2>
        <p className="my-3 text-muted">{!qty ? "Đơn chưa có số lượng."
          : !detail ? "Trang này tính từ phương án cắt đã lưu của đơn. Hãy lập kế hoạch cắt trước."
          : !plan ? "Phương án đã lưu thiếu số liệu để tính. Hãy lập lại kế hoạch cắt."
          : "Giá vải đang là 0. Hãy nhập giá vải trong mục Giả định."}</p>
        <a className={primaryLink} href={markerHash(orderId(code), { step: "order" })}>Mở đơn hàng</a>
      </section>
    </div>
  </>
  const c = chosen, reference = inputs.quoteMeters * qty, delta = c.quote - c.cost
  const share = fob ? 1 : inputs.share / 100
  const threshold = c.gain > 0 && share ? c.gain / (c.fabric * share) : null
  const sample = actual ?? { meters: c.buy, price: c.price, good: qty }
  const meters = (sample.meters - c.buy) * c.price * inputs.rate
  const rate = (sample.price - c.price) * sample.meters * inputs.rate
  const defects = (qty - sample.good) * c.cost / qty
  const over = meters + rate + defects
  const risk: [string, number][] = [
    ["Giá vải +10%", c.fabric * share * 0.1], ["Hiệu suất −1 điểm", c.fabric * share / Math.max(1, c.metrics.efficiency - 1)],
    ["Cắt bù 1%", (c.fabric * share + c.labor) * 0.01], ["Lương +10%", c.labor * 0.1],
  ]
  const changes: [string, number][] = [["Do số mét", meters], ["Do hàng hỏng", defects], ["Do giá", rate]]
  function bars(data: [string, number][]) {
    const max = Math.max(1, ...data.map(([, v]) => Math.abs(v)))
    return data.map(([label, v]) => <div className="cost-bar" key={label}><span>{label}</span>
      <div><i style={{ width: cssPercent(Math.abs(v) / max), background: v < 0 ? "var(--success)" : v >= c.gain ? "#dc873a" : "#859eb7" }} /></div>
      <strong>{compact(v)}</strong></div>)
  }
  function kpi(label: string, v: number, ref: number | undefined, fmt: (n: number) => string, better = false) {
    const diff = ref ? (v - ref) / Math.abs(ref) : 0
    return <div><span>{label}</span><div><b>{fmt(v)}</b> {diff !== 0 && <strong className={(diff > 0) === better ? "text-good" : "text-warn"}>
      {diff > 0 ? "+" : ""}{pct(diff)}</strong>}</div>
      <span>{ref === undefined ? "Chưa có mốc đối chiếu" : (fmt === duration ? "Đang làm " : "Báo giá ") + fmt(ref)}</span></div>
  }
  const open = (label: string) => <button type="button" className="cost-link" onClick={() => show(label)}>{label}</button>
  return <>{controls}{config}
    <div className="wrap cost-page py-6">
      {title}
      <section className="page-card cost-summary">
        <div className="cost-line">
          <strong>{code} / {num(qty)} sản phẩm / {fob ? "FOB" : "Gia công"}</strong>
          <span className="rounded bg-warn-soft px-2 py-1 text-xs font-semibold text-warn">Vải đã lưu {num(c.metrics.fabric, 3)} m</span>
          <b className="ml-auto text-accent">Đang chọn · Khổ {widthText(c.width)} · {c.name} · Ước tính</b>
        </div>
        <div className="cost-line my-3" aria-live="polite">
          <strong className={"cost-gain " + (c.gain >= 0 ? "text-good" : "text-bad")}>{signed(c.gain)}</strong>
          <div><h2>{fob ? "Lãi dự kiến" : "Thu nhập dự kiến"} {c.gain >= 0 ? "tăng" : "giảm"} so với báo giá</h2>
            <span className="text-muted">{money(Math.abs(c.gain) / qty)} mỗi sản phẩm · {num(qty)} sản phẩm</span></div>
          <div className="ml-auto text-right"><span className="text-muted">{fob ? "Lãi dự kiến cả đơn" : "Vải dư so với báo giá"}</span>
            <div className="text-xl font-semibold">{fob ? compact(c.profit) : num(reference - c.buy, 1) + " m"}</div></div>
        </div>
        <div className={"cost-track " + (delta < 0 ? "bg-bad-soft" : "bg-good-soft")}><i style={{ width: cssPercent(Math.min(c.quote, c.cost) / Math.max(c.quote, c.cost)) }}/></div>
        <div className="cost-line mt-1"><span>Vải và công trải, cắt <b>{compact(c.cost)}</b></span>
          <strong className={"ml-auto " + (delta < 0 ? "text-bad" : "text-good")}>{delta < 0 ? "Vượt " : "Giảm "}{compact(Math.abs(delta))} so với báo giá</strong></div>
        <div className="cost-kpis">
          {kpi("Chi phí vải và cắt / sp", c.cost / qty, c.quote / qty, money)}
          {fob ? kpi("Lãi dự kiến / sp", c.profit / qty, (c.profit - c.gain) / qty, money, true)
            : kpi("Công trải, cắt / sp", c.labor / qty, inputs.quoteLabor, money)}
          {kpi("Vải cần mua", c.buy, reference, m => num(m, 1) + " m")}
          {kpi("Thời gian chiếm bàn", c.minutes, undefined, duration)}
        </div>
        <div className="cost-info"><Info size={16}/>
          <span>{threshold ? "Giá tăng " + pct(threshold) + " thì hết phần lãi tăng thêm." : c.gain <= 0 ? "Phương án chưa vượt mức lãi báo giá." : "Không hưởng chênh lệch giá vải."}</span></div>
      </section>
      <div className="cost-line"><strong>Phương án {detail?.key} · {c.name}</strong>{open("Chi tiết")}</div>
      <div className="cost-trio">
        <section className="page-card">
          <div className="cost-line"><h2>Phân bổ tiền vải</h2>{open("Định mức")}</div>
          <div className="cost-breakdown">
            <div className="waffle" aria-hidden="true">{Array.from({ length: 100 }, (_, n) =>
              <i key={n} data-part={c.allocation.findIndex((_, j) => c.allocation.slice(0, j + 1).reduce((a, b) => a + b, 0) * 100 >= n + 0.5)}/>)}</div>
            <div>{allocationNames.map((label, i) => <div className="cost-part" key={label}><i data-part={i}/>
              <span>{label}</span><b>{pct(c.allocation[i])}</b><span>{compact(c.allocation[i] * c.fabric)}</span></div>)}</div>
          </div>
        </section>
        <section className="page-card">
          <div className="cost-line"><h2>Rủi ro mất lãi tăng thêm</h2>{open("Cách tính")}</div>
          <p className="my-2 text-muted">{threshold ? <>Giá vải tăng <b className="text-lg text-accent">{pct(threshold)}</b> là hết lãi tăng thêm</> : "Mức giảm thu nhập theo từng tình huống"}</p>
          {bars(risk)}
        </section>
        <section className="page-card">
          <div className="cost-line"><h2>Sau khi cắt</h2><span className="bg-warn-soft px-2 text-xs text-warn">{actual ? "Đã nhập" : "Chưa nhập"}</span>{open("Nhập thực tế")}</div>
          {actual ? <><p className="my-2"><b className={"text-lg " + (over > 0 ? "text-warn" : "text-good")}>{signed(over)}</b> so với kế hoạch</p>
          {bars(changes)}</> : <p className="my-2 text-muted">Nhập số mét và số sản phẩm đạt sau khi cắt để so với kế hoạch.</p>}
        </section>
      </div>
      <p className="text-xs text-muted">Ước tính chi phí và lãi từ lượng vải đã lưu, cộng hao đầu bàn và dự phòng.</p>
    </div>
    {modal === "Chi tiết" && <Dialog wide title={modal} onClose={close}>
      <h3>{code} · {c.name} · Khổ {widthText(c.width)} · {num(qty)} sản phẩm</h3>
      <p>{c.sheets.length} sơ đồ · {c.metrics.tables} bàn · {num(c.buy, 2)} m vải · {money(c.cost)} · Ước tính</p>
      <div className="overflow-x-auto"><table className="data-table w-full">
        <thead><tr><th>Ghép cỡ</th><th>Lớp</th><th>Dài / lớp</th><th>Bàn</th><th>Nguồn</th></tr></thead>
        <tbody>{c.sheets.map(s => <tr key={s.marker}><td>{ratioText(s.ratio)}</td><td>{s.plies}</td>
          <td>{num(s.length / 1000, 3)} m</td><td>{s.tables}</td><td>Phương án {detail?.key}</td></tr>)}</tbody>
      </table></div>
      <Row label="Vải">{money(c.fabric)}</Row><Row label="Công trải và cắt">{money(c.labor)}</Row>
      <Row label="Báo giá vải và công">{money(c.quote)}</Row>
    </Dialog>}
    {modal === "Định mức" && <Dialog title={modal} onClose={close}>
      <Row label="Hiệu suất trên khổ hữu ích">{pct(c.metrics.efficiency / 100)}</Row>
      <Row label="Vải trải gồm đầu bàn">{num(c.metrics.spread, 2)} m</Row>
      <Row label="Vải mua gồm dự phòng">{num(c.buy, 2)} m · {num(c.area, 2)} m²</Row>
      {allocationNames.map((label, i) => <Row key={label} label={label}>{num(c.buy * c.allocation[i], 2)} m quy đổi</Row>)}
    </Dialog>}
    {modal === "Cách tính" && <Dialog title={modal} onClose={close}>
      <p>Lãi tăng thêm là phần tiết kiệm vải so với báo giá {fob ? "" : "(nhân tỷ lệ được hưởng) "}cộng phần tiết kiệm công. Lãi FOB bằng doanh thu trừ chi phí khác, tiền vải và công trải cắt.</p>
      <p>Thời gian gồm chuẩn bị từng bàn, trải từng lớp và cắt theo tổng chu vi chi tiết mỗi bàn. Các rủi ro tính độc lập. Cắt bù tính theo chi phí bình quân.</p>
    </Dialog>}
    {modal === "Nhập thực tế" && <Dialog title={modal} onClose={close} actions={<>
      <Button onClick={() => setActual(undefined)}>Xóa số thực tế</Button><Button kind="primary" onClick={close}>Xong</Button></>}>
      <NumberField label="Vải tiêu thụ" unit="m" step={0.01} value={+sample.meters.toFixed(2)} onChange={meters => setActual({ ...sample, meters })}/>
      <NumberField label="Giá thực tế" unit="USD/m" step={0.01} value={+sample.price.toFixed(4)} onChange={price => setActual({ ...sample, price })}/>
      <NumberField label="Sản phẩm đạt" unit="sp" value={sample.good} max={qty} onChange={good => setActual({ ...sample, good: Math.round(good) })}/>
      <p>Chi phí bù hàng hỏng ước theo giá thành vải và cắt bình quân. Không tính số mét cắt bù vào vải tiêu thụ. Dữ liệu chỉ dùng trong lần xem này.</p>
      <Row label="Chênh lệch">{signed(over)}</Row>
    </Dialog>}
  </>
}
