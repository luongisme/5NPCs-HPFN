import { memo, useEffect, useState, type ReactNode } from "react"
import { ChevronRight, Search } from "lucide-react"
import { Button } from "./ui"
import { meters, num, percent, ratioText } from "./format"
import { efficiencyOf, lengthOf, setsPerPly, shapeOf, usableWidth, type Item } from "./layout"
import { orderOf, orders, pieces } from "../../demo/orders"
import { Avatar } from "./Avatar"
import { sizeColors } from "./colors"
import { outline } from "./geometry"
import { markerHash, orderId } from "./place"
import { StatusChip, statusNames } from "./StatusChip"
import { HistoryList } from "./Runs"
import { listPlans, type PlanRow } from "../../lib/api"
import { savedRows, watchRequest } from "./savedPlans"
import { savedPicture, setState, statusOf, useEditor, type Marker, type Status } from "./store"

const filters: Status[] = ["running", "done"]
const go = (hash: string) => { location.hash = hash }

/** Danh sách đơn hàng gom theo mã hàng: mỗi mã một dòng, bấm để hiện các sơ đồ của mã đó. */
export function MarkerList() {
  const markers = useEditor(s => s.markers), list = useEditor(s => s.list), { query, status: filter, open } = list
  const work = useEditor(s => s.work)
  // Các lần đã chạy trên máy chủ. Không đọc được thì danh sách vẫn dùng như thường.
  const [plans, setPlans] = useState<PlanRow[]>([])
  useEffect(() => watchRequest(listPlans, result => { if ("value" in result) setPlans(result.value) }), [])
  const search = query.trim().toLowerCase()

  const matches = (m: Marker, status: Status | null, text: string) => (!status || statusOf(m) === status)
    && `${m.code} ${m.name} ${orderOf(m.code).name} ${ratioText(m.ratio)}`.toLowerCase().includes(text)
  const count = (status: Status | null) => orders.filter(o => !status || (status === "running" && work[o.code].busy)
    || markers.some(m => m.code === o.code && matches(m, status, ""))).length
  const shown = Map.groupBy(markers.filter(m => matches(m, filter, search)), m => m.code)

  for (const order of orders) {
    if (!shown.has(order.code) && (!filter || filter === "running" && work[order.code]?.busy)
      && (order.code + " " + order.name).toLowerCase().includes(search)) shown.set(order.code, [])
  }

  /** Đang lọc hoặc tìm thì mở sẵn các mã có sơ đồ khớp. */
  function narrow(status: Status | null, text: string) {
    const key = text.trim().toLowerCase(), hits = status || key ? markers.filter(m => matches(m, status, key)) : []
    setState({ list: { query: text, status, open: new Set([...open, ...hits.map(m => m.code)]) } })
  }
  function toggle(code: string) {
    const next = new Set(open)
    if (!next.delete(code)) next.add(code)
    setState({ list: { ...list, open: next } })
  }

  return <main className="workbench min-h-[calc(100dvh-var(--bar-height))]">
    <div className="wrap flex flex-col gap-4 py-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-[22px]">Danh sách đơn hàng</h1>
        <label className="flex min-h-9 items-center gap-2 rounded border border-control bg-surface px-3 text-muted focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent max-sm:w-full">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <input type="search" aria-label="Tìm sơ đồ" placeholder="Tìm mã hàng, tên hàng, tỉ lệ cỡ" value={query}
            onChange={e => narrow(filter, e.target.value)} className="w-60 text-ink outline-none max-sm:w-full" />
        </label>
      </div>
      <div role="group" aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-2">
        {[null, ...filters].map(status => <Button key={status} aria-pressed={filter === status} onClick={() => narrow(status, query)}
          className="aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">
          {status ? statusNames[status] : "Tất cả"} ({count(status)})
        </Button>)}
      </div>
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="order-table w-full table-fixed text-left">
          <thead className="bg-panel text-xs text-muted">
            <tr className="*:px-3 *:py-2.5 *:font-normal">
              <th scope="col" className="w-[23%]">Mã hàng, sơ đồ</th>
              <th scope="col" className="w-[13%]">Sơ đồ</th>
              <th scope="col" className="w-[12%]">Cỡ, số lượng</th>
              <th scope="col" className="w-[13%]">Trạng thái</th>
              <th scope="col" className="w-[11%] text-right">Hiệu suất</th>
              <th scope="col" className="w-[11%] text-right">Dài sơ đồ</th>
              <th scope="col" className="text-right">Việc tiếp theo</th>
            </tr>
          </thead>
          <tbody className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_tr]:border-t [&_tr]:border-line">
            {[...shown].map(([code, rows]) => <Group key={code} code={code} all={markers.filter(m => m.code === code)} runs={savedRows(plans, code, work[code].planId, work[code].serverOrderName)}
              open={open.has(code)} onToggle={() => toggle(code)}>
              {rows.map(m => <MarkerRow key={m.id} marker={m} />)}
            </Group>)}
            {!shown.size && <tr><td colSpan={7} className="text-center text-muted">Không có sơ đồ nào khớp. Thử xóa từ khóa hoặc chọn Tất cả.</td></tr>}
          </tbody>
        </table>
      </div>
      <section aria-label="Đã chạy">
        <h2 className="mb-2 text-lg">Đã chạy</h2>
        <div className="page-card overflow-hidden p-0!"><HistoryList /></div>
      </section>
    </div>
  </main>
}

