import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react"
import { Bookmark, Check, ChevronDown, Play, TriangleAlert, Upload, X } from "lucide-react"
import { Button, Field, NumberField } from "./ui"
import { allocate, initialRatio } from "./sizeRatio"
import { NextStep } from "./NextStep"
import { FabricPanel, SavePreset } from "./FabricPanel"
import { pieceTint, sizeColors } from "./colors"
import { num } from "./format"
import { bounds, outline } from "./geometry"
import { setsPerPly } from "./layout"
import { checkPattern, kindsOf, type Check as PatternCheck } from "./pattern"
import { markerHash, orderId, progressId } from "./place"
import { addPreset, loadPresets, storePresets, type Preset } from "./presets"
import { sameOrder } from "./pastOrders"
import { activeWork, costKey, getState, backToFile, blockedReason, changeFabric, changedSizes, setMinutes, setAngle, isChanged, orderNow, rememberOrder, setOrdered, setSingle, setState, toast, useEditor } from "./store"
import { ConnectionError } from "./CutPlans"
import { nest, startPlan } from "./server"
import { importFile, importStatus, openImported } from "./importBatch"
import { sizes as ladder, type Ratio } from "../../lib/plan"
import { orderOf, type DemoOrder } from "../../demo/orders"

export { importFile }

