import { useRef, useState, type DragEvent, type ReactNode } from "react"
import { Check, ChevronDown, Play, Plus, TriangleAlert, Upload, X } from "lucide-react"
import { Button } from "./ui"
import { FabricPanel, SavePreset } from "./FabricPanel"
import { pieceTint, sizeColors } from "./colors"
import { num } from "./format"
import { bounds, outline } from "./geometry"
import { setsPerPly } from "./layout"
import { checkPattern, kindsOf, type Check as PatternCheck } from "./pattern"
import { markerHash } from "./place"
import { addPreset, loadPresets, storePresets, type Preset } from "./presets"
import { activeMarker, importOrder, orderedOf, setColors, toast, useEditor } from "./store"
import { parseOrder } from "../../lib/order"
import { readTable, toColors } from "../../lib/orderTable"
import { sizes, type Order } from "../../lib/plan"
import { orderOf, type DemoOrder } from "../../demo/orders"

/** Bước Đơn, rập, vải của một mã hàng. Nút của bước này nằm trên thanh các bước nên `header` nhận chúng vào. */
export function OrderStep({ whole, askPrice, header }: { whole: boolean; askPrice: boolean; header: (buttons: ReactNode) => ReactNode }) {
  const { id, code, settings } = useEditor(activeMarker), colors = useEditor(s => s.colors[code]), price = useEditor(s => s.prices[code] ?? null)
  const [presets, setPresets] = useState(loadPresets), [saving, setSaving] = useState(false), [dropping, setDropping] = useState(false)
  const order = orderOf(code), ordered = orderedOf(colors), checks = checkPattern(order.pieceList, ordered, settings), bad = checks.filter(c => !c.ok)
  const blocked = !setsPerPly(ordered) ? "Chưa có số lượng đặt" : bad.length > 1 ? `${bad.length} lỗi rập` : bad[0]?.title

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
    {header(<div className="ml-auto flex items-center gap-2 max-sm:mt-3 max-sm:grid max-sm:w-full max-sm:grid-cols-2">
      <span role="status" className={`mr-1 flex items-center gap-1.5 max-sm:col-span-2 ${blocked ? "text-bad" : "text-good"}`}>
        {blocked ? <TriangleAlert className="size-4" aria-hidden="true" /> : <Check className="size-4" aria-hidden="true" />}{blocked ?? "Đủ dữ liệu để giác"}
      </span>
      <Button onClick={() => setSaving(true)}>Lưu mẫu cài đặt vải</Button>
      <Button kind="primary" disabled={!!blocked} onClick={() => { location.hash = markerHash(id, { whole }) }}>
        <Play className="size-3.5 fill-current" aria-hidden="true" />Tiếp tục giác
      </Button>
    </div>)}
    <div className="grid flex-1 text-sm md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_372px]">
      <div onDragOver={drag(true)} onDragLeave={drag(false)}
        onDrop={e => { drag(false)(e); const [file] = e.dataTransfer.files; if (file) importFile(file, code, whole) }}
        className={`flex flex-col gap-8 px-4 py-6 md:px-6 *:w-full *:max-w-260 ${dropping ? "bg-accent-soft outline-2 -outline-offset-8 outline-accent outline-dashed" : ""}`}>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <div className="mr-auto"><h1 className="text-[26px] leading-tight">Mã hàng {code}</h1><span className="text-muted">{order.name}</span></div>
          <FilePicker onPick={file => importFile(file, code, whole)} />
        </div>
        <Colors code={code} />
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

/** JSON của đề có cả đơn, rập và khổ vải. Excel và CSV chỉ có số lượng theo màu và cỡ. */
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
    if (id) location.hash = markerHash(id, { whole, step: "order" })
    return
  }
  const rows = await readTable(file).then(toColors).catch(() => [])
  if (!rows.length) return toast(`Không đọc được ${file.name}. File cần cột Màu và các cột ${sizes.join(", ")}.`)
  replaceColors(code, rows, `Đã nhập ${file.name}: ${num(setsPerPly(orderedOf(rows)))} sản phẩm.`)
}
function replaceColors(code: string, rows: ReturnType<typeof toColors>, message: string) {
  const undo = setColors(code, rows)
  toast(message, undo)
}

/* ---------- số lượng đặt ---------- */
const cell = "border-b border-line px-2 py-1.75 font-normal max-sm:px-0.5"
// Lề phải bằng lề của ô nhập cộng lề trong ô, để số ở tiêu đề và hàng tổng thẳng cột với số đang nhập.
const figure = `${cell} pr-5.25 max-sm:pr-1.25`
const label = `${cell} pl-3.25 text-left max-sm:pl-1.25`
const box = "min-h-10 w-full rounded border border-control bg-surface font-semibold"

