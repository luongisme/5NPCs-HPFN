import type { OptionDetail, PlanRow, ServerOrder } from "../../lib/api"
import { toDxf, toPlt } from "../../lib/exportFile"
import { save } from "../../lib/save"
import { changeRows } from "./changes"
import { choosePlan } from "./chosen"
import { ServerLinks } from "./Compare"
import { compactMoney, useCosts } from "./costInputs"
import { amountsText, cm, meters, num, percent, ratioText } from "./format"
import { insights } from "./insights"
import { NextStep } from "./NextStep"
import { markerHash, orderId, stepId } from "./place"
import { MarkerDrawing, PlanNotice } from "./PlanOptions"
import { directions } from "./presets"
import { orderName, useChangeOrders, useCostPlan, validOption } from "./savedPlans"
import { modes, useEditor } from "./store"
import { Button, primaryLink, Row } from "./ui"
import { cuttingTable } from "./usage"

function Changes({ code, row, rows, detail, order }: {
  code: string; row: PlanRow; rows: PlanRow[]; detail: OptionDetail; order: ServerOrder
}) {
  const { data, loading } = useChangeOrders(row, rows)
  const results = changeRows(row, order, detail.metrics, rows, data)
  const empty = loading ? "Đang tải các lần chạy…" : [...data.values()].includes(undefined)
    ? "Không tải được đơn để so sánh." : "Chưa thử thay đổi nào."
  const signed = (value: number, digits: number) => (value > 0 ? "+" : "") + num(value, digits)
  return <section className="page-card grid grid-cols-1 gap-3">
    <div>
      <h2 className="text-lg">3. Khi yêu cầu thay đổi</h2>
      <p className="mt-2">So sánh lượng vải cho mỗi sản phẩm giữa các lần chạy có cùng giới hạn thời gian.</p>
    </div>
    {results.length > 1 ? <div className="min-w-0 overflow-x-auto">
      <table className="data-table change-table">
        <thead><tr>
          <th scope="col">Thay đổi</th><th scope="col">Hiệu suất</th><th scope="col">Tổng vải</th>
          <th scope="col">Định mức (m/sp)</th><th scope="col">Chênh lệch (m/sp)</th><th scope="col">Chênh lệch (%)</th>
        </tr></thead>
        <tbody>{results.map((r, i) => <tr key={r.id} className={i === 0 ? "bg-panel" : ""}>
          <th scope="row">{r.label}</th><td>{percent(r.efficiency)}</td><td>{num(r.total, 3)} m</td>
          <td>{num(r.perUnit, 3)}</td>
          <td className={r.tone}>{i === 0 ? "Mốc" : signed(r.delta, 3)}</td>
          <td className={r.tone}>{i === 0 ? "Mốc" : signed(r.percent, 2) + " %"}</td>
        </tr>)}</tbody>
      </table>
    </div> : <p role="status" className="text-muted">{empty}</p>}
    <a className={primaryLink + " change-link"} href={markerHash(orderId(code), { step: "order" })}>
      Thử đổi khổ, số lượng hoặc chiều vải
    </a>
  </section>
}

