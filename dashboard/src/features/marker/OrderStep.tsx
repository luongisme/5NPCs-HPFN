import { useEffect, useRef, useState, type DragEvent, type ReactNode } from "react"
import { Bookmark, Check, ChevronDown, Play, TriangleAlert, Upload } from "lucide-react"
import { Button, Field } from "./ui"
import { FabricPanel, SavePreset } from "./FabricPanel"
import { pieceTint, sizeColors } from "./colors"
import { num } from "./format"
import { bounds, outline } from "./geometry"
import { setsPerPly } from "./layout"
import { checkPattern, kindsOf, type Check as PatternCheck } from "./pattern"
import { markerHash } from "./place"
import { addPreset, loadPresets, storePresets, type Preset } from "./presets"
import { sameOrder } from "./pastOrders"
import { activeMarker, getState, importOrder, orderNow, rememberOrder, setOrdered, toast, useEditor } from "./store"
import { parseOrder } from "../../lib/order"
import { readTable, toOrdered } from "../../lib/orderTable"
import { sizes, type Order, type Ratio } from "../../lib/plan"
import { orderOf, type DemoOrder } from "../../demo/orders"

/** Bước Đơn, rập, vải của một mã hàng. Nút của bước này nằm trên thanh các bước nên `header` nhận chúng vào. */
export function OrderStep({ whole, askPrice, header }: { whole: boolean; askPrice: boolean; header: (buttons: ReactNode) => ReactNode }) {
  const { id, code, settings } = useEditor(activeMarker), ordered = useEditor(s => s.ordered[code]), price = useEditor(s => s.prices[code] ?? null)
  const [presets, setPresets] = useState(loadPresets), [saving, setSaving] = useState(false), [dropping, setDropping] = useState(false)
  const order = orderOf(code), checks = checkPattern(order.pieceList, ordered, settings), bad = checks.filter(c => !c.ok)
  const blocked = !setsPerPly(ordered) ? "Chưa có số lượng đặt" : bad.length > 1 ? `${bad.length} lỗi rập` : bad[0]?.title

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
      <Button onClick={() => setSaving(true)}><Bookmark className="size-4" aria-hidden="true" />Lưu mẫu vải</Button>
      <Button kind="primary" disabled={!!blocked} onClick={() => { rememberOrder(code); location.hash = markerHash(id, { whole }) }}>
        <Play className="size-3.5 fill-current" aria-hidden="true" />Tiếp tục giác
      </Button>
    </div>)}
    <div className="grid flex-1 text-sm md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_338px]">
      <div onDragOver={drag(true)} onDragLeave={drag(false)}
        onDrop={e => { drag(false)(e); const [file] = e.dataTransfer.files; if (file) importFile(file, code, whole) }}
        className={`flex flex-col gap-6 px-4 py-4 md:px-5 *:w-full *:max-w-260 ${dropping ? "bg-accent-soft outline-2 -outline-offset-8 outline-accent outline-dashed" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="mr-auto"><h1 className="text-[22px] leading-tight">Mã hàng {code}</h1><span className="text-muted">{order.name}</span></div>
          <FilePicker onPick={file => importFile(file, code, whole)} />
        </div>
        <Amounts code={code} ordered={ordered} />
        <Pattern order={order} checks={checks} />
      </div>
      <FabricPanel code={code} settings={settings} price={price} askPrice={askPrice} presets={presets} onChange={keepPresets} />
    </div>
    {saving && <SavePreset settings={settings} price={price} presets={presets} onClose={() => setSaving(false)}
      onSave={(preset, replaced) => keepPresets(addPreset(presets, preset), `${replaced ? "Đã cập nhật" : "Đã lưu"} mẫu ${preset.title}.`)} />}
  </>
}

/* ---------- nhập file ---------- */
function FilePicker({ onPick }: { onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null)
  return <>
    <Button onClick={() => input.current!.click()}><Upload className="size-4" aria-hidden="true" />Nhập file</Button>
    <input ref={input} type="file" accept=".json,.xlsx,.csv" aria-label="File đơn hàng" hidden
      onChange={e => { const [file] = e.target.files!; e.target.value = ""; if (file) onPick(file) }} />
  </>
}

/** JSON của đề có cả đơn, rập và khổ vải. Excel và CSV chỉ có số lượng theo cỡ. */
async function importFile(file: File, code: string, whole: boolean) {
  if (/\.json$/i.test(file.name)) {
    const parsed = parseOrder(await file.text())
    if (!parsed.ok) return toast(`Không nhập được ${file.name}. ${parsed.errors[0]}`)
    const { data, hasOrder } = parsed.value, known = (size: string) => (sizes as readonly string[]).includes(size)
    if (!hasOrder) return toast(`${file.name} chưa có số lượng đặt.`)
    if (!data.pieces.every(p => known(p.size)) || !Object.keys(data.order).every(known)) {
      return toast(`Trang này chỉ nhận các cỡ ${sizes.join(", ")}.`)
    }
    const id = importOrder(file.name.replace(/\.json$/i, ""), data as Order)
    if (!id) return
    rememberOrder(getState().markers.find(m => m.id === id)!.code)
    location.hash = markerHash(id, { whole, step: "order" })
    return
  }
  const table = await readTable(file).then(toOrdered).catch(() => null)
  if (!table) return toast(`Không đọc được ${file.name}. File cần các cột ${sizes.join(", ")}.`)
  const undo = setOrdered(code, table.ordered)
  rememberOrder(code)
  toast(`Đã nhập ${file.name}: ${num(setsPerPly(table.ordered))} sản phẩm${table.lines > 1 ? `, cộng từ ${table.lines} dòng` : ""}.`, undo)
}

/* ---------- số lượng đặt ---------- */
function Amounts({ code, ordered }: { code: string; ordered: Ratio }) {
  return <section aria-labelledby="order-title">
    <div className="mb-3 flex items-baseline justify-between gap-4">
      <h2 id="order-title" className="text-[15px]">Đơn hàng</h2>
      <span className="text-muted">Tổng <strong className="text-xl text-ink">{num(setsPerPly(ordered))}</strong> sản phẩm</span>
    </div>
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
      {sizes.map(size => <Field key={size} swatch={sizeColors[size]} large label={`Cỡ ${size}`}>
        <Amount value={ordered[size]} onChange={value => setOrdered(code, { ...ordered, [size]: value })} />
      </Field>)}
    </div>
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
  const [asked, setAsked] = useState(false), bad = checks.filter(c => !c.ok), open = asked || bad.length > 0, { size, kinds, perSet } = kindsOf(order.pieceList)
  return <section aria-labelledby="pattern-title">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div><h2 id="pattern-title" className="text-[15px]">Rập</h2><span className="text-[13px] text-muted">Mỗi sản phẩm {perSet} mảnh, hình vẽ cỡ {size}</span></div>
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
    <ul className="mt-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
      {kinds.map(({ name, quantity, piece: { points } }) => {
        const { left, top, right, bottom } = bounds(points)
        return <li key={name} className="flex flex-col gap-2 rounded border border-line p-3">
          <svg aria-hidden="true" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} className="block h-[clamp(48px,10dvh,80px)] w-full"><path d={outline(points)} fill={pieceTint} stroke="var(--primary)" vectorEffect="non-scaling-stroke" /></svg>
          <span className="flex justify-between gap-2"><span>{name}</span><strong>×{quantity}</strong></span>
        </li>
      })}
    </ul>
  </section>
}
