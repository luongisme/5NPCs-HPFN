import { useMemo, useState, type ReactNode } from "react"
import { Info, RotateCcw, SlidersHorizontal } from "lucide-react"
import { orderOf } from "../../demo/orders"
import { assumptions, calculate, scenarios, type Inputs, type Scenario } from "./costModel"
import { num, ratioText } from "./format"
import { lengthLimit, pliesLimit, setsPerPly } from "./layout"
import { activeMarker, useEditor } from "./store"
import { Button, Choices, Dialog, NumberField, Row } from "./ui"
import "./economics.css"

const priorities = [["cost", "Rẻ nhất"], ["minutes", "Nhanh nhất"], ["area", "Ít m² vải nhất"]] as const
const widthText = (w: number) => num(w / 10, w % 10 ? 1 : 0) + " cm"
const duration = (v: number) => Math.floor(Math.round(v) / 60) + " giờ " + Math.round(v) % 60 + " phút"
const cssPercent = (v: number) => v * 100 + "%"
const pct = (v: number) => num(v * 100, 1) + "%"
const allocationNames = ["Trong sản phẩm", "Khoảng trống", "Dự phòng", "Biên, đầu bàn"]

export default function Economics({ header }: { header: (actions: ReactNode) => ReactNode }) {
  const { code, settings } = useEditor(activeMarker), order = orderOf(code)
  const ordered = useEditor(s => s.ordered[code]), qty = setsPerPly(ordered)
  const price = useEditor(s => s.prices[code]), currentPlan = useEditor(s => s.plan)
  const [inputs, setInputs] = useState(() => assumptions(settings))
  const [prices, setPrices] = useState<Record<number, number>>({})
  const [fob, setFob] = useState(true), [usd, setUsd] = useState(false)
  const [priority, setPriority] = useState<typeof priorities[number][0]>("cost")
  const [picked, pick] = useState(""), [modal, show] = useState("")
  const [actual, setActual] = useState<{ meters: number; price: number; good: number }>()
  const grid = useMemo(() => scenarios(order, ordered, settings), [order, ordered, settings])
  const base = (w: number) => w === settings.width && price ? price / inputs.rate : w === 1600 ? 2.72 : w === 1450 ? 2.55 : 2.6
  const unitPrice = (w: number) => prices[w] ?? base(w)
  function changePrice(w: number, v: number) {
    setPrices(p => ({ ...p, [w]: v }))
    pick("")
  }
  const cells = grid.cells.map(c => calculate(c, order, settings.margin, inputs, unitPrice(c.width), fob))
  const options = cells.filter((c): c is Scenario => !!c).sort((a, b) => a[priority] - b[priority] || a.cost - b.cost)
  const best = options[0], chosen = options.find(c => c.id === picked) ?? best
  const current = options.find(c => c.name === "Phương án " + currentPlan && c.width === settings.width && !c.estimated)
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
      onChange={n => { setInputs(a => ({ ...a, [key]: step === 1 ? Math.round(n) : n })); pick("") }} />
  const config = modal === "Giả định" && <Dialog title={modal} wide onClose={close} actions={<>
    <Button onClick={() => { setInputs(assumptions(settings)); setPrices({}); pick(""); setFob(true) }}>Đặt lại</Button>
    <Button kind="primary" onClick={close}>Xong</Button></>}>
    <Choices label="Hình thức đơn hàng" value={fob ? 1 : 0} options={[[1, "FOB"], [0, "Gia công"]]}
      onChange={v => { setFob(!!v); pick("") }} />
    <p className="text-muted">Giá 0 loại khổ khỏi so sánh. Giá từ đơn dùng VND, giá thử dùng USD. Các giá trị thử chỉ giữ khi đang mở trang này.</p>
    <div className="grid gap-2 sm:grid-cols-3">
      {grid.widths.map(w => <NumberField key={w} label={"Giá khổ " + widthText(w)} unit="USD/m" value={+unitPrice(w).toFixed(4)}
        step={0.01} onChange={v => changePrice(w, v)} />)}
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
      {field("tolerance", "Coi như ngang giá", "%", 0, 100, 0.1)}
      {field("maxLength", "Chiều dài bàn", "mm", 1, lengthLimit)}
      {field("maxPlies", "Lớp tối đa", "lớp/bàn", 1, pliesLimit)}
      {field("endLoss", "Hao đầu bàn", "mm/lớp")}
      {field("reserve", "Dự phòng", "%", 0, 100, 0.1)}
    </div>
  </Dialog>
  if (!chosen) return <>{controls}{config}<div className="p-6" role="status">
    {!qty ? "Nhập số lượng trong Đơn, rập, vải." : "Không có phương án phù hợp. Kiểm tra bộ rập, giới hạn bàn, khổ và giá vải trong Giả định."}
  </div></>
  const c = chosen, reference = inputs.quoteMeters * qty, delta = c.quote - c.cost
  const share = fob ? 1 : inputs.share / 100
  const threshold = c.gain > 0 && share ? c.gain / (c.fabric * share) : null
  function switchAt(width: number) {
    const rivals = options.filter(p => p.width !== width)
    if (!rivals.length) return null
    const limit = Math.min(...rivals.map(p => p.cost))
    const same = options.filter(p => p.width === width)
    return same.length ? Math.max(...same.map(p => (limit - p.labor) / (p.buy * inputs.rate))) : null
  }
  const boundary = switchAt(c.width)
  const sample = actual ?? { meters: +(c.buy * 1.02).toFixed(2), price: +(c.price * 1.01).toFixed(4), good: Math.round(qty * 0.99) }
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
    <div className="cost-page">
      <section className="cost-summary">
        <div className="cost-line">
          <strong>{code} / {num(qty)} sản phẩm / {fob ? "FOB" : "Gia công"}</strong>
          <span className="rounded bg-warn-soft px-2 py-1 text-xs font-semibold text-warn">Dữ liệu minh họa</span>
          <b className="ml-auto text-accent">{c === best ? "Đề xuất" : "Đang chọn"} · Khổ {widthText(c.width)} · {c.name} · {c.estimated ? "Ước tính" : "Giác sẵn"}</b>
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
          {kpi("Thời gian chiếm bàn", c.minutes, current?.minutes, duration)}
        </div>
        <div className="cost-info"><Info size={16}/><span>{boundary === null ? "Chưa có khổ khác để so giá." :
          boundary > c.price ? "Giá khổ " + widthText(c.width) + " tăng " + pct(boundary / c.price - 1) + " thì khổ khác bắt đầu rẻ hơn." : "Đã có khổ khác rẻ bằng hoặc hơn."}</span>
          <span>{threshold ? "Giá tăng " + pct(threshold) + " thì hết phần lãi tăng thêm." : c.gain <= 0 ? "Phương án chưa vượt mức lãi báo giá." : "Không hưởng chênh lệch giá vải."}</span></div>
      </section>
      <div className="cost-pair">
        <section>
          <div className="cost-line"><h2>Khổ vải và cách ghép cỡ</h2>
            <div className="cost-toggle">{priorities.map(([key, label]) => <button type="button" key={key}
              aria-pressed={priority === key} onClick={() => { setPriority(key); pick("") }}>{label}</button>)}</div>
            {open("Chi tiết")}
          </div>
          <div className="overflow-x-auto">
            <table className="cost-matrix">
              <thead><tr><th>Chênh lệch lãi</th>{grid.widths.map(w => <th key={w}>{widthText(w)}
                <small>{num(unitPrice(w), 2)} USD/m</small></th>)}</tr></thead>
              <tbody>{grid.rows.map(({ name }, i) => <tr key={name}><th scope="row">{name}</th>
                {grid.widths.map((w, j) => {
                  const index = i * grid.widths.length + j, p = cells[index]
                  const near = p && Math.abs(p.cost - best.cost) <= best.cost * inputs.tolerance / 100
                  return <td key={w}><button type="button" disabled={!p} aria-pressed={!!p && p === c}
                    aria-label={name + " · " + widthText(w) + (p ? " · " + signed(p.gain) : "")}
                    className={!p ? "" : p === best ? "best" : p.gain < 0 ? "loss" : near ? "near" : "saving"}
                    onClick={() => pick(p!.id)}>
                    {p ? <>{signed(p.gain)}<small>{p === best ? "Đề xuất" : p === current ? "Đang làm" : near ? "Ngang giá" : p.estimated ? "Ước tính" : "Giác sẵn"}</small></>
                      : !unitPrice(w) ? "Đã loại" : grid.cells[index].fits ? "Quá dài" : "Quá khổ"}
                  </button></td>
                })}</tr>)}</tbody>
            </table>
          </div>
          <div className="cost-line text-xs text-muted">Xanh · lãi tăng &nbsp; Cam · lãi giảm &nbsp; Viền · đang chọn
            {c !== best && <button className="cost-link" onClick={() => pick("")}>Về đề xuất</button>}</div>
        </section>
        <section>
          <div className="cost-line"><h2>Thử giá vải theo khổ</h2>
            <button className="cost-link" onClick={() => { setPrices({}); pick("") }}><RotateCcw size={14}/>Đặt lại giá</button></div>
          <div className="my-3 text-muted">Rẻ nhất ở mức giá hiện tại
            <strong className="block text-xl text-accent">Khổ {widthText(options.reduce((a, b) => a.cost <= b.cost ? a : b).width)}</strong></div>
          {grid.widths.map(w => {
            const v = unitPrice(w), limit = switchAt(w), max = Math.max(base(w) * 1.5, v)
            const stop = cssPercent(Math.min(1, Math.max(0, (limit ?? 0) / max)))
            return <label key={w} className="cost-slider">
              <strong>{widthText(w)}</strong>
              <span className="relative">{limit !== null && limit > 0 && limit < max && <i className="price-tick" style={{ left: stop }}/>}
                <input type="range" min={0} max={max} step={0.01} value={v} aria-label={"Giá " + widthText(w)}
                style={{ background: "linear-gradient(to right,#83b6de " + stop + ",var(--border) " + stop + ")" }}
                onChange={e => changePrice(w, +e.target.value)}/>
                <small>{limit && limit > 0 ? "Ngưỡng " + num(limit, 3) + " USD/m" : v ? "Chưa có ngưỡng cạnh tranh" : "Đã loại khổ"}</small></span>
              <strong>{num(v, 2)}<small>USD/m</small></strong></label>
          })}
          <p className="text-xs text-muted">Vùng xanh là khoảng giá rẻ nhất. Kéo để cập nhật đề xuất.</p>
        </section>
      </div>
      <div className="cost-trio">
        <section>
          <div className="cost-line"><h2>Phân bổ tiền vải</h2>{open("Định mức")}</div>
          <div className="cost-breakdown">
            <div className="waffle" aria-hidden="true">{Array.from({ length: 100 }, (_, n) =>
              <i key={n} data-part={c.allocation.findIndex((_, j) => c.allocation.slice(0, j + 1).reduce((a, b) => a + b, 0) * 100 >= n + 0.5)}/>)}</div>
            <div>{allocationNames.map((label, i) => <div className="cost-part" key={label}><i data-part={i}/>
              <span>{label}</span><b>{pct(c.allocation[i])}</b><span>{compact(c.allocation[i] * c.fabric)}</span></div>)}</div>
          </div>
        </section>
        <section>
          <div className="cost-line"><h2>Rủi ro mất lãi tăng thêm</h2>{open("Cách tính")}</div>
          <p className="my-2 text-muted">{threshold ? <>Giá vải tăng <b className="text-lg text-accent">{pct(threshold)}</b> là hết lãi tăng thêm</> : "Mức giảm thu nhập theo từng tình huống"}</p>
          {bars(risk)}
        </section>
        <section>
          <div className="cost-line"><h2>Sau khi cắt</h2><span className="bg-warn-soft px-2 text-xs text-warn">{actual ? "Đã nhập" : "Số ví dụ"}</span>{open("Nhập thực tế")}</div>
          <p className="my-2"><b className={"text-lg " + (over > 0 ? "text-warn" : "text-good")}>{signed(over)}</b> so với kế hoạch</p>
          {bars(changes)}
        </section>
      </div>
      <p className="text-xs text-muted">Chi phí và lãi là dự tính. Phương án chưa có bản giác sẵn dùng khung bao rập để ước tính, cần kiểm tra lại trước khi cắt.</p>
    </div>
    {modal === "Chi tiết" && <Dialog wide title={modal} onClose={close}>
      <h3>{code} · {c.name} · Khổ {widthText(c.width)} · {num(qty)} sản phẩm</h3>
      <p>{c.sheets.length} sơ đồ · {c.metrics.tables} bàn · {num(c.buy, 2)} m vải · {money(c.cost)} · {c.estimated ? "Ước tính" : "Giác sẵn"}</p>
      <div className="overflow-x-auto"><table className="data-table w-full">
        <thead><tr><th>Ghép cỡ</th><th>Lớp</th><th>Dài / lớp</th><th>Bàn</th><th>Nguồn</th></tr></thead>
        <tbody>{c.sheets.map(s => <tr key={s.marker}><td>{ratioText(s.ratio)}</td><td>{s.plies}</td>
          <td>{num(s.length / 1000, 3)} m</td><td>{Math.ceil(s.plies / inputs.maxPlies)}</td><td>{s.estimated ? "Khung bao" : "Bản ghi"}</td></tr>)}</tbody>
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
      <p>Ngưỡng cạnh tranh so với khổ khác dựa trên tổng chi phí. Thay đổi giá không làm thay đổi hình học của sơ đồ.</p>
    </Dialog>}
    {modal === "Nhập thực tế" && <Dialog title={modal} onClose={close} actions={<>
      <Button onClick={() => setActual(undefined)}>Dùng số ví dụ</Button><Button kind="primary" onClick={close}>Xong</Button></>}>
      <NumberField label="Vải tiêu thụ" unit="m" step={0.01} value={+sample.meters.toFixed(2)} onChange={meters => setActual({ ...sample, meters })}/>
      <NumberField label="Giá thực tế" unit="USD/m" step={0.01} value={+sample.price.toFixed(4)} onChange={price => setActual({ ...sample, price })}/>
      <NumberField label="Sản phẩm đạt" unit="sp" value={sample.good} max={qty} onChange={good => setActual({ ...sample, good: Math.round(good) })}/>
      <p>Chi phí bù hàng hỏng ước theo giá thành vải và cắt bình quân. Không tính số mét cắt bù vào vải tiêu thụ. Dữ liệu chỉ dùng trong lần xem này.</p>
      <Row label="Chênh lệch">{signed(over)}</Row>
    </Dialog>}
  </>
}