function Group({ code, all, runs, open, onToggle, children }: { code: string; all: Marker[]; runs: PlanRow[]; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { name, sample } = orderOf(code), ordered = useEditor(s => s.ordered[code]), work = useEditor(s => s.work[code])
  return <>
    <tr onClick={onToggle} className="order-group cursor-pointer hover:bg-panel">
      <th scope="row" className="font-normal">
        <span className="flex items-center gap-2.5">
          <button type="button" aria-expanded={open} aria-label={`Các sơ đồ của mã ${code}`}
            className="grid size-8 shrink-0 place-items-center rounded text-muted hover:bg-line">
            <ChevronRight className={`size-5 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
          </button>
          <Avatar code={code} />
          <span><strong className="text-[15px]">{code} {sample && "· Mẫu"}</strong>{name !== code && <span className="block text-muted">{name}</span>}</span>
        </span>
      </th>
      <td>{all.length ? all.length + " sơ đồ" : <span className="text-muted">{runs.length ? "Đã chạy " + runs.length + " lần" : "Chưa có sơ đồ"}</span>}</td>
      <td>{num(setsPerPly(ordered))} sp</td>
      <td>{work.busy ? "Đang chạy" : work.error || work.status?.step || (runs.length ? "Có kế hoạch cắt" : "–")}</td>
      <td className="text-right font-semibold">{runs[0]?.efficiency != null && percent(runs[0].efficiency)}</td>
      <td />
      <td className="text-right"><Button onClick={e => { e.stopPropagation(); go(markerHash(all.find(m => m.option)?.id ?? all[0]?.id ?? orderId(code), { whole: true, step: all.length || runs.length || work.busy ? "marker" : "order" })) }}>Mở cả mã</Button></td>
    </tr>
    {open && children}
  </>
}

function MarkerRow({ marker }: { marker: Marker }) {
  const { id, code, name, ratio, dirty, settings, items } = marker, status = statusOf(marker)
  const saved = savedPicture(marker)
  const width = saved ? saved.width : usableWidth(settings)
  const length = saved ? saved.length : lengthOf(pieces, items)
  const efficiency = saved ? saved.efficiency : efficiencyOf(pieces, items, length, width)
  const open = () => go(markerHash(id))
  return <tr className="marker-row bg-panel/50">
    <th scope="row" className="pl-28! font-semibold">{name}</th>
    <td>{items.some(i => i.placed)
      ? <button type="button" onClick={open} aria-label={`Mở sơ đồ ${code} ${name}`} className="block w-full rounded-xs hover:outline-2 hover:outline-accent">
        <Thumbnail items={items} width={width} length={length} />
      </button>
      : <span className="text-muted">Chưa có hình</span>}</td>
    <td>{ratioText(ratio)}</td>
    <td>
      <StatusChip status={status} />
      {dirty && status !== "running" && <span className="mt-1 block text-xs text-muted">Có bản chỉnh chưa lưu</span>}
    </td>
    <td className="text-right font-semibold">{length && width ? percent(efficiency) : <span className="text-muted">–</span>}</td>
    <td className="text-right">{length ? `${meters(length)} m` : <span className="text-muted">–</span>}</td>
    <td className="text-right"><Button onClick={open}>Mở</Button></td>
  </tr>
}

const Thumbnail = memo(function Thumbnail({ items, width, length }: { items: Item[]; width: number; length: number }) {
  return <svg aria-hidden="true" viewBox={`-10 -10 ${Math.max(3300, length) + 20} ${width + 20}`} preserveAspectRatio="xMinYMid" className="block h-18 w-full">
    <rect width={length} height={width} fill="var(--sheet-bg)" stroke="var(--border-strong)" strokeWidth={12} />
    {items.filter(i => i.placed).map(item => {
      const { fill, line } = sizeColors[pieces.get(item.piece)!.size]
      return <path transform={`translate(0 ${width}) scale(1 -1)`} key={item.id} d={outline(shapeOf(pieces, item).points)} fill={fill} stroke={line} strokeWidth={6} />
    })}
  </svg>
})