function Cutting({ planId, order, detail }: { planId: string; order: ServerOrder; detail: OptionDetail }) {
  const table = cuttingTable(detail, order.order)
  return <>
    <div className="overflow-x-auto">
      <table className="data-table whitespace-nowrap">
        <thead><tr>
          <th>Bàn</th><th>Sơ đồ</th><th>Tỷ lệ</th><th>Số lớp</th><th>Dài mỗi lớp</th>
          {order.order.map(r => <th key={r.size}>Cắt {r.size}</th>)}<th>Cộng dồn</th>
        </tr></thead>
        <tbody>{table.rows.map(({ marker, ratio, plies, cut, total }, i) => <tr key={i}>
          <th scope="row">{num(i + 1)}</th><td>{marker.marker_id}</td><td>{ratioText(ratio)}</td>
          <td>{num(plies)}</td><td>{num(marker.length_m, 3)} m</td>
          {order.order.map(r => <td key={r.size}>{num(cut[r.size] ?? 0)}</td>)}<td>{num(total)}</td>
        </tr>)}</tbody>
        <tfoot><tr><th colSpan={5} scope="row">Tổng đã cắt theo kế hoạch</th>
          {order.order.map(r => <td key={r.size}>{num(table.totals[r.size])}</td>)}
          <td><strong>{num(table.total)}</strong></td></tr></tfoot>
      </table>
    </div>
    {!table.matches && <p role="alert" className="text-bad">Số lượng cắt theo cỡ chưa khớp đơn hàng.</p>}
    <div className="grid items-start gap-4 md:grid-cols-[1fr_2fr]">
      <ServerLinks plan={planId} option={detail.key} />
      <div className="grid gap-2 sm:grid-cols-2">
        {detail.markers.map(m => {
          const label = "Sơ đồ " + m.marker_id, file = planId + "-" + detail.key + "-" + m.marker_id
          return <div className="flex flex-wrap items-center gap-2" key={m.marker_id}>
            <span className="mr-auto">{label}</span>
            <Button aria-label={label + " DXF"} onClick={() => save(toDxf({ markers: [m], width: detail.width }, order.pieces),
              "application/dxf", file + ".dxf")}>DXF</Button>
            <Button aria-label={label + " PLT"} onClick={() => save(toPlt(m, order.pieces),
              "application/octet-stream", file + ".plt")}>PLT</Button>
          </div>
        })}
      </div>
    </div>
  </>
}