/** Nút lập kế hoạch và trạng thái đơn nằm ở hàng thao tác ngay dưới thanh các bước. */
export function OrderStep({ whole, askPrice, header }: { whole: boolean; askPrice: boolean; header: (buttons: ReactNode) => ReactNode }) {
  const code = useEditor(s => s.code), settings = useEditor(s => s.settings[code]), ordered = useEditor(s => s.ordered[code]), price = useEditor(s => s.prices[costKey(code)] ?? null)
  const [presets, setPresets] = useState(loadPresets), [saving, setSaving] = useState(false), [dropping, setDropping] = useState(false)
  const order = orderOf(code), work = useEditor(activeWork)
  const { minutes } = settings
  const forced = !settings.direction && Object.keys(settings.forced).length > 0
  const { automatic, sets } = useEditor(s => s.single[code])
  const genuine = new Set(order.source.map(p => p.size))
  const checked = Object.fromEntries(Object.entries(ordered).filter(([size]) => order.pieceList.some(p => p.size === size)))
  const checks = checkPattern(order.pieceList, checked, settings)
  const [draft, setDraft] = useState<RatioDraft | null>(null)
  // Đổi về file hoặc nhập bảng mới thì hiển thị lại số lượng vừa nhận.
  const entry = draft?.ordered === ordered ? draft : null
  const reason = entry?.invalid ? "Nhập tỉ lệ không âm, có ít nhất một cỡ dương và tổng là số nguyên từ 1." : undefined
  const planReason = useEditor(s => blockedReason("plan", s))
  const blocked = reason ?? planReason
  const ratio = Object.fromEntries(order.sizes.filter(s => ordered[s] > 0 && sets[s]).map(s => [s, sets[s]]))
  const nestReason = useEditor(s => blockedReason("nest", s, code, automatic ? null : ratio))
  const singleReason = reason ?? nestReason
  function start(single: boolean) {
    const reason = single ? singleReason : blocked
    if (reason) return toast(reason)
    rememberOrder(code)
    location.hash = markerHash(orderId(code), { whole: true })
    if (single) void nest(code, automatic ? null : ratio)
    else void startPlan(code, minutes)
  }

  // Sửa đơn rồi rời bước này bằng đường nào thì đơn cũng vào lịch sử.
  useEffect(() => {
    const opened = orderNow(code)
    return () => { if (!sameOrder(opened, orderNow(code))) rememberOrder(code) }
  }, [code])
  function keepPresets(next: Preset[], message: string, undo?: () => void) {
    setPresets(next)
    toast(storePresets(next) ? message : "Trình duyệt không cho lưu. Mẫu chỉ còn đến khi tải lại trang.", undo)
  }
  const drag = (over: boolean) => (e: DragEvent) => {
    if (!e.dataTransfer.types.includes("Files")) return
    e.preventDefault()
    setDropping(over && !(e.type === "dragleave" && e.currentTarget.contains(e.relatedTarget as Node)))
  }

  return <>
    {header(<div className="order-actions flex items-center gap-2">
      <span role="status" className={`mr-1 flex items-center gap-1.5 max-sm:col-span-2 ${blocked ? "text-bad" : "text-good"}`}>
        {blocked ? <TriangleAlert className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}{blocked ?? "Đủ dữ liệu để giác"}
      </span>
      <Button kind="primary" disabled={!!blocked} onClick={() => start(false)}>
        <Play className="size-3.5 fill-current" aria-hidden="true" />Lập kế hoạch cắt
      </Button>
    </div>)}
    <div onDragOver={drag(true)} onDragLeave={drag(false)}
      onDrop={e => { drag(false)(e); void importFile(e.dataTransfer.files, code, whole) }}
      className={`wrap grid flex-1 content-start items-start gap-4 py-6 md:grid-cols-[minmax(0,1fr)_320px] ${dropping ? "bg-accent-soft outline-2 -outline-offset-8 outline-accent outline-dashed" : ""}`}>
      {work.busy && <p role="status" className="rounded bg-accent-soft px-4 py-3 md:col-span-2">
        Đơn đang chạy nên phần này tạm khóa. <a className="font-semibold text-accent underline" href={markerHash(progressId(work) ?? orderId(code), { whole })}>Xem tiến độ</a>
      </p>}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 md:col-span-2">
        <div className="mr-auto min-w-0 wrap-anywhere"><h1 className="text-[22px] leading-tight">Mã hàng {code}</h1>{order.name !== code && <span className="text-muted">{order.name}</span>}</div>
        {order.sample && <strong className="text-accent">Mẫu</strong>}
        <Button disabled={!settings.width} onClick={() => setSaving(true)}><Bookmark className="size-4" aria-hidden="true" />Lưu mẫu vải</Button>
        <FilePicker onPick={files => importFile(files, code, whole)} />
      </div>
      <ImportedOrders whole={whole} />
      <div className="flex min-w-0 flex-col gap-4">
        <ConnectionError />
        <fieldset disabled={work.busy} className="min-w-0"><Amounts code={code} ordered={ordered} genuine={genuine} entry={entry} setEntry={setDraft} /></fieldset>
        <fieldset disabled={work.busy} className="page-card grid gap-3">
          <h2 className="text-[15px]">Thời gian chạy</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-wrap content-start items-end gap-2">
              <strong className="w-full">Cả đơn</strong>
              <div className="w-40"><NumberField live label="Thời gian lập kế hoạch" unit="phút" min={1} max={60} value={minutes} onChange={n => setMinutes(code, Math.round(n))} /></div>
              {[1, 5].map(n => <Button key={n} aria-pressed={minutes === n} onClick={() => setMinutes(code, n)} className="aria-pressed:border-accent aria-pressed:text-accent">{n} phút</Button>)}
            </div>
            <div className="flex flex-wrap content-start items-end gap-2 border-line max-sm:border-t max-sm:pt-4 sm:border-l sm:pl-4">
              <strong className="w-full">Một sơ đồ</strong>
              <div className="w-40"><NumberField live label="Thời gian giác riêng" unit="giây" min={5} max={300} value={settings.maxSeconds}
                onChange={n => changeFabric(code, { maxSeconds: Math.round(n) })} /></div>
              <label className="flex min-h-9 items-center gap-2"><input type="checkbox" checked={automatic} onChange={e => setSingle(code, { automatic: e.target.checked })} />Máy gợi ý</label>
              <Button disabled={!!singleReason} title={singleReason} onClick={() => start(true)}>Giác một sơ đồ</Button>
            </div>
          </div>
          {forced && <p className="text-warn">Góc đã đặt chỉ áp dụng khi lập kế hoạch cho cả đơn.</p>}
          {!automatic && <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {order.sizes.filter(s => ordered[s]).map(s => <NumberField live key={s} label={`Số bộ cỡ ${s}`} unit="bộ" value={sets[s] ?? 0}
              onChange={n => setSingle(code, { sets: { ...sets, [s]: Math.round(n) } })} />)}
          </div>}
        </fieldset>
        <Pattern order={order} checks={checks} />
      </div>
      <fieldset className="min-w-0" disabled={work.busy}><FabricPanel code={code} settings={settings} price={price} askPrice={askPrice} presets={presets} onChange={keepPresets} /></fieldset>
      {!blocked && <div className="md:col-span-2"><NextStep text="Đơn đã đủ dữ liệu để giác sơ đồ."
        href={markerHash(orderId(code), { whole })} label="Giác sơ đồ" /></div>}
    </div>
    {saving && <SavePreset settings={settings} price={price} presets={presets} onClose={() => setSaving(false)}
      onSave={(preset, replaced) => keepPresets(addPreset(presets, preset), `${replaced ? "Đã cập nhật" : "Đã lưu"} mẫu ${preset.title}.`)} />}
  </>
}

