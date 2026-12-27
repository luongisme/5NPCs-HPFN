import type { OptionDetail, ServerOrder } from "../../lib/api"
import { toDxf, toPlt } from "../../lib/exportFile"
import { save } from "../../lib/save"
import { choosePlan } from "./chosen"
import { ServerLinks } from "./Compare"
import { compactMoney, useCosts } from "./costInputs"
import { amountsText, cm, meters, num, percent, ratioText } from "./format"
import { insights } from "./insights"
import { NextStep } from "./NextStep"
import { markerHash, orderId } from "./place"
import { PlanNotice } from "./PlanOptions"
import { directions } from "./presets"
import { useCostPlan, validOption } from "./savedPlans"
import { modes, useEditor } from "./store"
import { Button, Row } from "./ui"
import { cuttingTable } from "./usage"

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
  const heading = <>
    <h1 className="text-[22px]">Bàn giao</h1>
    <PlanNotice code={code} plan={plan} />
  </>
  if (!row || !order || !detail || !status) return <div className="wrap grid grid-cols-1 gap-4 py-6">{heading}</div>
  const { metrics, proposed } = detail
  const ordered = Object.fromEntries(order.order.map(r => [r.size, r.quantity]))
  const lines = insights({ row, rows, detail, threshold, price: unitPrice * inputs.rate,
    manual: validOption(status, "C") ? plan.details?.C?.metrics.total_m : undefined })
  const limit = (n: number | null, unit: string) => n == null ? "Tự động" : num(n) + " " + unit
  const compare = markerHash(orderId(code), { step: "compare" })
  return <div className="wrap grid min-w-0 grid-cols-1 gap-4 py-6 [overflow-wrap:anywhere]">
    {heading}
    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
      <section className="page-card">
        <h2 className="mb-2 text-lg">Đơn hàng</h2>
        <strong className="text-xl">{row.order_name || code} · {num(qty)} sản phẩm</strong>
        <p className="my-2">{amountsText(ordered)}</p>
        <Row label="Khổ vải">{cm(order.width, order.width % 10 ? 1 : 0)} cm</Row>
        <Row label="Chiều vải">{directions[modes.indexOf(row.mode)].name}</Row>
        <Row label="Dài bàn tối đa">{proposed.table_len == null ? "Tự động" : meters(proposed.table_len) + " m"}</Row>
        <Row label="Lớp mỗi bàn">{limit(proposed.max_plies, "lớp")}</Row>
        <Row label="Bộ tối đa">{limit(proposed.max_sets, "bộ")}</Row>
        <Row label="Giới hạn thời gian">{num(row.max_minutes)} phút</Row>
      </section>
      <section className="page-card">
        <h2 className="mb-2 text-lg">Kết quả</h2>
        <strong className="text-xl">{approved ? "Đã duyệt" : "Đã chọn"} phương án {detail.key}</strong>
        <p className="my-2 text-muted">{detail.name}</p>
        <Row label="Hiệu suất">{percent(metrics.efficiency)}</Row>
        <Row label="Tổng vải">{num(metrics.total_m, 3)} m</Row>
        <Row label="Số sơ đồ">{num(metrics.markers)}</Row>
        <Row label="Số bàn trải">{num(metrics.spreads)}</Row>
        <Row label="Thời gian xử lý">{num(metrics.minutes, 2)} phút</Row>
      </section>
    </div>
    {lines.length > 0 && <section className="page-card">
      <h2 className="mb-2 text-lg">Insight</h2>
      <ul className="grid list-disc gap-2 pl-5">{lines.map(line => <li key={line}>{line}</li>)}</ul>
    </section>}
    <section className="page-card">
      <h2 className="mb-2 text-lg">Tiền</h2>
      {chosen ? <>
        {fob && <Row label={chosen.profit < 0 ? "Lỗ dự kiến" : "Lãi dự kiến"}>{compactMoney(chosen.profit)}</Row>}
        <Row label={(fob ? "Lãi" : "Thu nhập") + (chosen.gain < 0 ? " giảm" : " tăng") + " so với báo giá"}>
          <span className={chosen.gain < 0 ? "text-bad" : "text-good"}>{chosen.gain > 0 ? "+" : ""}{compactMoney(chosen.gain)}</span>
        </Row>
      </> : <p>Chưa tính được chi phí. Hãy kiểm tra giá vải và số lượng.</p>}
      <p className="mt-2 text-muted">Ước tính theo giả định ở bước Chi phí</p>
    </section>
    <section className="page-card grid grid-cols-1 gap-4">
      <h2 className="text-lg">Đưa vào chuyền</h2>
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
