import { memo, useEffect, useMemo, useRef, useState } from "react"
import { MarkerThumb, MarkerView } from "../../components/MarkerView"
import { orderOf, type DemoOrder } from "../../demo/orders"
import type { OptionDetail } from "../../lib/api"
import { ConnectionError } from "./CutPlans"
import { CurveChart } from "./Runs"
import { bounds, outline } from "./geometry"
import { num, percent } from "./format"
import { kindsOf } from "./pattern"
import { stopJob } from "./server"
import { activeWork, useEditor } from "./store"
import { Button, Row } from "./ui"

export function RunView() {
  const code = useEditor(s => s.code), work = useEditor(activeWork)
  const seconds = useEditor(s => s.settings[code].maxSeconds)
  // Trong lúc gửi, kho vẫn giữ bản cũ để khôi phục nếu yêu cầu thất bại.
  const accepted = !work.nesting && !work.submitting && !!work.planId
  const status = accepted ? work.status : undefined
  const total = work.nesting ? seconds : accepted && work.requested ? work.requested.minutes * 60 : undefined
  const queued = status?.state === "queued"
  const elapsed = work.nesting ? work.elapsed ?? 0 : Math.max(0, (status?.elapsed_s ?? 0) - (work.waited ?? 0))
  // Mở lại giữa chừng thì không biết đã chờ bao lâu. Khi đó chỉ báo đang chạy, không báo phần trăm sai.
  const timed = work.nesting || status?.state === "running" && work.waited != null
  const progress = total && timed ? Math.min(100, Math.max(0, elapsed * 100 / total)) : undefined
  const best = status?.options.find(o => o.key === status.best)
  const detail = best && work.detail?.key === best.key ? work.detail : undefined
  const title = work.nesting ? "Đang giác sơ đồ" : !accepted ? "Đang gửi đơn…"
    : queued ? "Đang chờ tới lượt" : status?.step || "Đang lập kế hoạch cắt"
  const order = orderOf(code)
  return <main className="workbench wrap py-6">
    <h1 className="mb-4 text-[22px]">Mã hàng {code}</h1>
    <div className="grid items-start gap-5 min-[941px]:grid-cols-[minmax(0,1fr)_348px]">
      <div className="grid min-w-0 gap-4">
        <Preview order={order} detail={detail} title={queued ? "Các chi tiết đã sẵn sàng, đang chờ tới lượt" : "Đang tìm sơ đồ đầu tiên…"} />
      </div>
      <aside className="page-card grid gap-3 max-[940px]:-order-1">
        <div className="flex justify-between gap-2">
          <h2 className="text-base" role="status">{title}</h2>
          {progress != null && <strong>{num(progress)}%</strong>}
        </div>
        <div role="progressbar" aria-label="Tiến độ thời gian" aria-valuemin={0} aria-valuemax={100}
          aria-valuenow={progress == null ? undefined : Math.round(progress)} className="h-2 overflow-hidden rounded-full bg-panel">
          <div className={`h-full bg-accent transition-[width] ${progress == null ? "motion-safe:animate-pulse" : ""}`}
            style={{ width: progress == null ? "100%" : progress + "%" }} />
        </div>
        <div>
          {queued && <p className="py-2 font-semibold">Vị trí chờ {status.queue_place}</p>}
          {total != null && timed && <Row label="Còn lại">{num(Math.max(0, Math.ceil(total - elapsed)))} giây</Row>}
          {status?.state === "running" && progress == null && <Row label="Đã qua">{num(status.elapsed_s)} giây</Row>}
          {accepted && <>
            <Row label="Tốt nhất">{best ? percent(best.efficiency) : "Chưa có"}</Row>
            <Row label="Tổng vải">{best ? num(best.total_m, 3) + " m" : "Chưa có"}</Row>
          </>}
        </div>
        {accepted && <Button className="stop-job" disabled={work.stopping} onClick={() => void stopJob(code)}>
          {work.stopping ? "Đang dừng…" : "Dừng, giữ kết quả"}
        </Button>}
        <ConnectionError />
        {status?.warning && <p className="text-warn">{status.warning}</p>}
        {work.warnings?.map(line => <p key={line} className="text-warn">{line}</p>)}
        {best && <CurveChart curve={work.curve.map(([t, value]) => [Math.max(0, t - (work.waited ?? 0)), value])} seconds={Math.max(1, elapsed)} />}
      </aside>
    </div>
  </main>
}

const Outlines = memo(function Outlines({ order, title }: { order: DemoOrder; title: string }) {
  const { kinds } = kindsOf(order.pieceList)
  return <section className="overflow-hidden rounded border border-line bg-surface">
    <h2 className="px-4 py-3">{title}</h2>
    <div className="paper grid min-h-72 grid-cols-[repeat(auto-fit,minmax(88px,1fr))] items-center gap-5 p-6">
      {kinds.map(({ name, piece: { points } }) => {
        const { left, top, right, bottom } = bounds(points)
        return <svg key={name} aria-label={name} viewBox={`${left} ${top} ${right - left} ${bottom - top}`} className="h-20 w-full">
          <path transform={`translate(0 ${top + bottom}) scale(1 -1)`} d={outline(points)}
            fill="var(--primary-soft)" stroke="var(--primary)" vectorEffect="non-scaling-stroke" />
        </svg>
      })}
      <div className="sweep" aria-hidden="true" />
    </div>
  </section>
})

function Preview({ order, detail, title }: { order: DemoOrder; detail?: OptionDetail; title: string }) {
  const [selected, select] = useState(0)
  const marker = detail?.markers.find(m => m.marker_id === selected) ?? detail?.markers[0]
  const seen = useRef(new Set<number>())
  const id = marker?.marker_id
  useEffect(() => { if (id != null) seen.current.add(id) }, [id])
  const pieces = useMemo(() => order.pieceList.map(p => ({ id: p.id, quantity: p.quantity, size: p.size, vertices: p.points })), [order])
  if (!marker || !detail) return <Outlines order={order} title={title} />
  const drop = !seen.current.has(marker.marker_id)
  const props = { pieces, width: detail.width, sizes: order.sizes }
  return <>
    <MarkerView {...props} marker={marker} running animateDrop={drop} />
    <div className="flex flex-wrap gap-2">
      {detail.markers.map(m => <Button key={m.marker_id} aria-pressed={marker === m} onClick={() => select(m.marker_id)}
        className="flex-col py-2 aria-pressed:border-accent aria-pressed:bg-accent-soft">
        <MarkerThumb {...props} marker={m} />Sơ đồ {m.marker_id}
      </Button>)}
    </div>
  </>
}