/* ---------- nhập file ---------- */
function FilePicker({ onPick }: { onPick: (files: FileList | null) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <Button onClick={() => input.current!.click()}><Upload className="size-4" aria-hidden="true" />Nhập file</Button>
    <input ref={input} type="file" multiple accept=".json,.xlsx,.csv" aria-label="File đơn hàng" hidden
      onChange={e => { onPick(e.target.files); e.target.value = "" }} />
  </>
}

function ImportedOrders({ whole }: { whole: boolean }) {
  const rows = useEditor(s => s.imports)
  if (!rows.length) return null
  return <section aria-labelledby="imports-title" className="page-card min-w-0 md:col-span-2">
    <div className="mb-1 flex items-center justify-between gap-2">
      <h2 id="imports-title" className="text-[15px]">Đơn vừa nhập</h2>
      <Button kind="icon" aria-label="Đóng danh sách đơn vừa nhập" onClick={() => setState({ imports: [] })}>
        <X aria-hidden="true" className="size-4" />
      </Button>
    </div>
    <ul className="divide-y divide-line">
      {rows.map((row, i) => <li key={i} className="wrap-anywhere">
        {"error" in row ? <div className="grid gap-x-4 gap-y-1 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
          <strong>{row.name}</strong><span className="text-muted">– sản phẩm · – cỡ</span>
          <span className="text-bad sm:text-right">Không đọc được · {row.error}</span>
        </div> : <ImportedOrder name={row.name} code={row.code} whole={whole} />}
      </li>)}
    </ul>
  </section>
}

function ImportedOrder({ name, code, whole }: { name: string; code: string; whole: boolean }) {
  const current = useEditor(s => s.code === code), width = useEditor(s => s.settings[code].width)
  const quantities = useEditor(s => s.ordered[code]), total = setsPerPly(quantities)
  return <button type="button" aria-current={current || undefined} onClick={() => openImported(code, whole)}
    className="grid min-h-11 w-full items-center gap-x-4 gap-y-1 rounded px-3 py-2 text-left hover:bg-panel aria-[current=true]:bg-accent-soft sm:grid-cols-[minmax(0,1fr)_auto_auto]">
    <strong className="min-w-0 wrap-anywhere" title={name}>{name}</strong>
    <span className="text-muted">{num(total)} sản phẩm · {num(orderOf(code).sizes.length)} cỡ</span>
    <span className={width && total ? "text-good" : "text-warn"}>{importStatus(width, total)}</span>
  </button>
}

/* ---------- số lượng đặt ---------- */
type RatioDraft = { ordered: Ratio; values: string[]; total: string; invalid: boolean }

function Amounts({ code, ordered, genuine, entry, setEntry }: {
  code: string; ordered: Ratio; genuine: Set<string>; entry: RatioDraft | null; setEntry: (draft: RatioDraft | null) => void
}) {
  const { sizes, ordered: original, width } = orderOf(code)
  const changed = useEditor(s => isChanged(code, s)), now = useEditor(s => s.settings[code].width)
  const changes = [
    ...(width && now !== width ? [`khổ ${num(width / 10, width % 10 ? 1 : 0)} → ${num(now / 10, now % 10 ? 1 : 0)} cm`] : []),
    ...changedSizes(original, ordered)
      .map(s => `cỡ ${s} ${num(original[s] || 0)} → ${num(ordered[s] || 0)}`),
  ]
  const available = [...new Set([...ladder, ...Object.keys(original)])].filter(s => !sizes.includes(s))
  function remove(size: string) {
    const { [size]: _, ...rest } = ordered
    setOrdered(code, rest)
  }
  function edit(values: string[], total: string) {
    const counts = allocate(values, total)
    if (counts) setOrdered(code, Object.fromEntries(sizes.map((size, i) => [size, counts[i]])))
    setEntry({ values, total, invalid: !counts, ordered: getState().ordered[code] })
  }
  function byRatio() {
    if (entry) return
    const total = setsPerPly(ordered)
    setEntry({ values: initialRatio(sizes.map(size => ordered[size])), ordered, total: String(total), invalid: !total })
  }
  return <section aria-labelledby="order-title" className="page-card">
    <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
      <h2 id="order-title" className="text-[15px]">Đơn hàng</h2>
      <div className="flex gap-1">
        <Button aria-pressed={!entry} className="aria-pressed:border-accent aria-pressed:text-accent" onClick={() => setEntry(null)}>Số lượng</Button>
        <Button aria-pressed={!!entry} className="aria-pressed:border-accent aria-pressed:text-accent" onClick={byRatio}>Tỉ lệ</Button>
      </div>
      <span className="text-muted">Tổng <strong className="text-xl text-ink">{num(setsPerPly(ordered))}</strong> sản phẩm</span>
    </div>
    {changed && <div role="status" className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded border border-line bg-accent-soft px-3 py-2">
      <span><strong>Đơn đã đổi</strong> so với file gốc: {changes.join(", ")}.</span>
      <Button onClick={() => backToFile(code)}>Về đơn gốc</Button>
    </div>}
    <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
      {sizes.map((size, i) => <div key={size} className="min-w-0 wrap-anywhere">
        <Field swatch={sizeColors[size]} large label={`Cỡ ${size}`}>
          {entry ? <input inputMode="decimal" autoComplete="off" className="w-full min-w-0 font-semibold outline-none"
            value={entry.values[i]} onChange={e => edit(entry.values.with(i, e.target.value), entry.total)} />
            : <Amount value={ordered[size]} onChange={value => setOrdered(code, { ...ordered, [size]: value })} />}
        </Field>
        {entry && <p className="pt-1 text-muted">= {num(ordered[size])} sp</p>}
        <div className="flex flex-wrap justify-between gap-1 text-xs">
          {!genuine.has(size) && <span className="text-warn">rập ước tính</span>}
          {!entry && (!ordered[size] || !Object.hasOwn(original, size)) && <button type="button" className="ml-auto py-1 font-semibold text-accent"
            aria-label={`Xóa cỡ ${size}`} onClick={() => remove(size)}>Xóa</button>}
        </div>
      </div>)}
      {entry && <Field large label="Tổng sản phẩm">
        <input inputMode="numeric" className="w-full min-w-0 font-semibold outline-none" value={entry.total}
          onChange={e => edit(entry.values, e.target.value)} />
      </Field>}
      {!entry && !!available.length && <label className="flex min-w-0 flex-col gap-1 text-[13px] text-muted">Thêm cỡ
        <select className="min-h-11 rounded border border-control bg-surface px-2 text-ink" value=""
          onChange={e => setOrdered(code, { ...ordered, [e.target.value]: 0 })}>
          <option disabled value="">Chọn cỡ</option>
          {available.map(size => <option key={size}>{size}</option>)}
        </select>
      </label>}
    </div>
    {entry && !entry.invalid && <p className="mt-3 text-muted">
      Tỉ lệ {entry.values.map(v => Number(v.replace(",", ".")).toLocaleString("vi-VN", { maximumFractionDigits: 20 })).join(" : ")} cho {num(Number(entry.total))} sản phẩm.
    </p>}
  </section>
}

/** Ô số lượng: gõ tới đâu tổng đổi tới đó, rời ô thì viết lại có dấu chấm hàng nghìn. */
function Amount({ value, onChange }: { value: number; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input inputMode="numeric" autoComplete="off" value={draft ?? num(value)} className="w-full min-w-0 font-semibold outline-none"
    onChange={e => { setDraft(e.target.value); onChange(Math.min(999_999, Number(e.target.value.split(",")[0].replace(/\D/g, "")))) }}
    onBlur={() => setDraft(null)} />
}

/* ---------- rập ---------- */
function Pattern({ order, checks }: { order: DemoOrder; checks: PatternCheck[] }) {
  const { direction, forced } = useEditor(s => s.settings[order.code])
  const busy = useEditor(activeWork).busy
  const [angles, showAngles] = useState(() => Object.keys(forced).length > 0)
  const [asked, setAsked] = useState(false), bad = checks.filter(c => !c.ok), open = asked || bad.length > 0, { size, kinds, perSet } = kindsOf(order.pieceList)
  return <section aria-labelledby="pattern-title" className="page-card">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div><h2 id="pattern-title" className="text-[15px]">Rập</h2><span className="text-[13px] text-muted">Mỗi sản phẩm {perSet} mảnh, hình vẽ cỡ {size}</span></div>
      {!direction && <Button className="sm:ml-auto" aria-expanded={angles} onClick={() => showAngles(!angles)}>Đặt góc từng mảnh</Button>}
      <button type="button" aria-expanded={open} aria-controls="pattern-checks" onClick={() => setAsked(!asked)}
        className={`flex min-h-8.5 items-center gap-1.75 rounded px-3 font-semibold ${bad.length ? "bg-bad-soft text-bad" : "bg-good-soft text-good"}`}>
        {bad.length ? <TriangleAlert className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}
        {bad.length > 1 ? `${bad.length} lỗi rập` : bad[0]?.title ?? "Rập hợp lệ"}
        <ChevronDown className={`size-4 ${open ? "rotate-180" : ""}`} aria-hidden="true" />
      </button>
    </div>
    <ul id="pattern-checks" hidden={!open} className="mt-3 grid gap-x-6 gap-y-3 sm:grid-cols-2 xl:grid-cols-4">
      {checks.map(({ ok, title, note }) => <li key={title} className="flex gap-2">
        {ok ? <Check className="mt-0.5 size-4 shrink-0 text-good" aria-hidden="true" /> : <TriangleAlert className="mt-0.5 size-4 shrink-0 text-bad" aria-hidden="true" />}
        <span><strong>{title}</strong><br /><span className="text-[13px] text-muted">{note}</span></span>
      </li>)}
    </ul>
    <ul className="mt-3.5 grid auto-rows-fr grid-cols-[repeat(auto-fit,minmax(126px,1fr))] gap-2.5">
      {kinds.map(({ name, quantity, piece: { points } }) => {
        const ids = [...new Set(order.pieceList.filter(p => p.name === name).map(p => p.id))]
        const { left, top, right, bottom } = bounds(points)
        return <li key={name} className="flex min-w-0 flex-col gap-2 rounded border border-line p-3">
          <svg aria-hidden="true" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} className="block h-[clamp(48px,10dvh,80px)] w-full"><path transform={`translate(0 ${top + bottom}) scale(1 -1)`} d={outline(points)} fill={pieceTint} stroke="var(--primary)" vectorEffect="non-scaling-stroke" /></svg>
          <span className="flex justify-between gap-2"><span className="wrap-anywhere">{name}</span><strong>×{quantity}</strong></span>
          {!direction && ids.map(id => <label key={id} hidden={!angles} className="mt-auto grid gap-1 text-xs text-muted">Góc {id}
            <select disabled={busy} className="min-h-9 min-w-0 rounded border border-control bg-surface px-1 text-ink"
              value={Object.hasOwn(forced, id) ? forced[id] : ""}
              onChange={e => setAngle(order.code, id, e.target.value === "" ? undefined : e.target.value === "0" ? 0 : 180)}>
              <option value="">Tự động</option><option value="0">0°</option><option value="180">180°</option>
            </select>
          </label>)}
        </li>
      })}
    </ul>
  </section>
}
