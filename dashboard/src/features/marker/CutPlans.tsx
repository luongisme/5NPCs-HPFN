import { Button, Row } from "./ui"
import { Gain, useGain } from "./Gain"
import { num, percent, ratioText } from "./format"
import { activeMarker, activeWork, blockedReason, openMarker, updateWork, useEditor } from "./store"
import { bestEfficiency, choosePlan, dismissPlan, resumePlan, stopJob } from "./server"

const efficiency = (n?: number) => n == null ? "–" : percent(n)
const metres = (n?: number) => n == null ? "–" : num(n, 3) + " m"
const perProduct = (n?: number) => n == null ? "–" : num(n, 3) + " m/sp"

export function ConnectionError() {
  const { error, paused, busy, retry, loading } = useEditor(activeWork)
  const code = useEditor(s => s.code)
  const reason = useEditor(s => blockedReason("resume", s))
  if (!error && !paused) return null
  return <div className="flex flex-wrap items-center gap-2">
    <p role="alert" className="text-bad">{error ?? "Mất kết nối với máy tính toán"}</p>
    {!busy && !loading && !paused && <>
      {retry && <Button onClick={retry}>Thử lại</Button>}
      <Button onClick={() => updateWork(code, { error: undefined, retry: undefined })}>Bỏ qua</Button>
    </>}
    {paused && <>
      <Button disabled={!!reason} onClick={() => resumePlan()}>Thử lại</Button>
      <Button disabled={!!reason} onClick={dismissPlan}>Bỏ theo dõi</Button>
    </>}
  </div>
}

export function Progress() {
  const work = useEditor(activeWork), { busy, nesting, stopping, warnings, elapsed, error, saving } = work
  const status = work.submitting ? undefined : work.status
  const seconds = nesting ? elapsed : status?.elapsed_s
  const measuring = useEditor(s => s.tool === "ruler")
  const best = bestEfficiency(status)
  const id = useEditor(s => s.id)
  const gain = useGain(work.planId && `${work.planId}/${id}`, nesting || saving ? undefined : best)
  if (!busy && !gain && !work.paused && !error && !warnings?.length && !status?.warning) return null
  return <div inert={measuring} className="flex shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-line bg-surface px-4 py-2">
    {busy && <>
      <strong role="status">{saving ? "Đang lưu…" : nesting ? "Đang giác sơ đồ" : status?.step || "Đang gửi đơn…"}</strong>
      {!nesting && status?.state === "queued" && <span>Vị trí chờ {status.queue_place}</span>}
      <span>{nesting ? "Đã chạy" : "Từ lúc gửi"} {seconds == null ? "–" : num(seconds) + " giây"}</span>
    </>}
    {(busy && !nesting || gain) && <span>Tốt nhất {efficiency(best)}<Gain text={gain} /></span>}
    {busy && !saving && !nesting && status && <Button className="stop-job" disabled={stopping} onClick={() => stopJob()}>Dừng, giữ kết quả</Button>}
    <ConnectionError />
    {status?.warning && <p className="text-warn">{status.warning}</p>}
    {warnings?.map(line => <p key={line} className="text-warn">{line}</p>)}
  </div>
}

/** Thẻ theo tiến độ, số liệu chi tiết và từng bàn theo đúng phương án đang xem. */
export function CutPlans() {
  const { planId, status, detail, loading } = useEditor(activeWork)
  const reason = useEditor(s => blockedReason("option", s))
  const choice = useEditor(s => planId ? s.choices[planId] : undefined)
  const marker = useEditor(activeMarker)
  const standalone = marker && !marker.spreads.length
  const id = useEditor(s => s.id), table = useEditor(s => s.table)
  const metrics = detail?.metrics, limits = detail?.proposed
  if (!status && standalone) return <p className="text-muted">Sơ đồ giác riêng không có bàn trải.</p>
  if (!status) return <p className="text-muted">Chưa có phương án cắt.</p>
  return <>
    <div className="grid gap-2">
      {status.options.map(o => <button key={o.key} type="button" disabled={!!reason} title={reason}
        aria-pressed={o.key === (choice ?? status.best)} onClick={() => choosePlan(o.key)}
        className="grid gap-1 rounded border border-line bg-surface p-2 text-left hover:border-control aria-pressed:border-accent aria-pressed:bg-accent-soft">
        <strong className="text-sm">{o.key} · {o.name}{status.best === o.key && " · Tốt nhất"}</strong>
        <span>{efficiency(o.efficiency)} · {metres(o.total_m)}</span>
        <span>{o.markers ?? "–"} sơ đồ · {o.spreads ?? "–"} bàn{!o.valid && " · Chưa hợp lệ"}</span>
      </button>)}
      {loading && <p role="status">Đang tải phương án…</p>}
    </div>
    {standalone && <p className="text-muted">Sơ đồ giác riêng không có bàn trải. Chọn phương án để xem kế hoạch.</p>}
    {!standalone && metrics && <div>
      <strong>Chi tiết {detail.key} · {detail.name}</strong>
      <Row label="Hiệu suất">{efficiency(metrics.efficiency)}</Row>
      <Row label="Tổng vải">{metres(metrics.total_m)}</Row>
      <Row label="Sơ đồ">{metrics.markers ?? "–"}</Row>
      <Row label="Bàn trải">{metrics.spreads ?? "–"}</Row>
      {detail.markers.map(m => <Row key={m.marker_id} label={`Dài sơ đồ ${m.marker_id}`}>{metres(m.length_m)}</Row>)}
      <Row label="Vải thừa">{metres(metrics.waste_m)}</Row>
      <Row label="Trung bình">{perProduct(metrics.avg_m)}</Row>
      {metrics.per_size_m?.length ? metrics.per_size_m.map(r => <Row key={r.size} label={"Cỡ " + r.size}>{perProduct(r.m)}</Row>)
        : <Row label="Theo cỡ">–</Row>}
      <Row label="Thời gian">{metrics.minutes == null ? "–" : num(metrics.minutes, 2) + " phút"}</Row>
    </div>}
    {limits && <div>
      <strong>Máy đề xuất</strong>
      <Row label="Số lớp mỗi bàn">{limits.max_plies ?? "–"}</Row>
      <Row label="Dài bàn">{limits.table_len == null ? "–" : metres(limits.table_len / 1000)}</Row>
      <Row label="Bộ tối đa / sơ đồ">{limits.max_sets ?? "–"}</Row>
    </div>}
    {!standalone && detail?.markers.map(m => {
      const marker = planId + "-" + m.marker_id
      return <div key={marker} className="grid gap-1">
        <strong>Sơ đồ {m.marker_id} · {ratioText(Object.fromEntries(m.ratio.map(r => [r.size, r.sets])))}</strong>
        <div className="flex flex-wrap gap-1">
          {m.spreads.map((plies, index) => <Button key={index} kind="small" aria-pressed={id === marker && table === index}
            className="aria-pressed:border-accent aria-pressed:text-accent" onClick={() => openMarker(marker, index)}>
            Bàn {index + 1} · {plies} lớp
          </Button>)}
        </div>
      </div>
    })}
  </>
}
