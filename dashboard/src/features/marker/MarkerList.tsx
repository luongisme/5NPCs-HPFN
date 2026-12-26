import { memo, useState, type ReactNode } from "react"
import { ChevronRight, Plus, Search, Square } from "lucide-react"
import { Button, Dialog, NumberField } from "./ui"
import { meters, num, percent, ratioText } from "./format"
import { lengthOf, setsPerPly, shapeOf, usableWidth, type Item } from "./layout"
import { sizes, type Ratio } from "../../lib/plan"
import { orderOf, orders, pieces } from "../../demo/orders"
import { Avatar } from "./Avatar"
import { sizeColors } from "./colors"
import { outline } from "./geometry"
import { markerHash } from "./place"
import { StatusChip, statusNames } from "./StatusChip"
import { addMarker, nest, setState, statusOf, stopJob, useEditor, type Marker, type Status } from "./store"

const filters: Status[] = ["running", "queued", "review", "approved"]
const go = (hash: string) => { location.hash = hash }

/** Danh sách sơ đồ gom theo mã hàng: mỗi mã một dòng, bấm để hiện các sơ đồ của mã đó. */
export function MarkerList() {
  const markers = useEditor(s => s.markers), list = useEditor(s => s.list), { query, status: filter, open } = list
  const [creating, setCreating] = useState(false)
  const search = query.trim().toLowerCase()

  const matches = (m: Marker, status: Status | null, text: string) => (!status || statusOf(m) === status)
    && `${m.code} ${m.name} ${orderOf(m.code).name} ${ratioText(m.ratio)}`.toLowerCase().includes(text)
  const count = (status: Status | null) => markers.filter(m => matches(m, status, "")).length
  const shown = Map.groupBy(markers.filter(m => matches(m, filter, search)), m => m.code)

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
    <div className="mx-auto flex max-w-350 flex-col gap-4 px-4 py-5">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="mr-auto text-xl">Danh sách sơ đồ</h1>
        <label className="flex min-h-9 items-center gap-2 rounded border border-control bg-surface px-3 text-muted focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent max-sm:w-full">
          <Search className="size-4 shrink-0" aria-hidden="true" />
          <input type="search" aria-label="Tìm sơ đồ" placeholder="Tìm mã hàng, tên hàng, tỉ lệ cỡ" value={query}
            onChange={e => narrow(filter, e.target.value)} className="w-60 text-ink outline-none max-sm:w-full" />
        </label>
        <Button kind="primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden="true" />Tạo sơ đồ</Button>
      </div>
      <div role="group" aria-label="Lọc theo trạng thái" className="flex flex-wrap gap-2">
        {[null, ...filters].map(status => <Button key={status} aria-pressed={filter === status} onClick={() => narrow(status, query)}
          className="aria-pressed:border-accent aria-pressed:bg-accent-soft aria-pressed:text-accent">
          {status ? statusNames[status] : "Tất cả"} ({count(status)})
        </Button>)}
      </div>
      <div className="overflow-x-auto rounded border border-line bg-surface">
        <table className="w-full min-w-250 table-fixed text-left">
          <thead className="bg-panel text-xs text-muted">
            <tr className="*:px-3 *:py-2.5 *:font-normal">
              <th scope="col" className="w-[23%]">Mã hàng, sơ đồ</th>
              <th scope="col" className="w-[13%]">Hình</th>
              <th scope="col" className="w-[12%]">Cỡ ghép</th>
              <th scope="col" className="w-[13%]">Trạng thái</th>
              <th scope="col" className="w-[8%] text-right">Hiệu suất</th>
              <th scope="col" className="w-[8%] text-right">Dài sơ đồ</th>
              <th scope="col" className="w-[9%]">Phụ trách</th>
              <th scope="col" className="text-right">Việc tiếp theo</th>
            </tr>
          </thead>
          <tbody className="[&_td]:px-3 [&_td]:py-2.5 [&_th]:px-3 [&_th]:py-2.5 [&_tr]:border-t [&_tr]:border-line">
            {[...shown].map(([code, rows]) => <Group key={code} code={code} all={markers.filter(m => m.code === code)}
              open={open.has(code)} onToggle={() => toggle(code)}>
              {rows.map(m => <MarkerRow key={m.id} marker={m} />)}
            </Group>)}
            {!shown.size && <tr><td colSpan={8} className="text-center text-muted">Không có sơ đồ nào khớp. Thử xóa từ khóa hoặc chọn Tất cả.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-muted">Số liệu là đơn 228 và V3207-BLUE của đề. Sơ đồ đang chạy là phát lại một lần giác đã ghi sẵn.</p>
    </div>
    {creating && <NewMarker onClose={() => setCreating(false)} />}
  </main>
}

function Group({ code, all, open, onToggle, children }: { code: string; all: Marker[]; open: boolean; onToggle: () => void; children: ReactNode }) {
  const { name } = orderOf(code), ordered = useEditor(s => s.ordered[code]), approved = all.filter(m => statusOf(m) === "approved").length
  return <>
    <tr onClick={onToggle} className="order-group cursor-pointer hover:bg-panel">
      <th scope="row" className="font-normal">
        <span className="flex items-center gap-2.5">
          <button type="button" aria-expanded={open} aria-label={`Các sơ đồ của mã ${code}`}
            className="grid size-8 shrink-0 place-items-center rounded text-muted hover:bg-line">
            <ChevronRight className={`size-5 transition-transform ${open ? "rotate-90" : ""}`} aria-hidden="true" />
          </button>
          <Avatar code={code} />
          <span><strong className="text-[15px]">{code}</strong><br /><span className="text-muted">{name}</span></span>
        </span>
      </th>
      <td>{all.length} sơ đồ</td>
      <td>{num(setsPerPly(ordered))} sp</td>
      <td>Đã duyệt {approved}/{all.length}</td>
      <td colSpan={3} />
      <td className="text-right"><Button onClick={e => { e.stopPropagation(); go(markerHash(all[0].id, { whole: true })) }}>Mở cả mã</Button></td>
    </tr>
    {open && children}
  </>
}

/** Chỉ vẽ lại dòng có sơ đồ thay đổi, vì lúc đang chạy danh sách cập nhật liên tục. */
const MarkerRow = memo(function MarkerRow({ marker }: { marker: Marker }) {
  const { id, code, name, ratio, team, job, runs, dirty, settings } = marker, status = statusOf(marker)
  // Danh sách hiện bản đã lưu; đang giác thì hiện kết quả tốt nhất tới lúc này.
  const run = runs.find(r => r.id === marker.run), items = status === "running" ? marker.items : run?.items ?? marker.items
  const best = job?.curve.at(-1), figures = job ? best && { efficiency: best[1], length: lengthOf(pieces, items) } : status === "running" ? null : run
  const open = () => go(markerHash(id)), compare = () => go(markerHash(id, { step: "compare" }))
  return <tr className="marker-row bg-panel/50">
    <th scope="row" className="pl-28! font-semibold">{name}</th>
    <td>{items.some(i => i.placed)
      ? <button type="button" onClick={open} aria-label={`Mở sơ đồ ${code} ${name}`} className="block w-full rounded-xs hover:outline-2 hover:outline-accent">
        <Thumbnail items={items} width={usableWidth(settings)} />
      </button>
      : <span className="text-muted">Chưa có hình</span>}</td>
    <td>{ratioText(ratio)}</td>
    <td>
      <StatusChip status={status} />
      {job && <>
        <span className="mt-1.5 mb-1 block h-1.5 max-w-42 overflow-hidden rounded-full bg-line">
          <span className="block h-full bg-accent" style={{ width: `${job.time / job.limit * 100}%` }} />
        </span>
        <span className="text-xs text-muted">{Math.round(job.time)} / {job.limit} giây</span>
      </>}
      {dirty && status !== "running" && <span className="mt-1 block text-xs text-muted">Có bản chỉnh chưa lưu</span>}
    </td>
    <td className="text-right font-semibold">{figures ? percent(figures.efficiency) : <span className="text-muted">–</span>}</td>
    <td className="text-right">{figures ? `${meters(figures.length)} m` : <span className="text-muted">–</span>}</td>
    <td>{team}</td>
    <td className="text-right">{
      job ? <Button className="stop-job" onClick={() => stopJob(id)}><Square className="size-3.5 fill-current" aria-hidden="true" />Dừng, giữ kết quả</Button>
        : status === "queued" ? <Button onClick={() => nest(id, 1)}>Chạy ngay</Button>
          : status === "review" || status === "approved" ? <Button onClick={compare}>{status === "review" ? "Duyệt" : "Xem"}</Button>
            : <Button onClick={open}>Mở</Button>
    }</td>
  </tr>
})

const Thumbnail = memo(function Thumbnail({ items, width }: { items: Item[]; width: number }) {
  const length = lengthOf(pieces, items)
  return <svg aria-hidden="true" viewBox={`-10 -10 ${Math.max(3300, length) + 20} ${width + 20}`} preserveAspectRatio="xMinYMid" className="block h-18 w-full">
    <rect width={length} height={width} fill="var(--sheet-bg)" stroke="var(--border-strong)" strokeWidth={12} />
    {items.filter(i => i.placed).map(item => {
      const { fill, line } = sizeColors[pieces.get(item.piece)!.size]
      return <path key={item.id} d={outline(shapeOf(pieces, item).points)} fill={fill} stroke={line} strokeWidth={6} />
    })}
  </svg>
})

/** Thêm một sơ đồ vào mã hàng đã có rập, rồi mở nó ra để giác. */
function NewMarker({ onClose }: { onClose: () => void }) {
  const [code, setCode] = useState(orders[0].code), [plies, setPlies] = useState(1)
  const [ratio, setRatio] = useState<Ratio>({ S: 1, M: 1, L: 1, XL: 1 })
  return <Dialog title="Tạo sơ đồ" onClose={onClose} actions={<>
    <Button onClick={onClose}>Hủy</Button>
    <Button kind="primary" disabled={!setsPerPly(ratio)} onClick={() => go(markerHash(addMarker(code, ratio, plies)))}>Tạo</Button>
  </>}>
    <label className="flex flex-col gap-1 text-xs text-muted">Mã hàng
      <select value={code} onChange={e => setCode(e.target.value)} className="min-h-8.5 rounded border border-control bg-surface px-2 text-[13px] font-semibold text-ink">
        {orders.map(o => <option key={o.code} value={o.code}>{o.code}, {o.name}</option>)}
      </select>
    </label>
    <div className="grid grid-cols-4 gap-2">
      {sizes.map(size => <NumberField key={size} label={`Cỡ ${size}`} unit="bộ" max={8} value={ratio[size]}
        onChange={value => setRatio({ ...ratio, [size]: Math.round(value) })} />)}
    </div>
    <NumberField label="Số lớp vải" unit="lớp" min={1} max={2000} value={plies} onChange={value => setPlies(Math.round(value))} />
  </Dialog>
}