export default function Summary() {
  const code = useEditor(s => s.code), plan = useCostPlan(code)
  const { row, rows, detail, order, status, approved } = plan
  const { chosen, inputs, unitPrice, qty, threshold, fob } = useCosts(code, order, detail)
  if (!row || !order || !detail || !status) return <div className="wrap grid grid-cols-1 gap-4 py-6">
    <h1 className="text-[22px]">Bàn giao</h1>
    <PlanNotice code={code} plan={plan} />
  </div>
  const { metrics, proposed } = detail
  const ordered = Object.fromEntries(order.order.map(r => [r.size, r.quantity]))
  const manual = validOption(status, "C") && status.options.some(o => o.key === "C" && o.reference === true)
    ? plan.details?.C?.metrics.total_m : undefined
  const lines = insights({ row, rows, detail, threshold, price: unitPrice * inputs.rate, manual })
  const saved = manual != null && metrics.total_m != null ? manual - metrics.total_m : 0
  const name = orderName(row.order_name || code)
  const headline = metrics.total_m == null ? "Đơn " + name + " có " + num(qty) + " sản phẩm."
    : "Đơn " + name + " cần " + num(metrics.total_m, 3) + " m vải cho " + num(qty) + " sản phẩm"
      + (saved > 0 ? ", ít hơn ghép tay " + num(saved, 3) + " m" : "") + "."
  const largest = detail.markers.map(marker => ({
    marker, total: marker.length_m * marker.spreads.reduce((sum, n) => sum + n, 0),
  })).sort((a, b) => b.total - a.total)[0]
  const limit = (n: number | null, unit: string) => n == null ? "Tự động" : num(n) + " " + unit
  const compare = markerHash(stepId(code, row.plan_id), { step: "compare" })
  return <div className="wrap grid min-w-0 grid-cols-1 gap-4 py-6 [overflow-wrap:anywhere]">
    <PlanNotice code={code} plan={plan} />
    <header>
      <h1 className="text-[22px] leading-snug">{headline}</h1>
      <dl className="cost-kpis report-kpis">
        <div><dt>Hiệu suất</dt><dd><b>{metrics.efficiency == null ? "Thiếu" : percent(metrics.efficiency)}</b></dd></div>
        <div><dt>Tổng vải</dt><dd><b>{metrics.total_m == null ? "Thiếu" : num(metrics.total_m, 3) + " m"}</b></dd></div>
        <div><dt>Lãi dự kiến</dt><dd><b>{!fob ? "Không áp dụng" : chosen ? compactMoney(chosen.profit) : "Chưa tính"}</b></dd></div>
        <div><dt>{chosen && chosen.gain < 0 ? "Giảm" : "Tăng"} so với báo giá</dt>
          <dd>{chosen ? <b className={chosen.gain < 0 ? "text-bad" : "text-good"}>
            {chosen.gain > 0 ? "+" : ""}{compactMoney(chosen.gain)}
          </b> : <b>Chưa tính</b>}</dd></div>
      </dl>
      {!chosen && <p>Chưa tính được chi phí. Hãy kiểm tra giá vải và số lượng.</p>}
    </header>
    <div className="grid grid-cols-1 gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
      <section className="page-card">
        <h2 className="text-lg">1. Yêu cầu của đơn</h2>
        <p className="my-2">Cần cắt đủ từng cỡ theo đơn đặt hàng.</p>
        <p className="mb-3 font-semibold">{amountsText(ordered)}</p>
        <Row label="Khổ vải">{cm(order.width, order.width % 10 ? 1 : 0)} cm</Row>
        <Row label="Chiều vải">{directions[modes.indexOf(row.mode)].name}</Row>
        <Row label="Dài bàn tối đa">{proposed.table_len == null ? "Tự động" : meters(proposed.table_len) + " m"}</Row>
        <Row label="Lớp mỗi bàn">{limit(proposed.max_plies, "lớp")}</Row>
        <Row label="Bộ tối đa">{limit(proposed.max_sets, "bộ")}</Row>
        <Row label="Giới hạn thời gian">{num(row.max_minutes)} phút</Row>
      </section>
      <section className="page-card">
        <h2 className="text-lg">2. Cách cắt được chọn</h2>
        <p className="my-2">{approved ? "Đã duyệt" : "Đã chọn"} phương án {detail.key} ({detail.name}).</p>
        <div className="flex flex-wrap gap-x-5 gap-y-1 text-muted">
          <span>{num(metrics.markers)} sơ đồ</span><span>{num(metrics.spreads)} bàn trải</span>
          <span>Xử lý trong {num(metrics.minutes, 2)} phút</span>
        </div>
        {largest && <figure className="mt-4">
          <figcaption className="mb-2 font-semibold">Sơ đồ {largest.marker.marker_id} dùng nhiều vải nhất</figcaption>
          <MarkerDrawing detail={detail} order={order} fixed={largest.marker} />
        </figure>}
      </section>
    </div>
    <Changes code={code} row={row} rows={rows} detail={detail} order={order} />
    <section className="page-card">
      <h2 className="text-lg">4. Điều rút ra</h2>
      <p className="my-2 text-muted">Ước tính theo giả định ở bước <a className="font-semibold underline"
        href={markerHash(stepId(code, row.plan_id), { step: "cost" })}>Chi phí</a>.</p>
      <ul>{lines.map(line => <li key={line.kind}
        className="grid grid-cols-[minmax(0,1fr)_minmax(0,2fr)] items-center gap-x-4 gap-y-1 border-t border-line py-3 md:grid-cols-[minmax(0,1fr)_minmax(0,3fr)_minmax(0,2fr)]">
        <strong className={"row-span-2 text-xl md:row-span-1 md:text-2xl " +
          (line.tone === "good" ? "text-good" : line.tone === "bad" ? "text-bad" : "text-warn")}>{line.value}</strong>
        <p>{line.text}</p>
        <p className="font-semibold">{line.action}</p>
      </li>)}</ul>
    </section>
    <section className="page-card grid grid-cols-1 gap-4">
      <div><h2 className="text-lg">5. Đưa vào chuyền</h2>
        <p className="mt-2">Đối chiếu số lượng từng cỡ trước khi tải tệp và trải vải theo từng bàn.</p></div>
      {!approved && <p className="text-warn">Chưa duyệt · <a className="font-semibold underline" href={compare}>Mở bước So sánh</a></p>}
      {order.warnings.map(warning => <p className="text-warn" key={warning}>{warning}</p>)}
      <Cutting planId={row.plan_id} order={order} detail={detail} />
    </section>
    <div onClickCapture={event => {
      if (event.target instanceof Element && event.target.closest("a")) choosePlan(code, { planId: row.plan_id, option: detail.key })
    }}>
      <NextStep text={code + " · Phương án " + detail.key} href="#npc-bot" label="Hỏi NPC-Bot về đơn này" />
    </div>
  </div>
}