function Colors({ code }: { code: string }) {
  const rows = useEditor(s => s.colors[code]), many = rows.length > 1, ordered = orderedOf(rows), last = useRef<HTMLInputElement>(null)
  const change = (index: number, next: Partial<(typeof rows)[number]>) => setColors(code, rows.map((row, i) => i === index ? { ...row, ...next } : row))
  function add() {
    setColors(code, [...rows, { name: `Màu ${rows.length + 1}`, amounts: { S: 0, M: 0, L: 0, XL: 0 } }])
    requestAnimationFrame(() => last.current?.select())
  }
  return <section aria-labelledby="order-title">
    <div className="mb-1 flex items-center justify-between gap-4">
      <h2 id="order-title" className="text-[17px]">Đơn hàng</h2>
      <button type="button" onClick={add} className="flex min-h-9 items-center gap-1.5 font-semibold text-accent hover:underline"><Plus className="size-4" aria-hidden="true" />Thêm màu</button>
    </div>
    <table className="w-full text-right max-sm:table-fixed">
      <thead className="text-[13px] text-muted"><tr>
        <th scope="col" className={`${label} max-sm:w-[22%]`}>Màu</th>
        {sizes.map(size => <th key={size} scope="col" className={figure}>
          <span aria-hidden="true" className="mr-1.75 inline-block size-3 rounded-xs border align-[-1px] max-sm:mr-1" style={{ background: sizeColors[size].fill, borderColor: sizeColors[size].line }} />{size}
        </th>)}
        <th scope="col" className={`${cell} pr-0 max-sm:w-13`}>Tổng</th>
        {many && <th className={`${cell} w-11 max-sm:w-7`} />}
      </tr></thead>
      <tbody>{rows.map((row, i) => <tr key={i}>
        <th scope="row" className={`${cell} pl-0 text-left`}>
          <input ref={i === rows.length - 1 ? last : undefined} value={row.name} aria-label={`Tên màu ${i + 1}`} onChange={e => change(i, { name: e.target.value })} className={`${box} max-w-55 px-3 max-sm:px-1`} />
        </th>
        {sizes.map(size => <td key={size} className={cell}>
          <Amount value={row.amounts[size]} label={`${row.name}, cỡ ${size}`} onChange={value => change(i, { amounts: { ...row.amounts, [size]: value } })} />
        </td>)}
        <td className={`${cell} pr-0 font-semibold! ${many ? "text-[15px] max-sm:text-sm" : "text-xl max-sm:text-[17px]"}`}>{num(setsPerPly(row.amounts))}</td>
        {many && <td className={`${cell} pr-0`}>
          <button type="button" aria-label={`Xóa ${row.name}`} onClick={() => replaceColors(code, rows.filter((_, k) => k !== i), `Đã xóa ${row.name}.`)}
            className="inline-grid h-10 w-9 place-items-center rounded text-muted hover:bg-panel hover:text-bad max-sm:w-6"><X className="size-4" aria-hidden="true" /></button>
        </td>}
      </tr>)}</tbody>
      {many && <tfoot className="bg-panel text-[15px] *:*:border-0 *:*:py-3 *:*:font-semibold max-sm:text-sm"><tr>
        <th scope="row" className={label}>Cả đơn</th>
        {sizes.map(size => <td key={size} className={figure}>{num(ordered[size])}</td>)}
        <td className={`${cell} pr-0`}>{num(setsPerPly(ordered))}</td><td />
      </tr></tfoot>}
    </table>
  </section>
}

/** Ô số lượng: gõ tới đâu tổng đổi tới đó, rời ô thì viết lại có dấu chấm hàng nghìn. */
function Amount({ value, label, onChange }: { value: number; label: string; onChange: (value: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  return <input inputMode="numeric" autoComplete="off" aria-label={label} value={draft ?? num(value)}
    onChange={e => { setDraft(e.target.value); onChange(Math.min(999_999, Number(e.target.value.split(",")[0].replace(/\D/g, "")))) }}
    onBlur={() => setDraft(null)} className={`${box} max-w-26 px-3 text-right max-sm:px-0.5`} />
}

/* ---------- rập ---------- */
function Pattern({ order, checks }: { order: DemoOrder; checks: PatternCheck[] }) {
  const [asked, setAsked] = useState(false), bad = checks.filter(c => !c.ok), open = asked || bad.length > 0, { size, kinds, perSet } = kindsOf(order.pieceList)
  return <section aria-labelledby="pattern-title">
    <div className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
      <div><h2 id="pattern-title" className="text-[17px]">Rập</h2><span className="text-[13px] text-muted">Mỗi sản phẩm {perSet} mảnh, hình vẽ cỡ {size}</span></div>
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
          <svg aria-hidden="true" viewBox={`${left} ${top} ${right - left} ${bottom - top}`} className="block h-23 w-full"><path d={outline(points)} fill={pieceTint} /></svg>
          <span className="flex justify-between gap-2"><span>{name}</span><strong>×{quantity}</strong></span>
        </li>
      })}
    </ul>
  </section>
}
