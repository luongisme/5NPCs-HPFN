import { useState } from "react"
import { ChevronDown, Trash2 } from "lucide-react"
import { Button, Dialog, Field, NumberField } from "./ui"
import { defaults, fabricOf, lengthLimit, pliesLimit, type Direction, type Fabric, type Settings } from "./layout"
import { addPreset, changesOf, directions, findPreset, prints, samePreset, summarize, type Preset } from "./presets"
import { changeFabric, setPrice, toast } from "./store"
import { money, num, parseBig } from "../../lib/format"

type Props = { settings: Settings; price: number | null; presets: Preset[] }
const select = "min-h-10.5 w-full rounded border border-control bg-surface px-2.5 text-sm font-semibold text-ink"

/** Vải của mã hàng, dùng chung cho mọi sơ đồ của mã. Các mục ít đổi nằm trong Thông số khác. */
export function FabricPanel({ code, settings, price, askPrice, presets, onChange }: Props & {
  code: string
  /** Đặt sẵn con trỏ ở ô giá vải. */
  askPrice: boolean
  onChange: (presets: Preset[], message: string, undo?: () => void) => void
}) {
  const fabric = fabricOf(settings), changes = changesOf(fabric), current = presets.find(p => samePreset(p, { fabric, price }))
  const change = (next: Partial<Fabric>) => changeFabric(code, next)
  function apply(preset: Preset) {
    if (!change(preset.fabric)) return
    setPrice(code, preset.price)
    toast(`Đang dùng mẫu ${preset.title}.`, () => { if (change(fabric)) setPrice(code, price) })
  }
  function remove(preset: Preset) {
    const rest = presets.filter(p => p !== preset)
    onChange(rest, `Đã xóa mẫu ${preset.title}.`, () => onChange(addPreset(rest, preset), `Đã giữ lại mẫu ${preset.title}.`))
  }
  return <aside aria-labelledby="fabric-title" className="flex flex-col gap-5 border-line px-4 py-6 max-md:border-t md:border-l md:px-6">
    <h2 id="fabric-title" className="text-[17px]">Vải</h2>
    {presets.length > 0 && <div className="grid grid-cols-[minmax(0,1fr)_auto] items-end gap-1.5">
      <label className="flex flex-col gap-1 text-[13px] text-muted">Mẫu đã lưu
        <select value={current?.title ?? ""} onChange={e => apply(findPreset(presets, e.target.value)!)} className={select}>
          {!current && <option value="" disabled>Chọn mẫu</option>}
          {presets.map(p => <option key={p.title}>{p.title}</option>)}
        </select>
      </label>
      {current && <button type="button" aria-label={`Xóa mẫu ${current.title}`} onClick={() => remove(current)}
        className="grid h-10.5 w-9 place-items-center rounded text-muted hover:bg-panel hover:text-bad"><Trash2 className="size-4" aria-hidden="true" /></button>}
    </div>}
    <div className="grid grid-cols-2 gap-3">
      <NumberField large label="Khổ vải" unit="cm" min={60} max={320} value={fabric.width / 10} onChange={v => change({ width: v * 10 })} />
      <PriceField price={price} focus={askPrice} onChange={value => setPrice(code, value)} />
    </div>
    <fieldset>
      <legend className="pb-1 text-[13px] text-muted">Chiều vải</legend>
      {directions.map(({ name, note }, i) => <label key={name}
        className="-mt-px grid min-h-14.5 cursor-pointer grid-cols-[70px_minmax(0,1fr)_auto] items-center gap-3 border border-line py-1.5 pr-3.5 pl-2.5 text-muted first-of-type:rounded-t last-of-type:rounded-b has-checked:relative has-checked:border-accent has-checked:bg-accent-soft">
        <svg viewBox="0 0 74 40" aria-hidden="true" className={`h-9.5 w-17.5 fill-none stroke-2 [stroke-linecap:round] [stroke-linejoin:round] ${fabric.direction === i ? "stroke-accent" : "stroke-muted"}`}><path d={arrows[i]} /></svg>
        <span className="text-[12.5px] leading-snug"><strong className="text-sm text-ink">{name}</strong><br />{note}</span>
        <input type="radio" name="fabric-direction" className="size-4.5" checked={fabric.direction === i} onChange={() => change({ direction: i as Direction })} />
      </label>)}
    </fieldset>
    <details className="group border-t border-line pt-3">
      <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between gap-3 [&::-webkit-details-marker]:hidden">
        <span><strong>Thông số khác</strong><br /><span className="text-[13px] text-muted">{changes.length ? `Đã đổi ${changes.join(", ")}` : "Đang theo mặc định"}</span></span>
        <ChevronDown className="size-4 shrink-0 group-open:rotate-180" aria-hidden="true" />
      </summary>
      <strong className="mt-4 mb-2.5 block text-[13px]">Giới hạn khi cắt</strong>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Dài sơ đồ tối đa" unit="m" min={1} max={lengthLimit / 1000} step={0.1} value={fabric.maxLength / 1000} onChange={v => change({ maxLength: Math.round(v * 1000) })} />
        <NumberField label="Số lớp mỗi bàn" unit="lớp" min={1} max={pliesLimit} value={fabric.maxPlies} onChange={v => change({ maxPlies: Math.round(v) })} />
      </div>
      <strong className="mt-4 mb-2.5 block text-[13px]">Tính chất vải</strong>
      <div className="grid grid-cols-2 gap-3">
        <NumberField label="Độ co dọc" unit="%" max={20} step={0.1} value={fabric.shrinkX} onChange={shrinkX => change({ shrinkX })} />
        <NumberField label="Độ co ngang" unit="%" max={20} step={0.1} value={fabric.shrinkY} onChange={shrinkY => change({ shrinkY })} />
        <label className="flex flex-col gap-1 text-xs text-muted">Hoa văn
          <select value={fabric.print} onChange={e => change({ print: +e.target.value })} className="min-h-8.5 w-full rounded border border-control bg-surface px-1.5 text-[13px] font-semibold text-ink">
            {prints.map((name, i) => <option key={name} value={i}>{name}</option>)}
          </select>
        </label>
      </div>
      {changes.length > 0 && <button type="button" className="mt-2 min-h-9 font-semibold text-accent hover:underline"
        onClick={() => change({ ...fabricOf(defaults), width: fabric.width, direction: fabric.direction })}>Về mặc định</button>}
    </details>
  </aside>
}

/** Mũi tên trái phải của ba kiểu chiều vải, mỗi nhóm hai mũi tên là một sản phẩm. */
const arrows = [
  "M6 10h26l-5-4M32 10l-5 4M68 20H42l5-4M42 20l5 4M6 30h26l-5-4M32 30l-5 4",
  "M6 10h26l-5-4M32 10l-5 4M6 22h26l-5-4M32 22l-5 4M68 18H42l5-4M42 18l5 4M68 30H42l5-4M42 30l5 4",
  "M6 10h26l-5-4M32 10l-5 4M42 20h26l-5-4M68 20l-5 4M6 30h26l-5-4M32 30l-5 4",
]

function PriceField({ price, focus, onChange }: { price: number | null; focus: boolean; onChange: (price: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null), wrong = !!draft?.trim() && parseBig(draft) === null
  const commit = () => { if (draft !== null && !wrong) { onChange(parseBig(draft)); setDraft(null) } }
  return <Field large label="Giá vải" unit="đ/m">
    <input inputMode="numeric" autoComplete="off" autoFocus={focus} placeholder="Chưa nhập" aria-invalid={wrong} title={wrong ? "Giá vải phải là số lớn hơn 0" : undefined}
      value={draft ?? (price ? num(price) : "")} onChange={e => setDraft(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === "Enter") commit() }}
      className="w-full min-w-0 font-semibold outline-none placeholder:text-[13px] placeholder:font-normal" />
  </Field>
}

export function SavePreset({ settings, price, presets, onSave, onClose }: Props & {
  onSave: (preset: Preset, replaced: boolean) => void
  onClose: () => void
}) {
  const fabric = fabricOf(settings), summary = summarize(fabric)
  const [title, setTitle] = useState(() => presets.find(p => samePreset(p, { fabric, price }))?.title ?? summary)
  const submit = () => { if (title.trim()) { onSave({ title: title.trim(), fabric, price }, !!findPreset(presets, title)); onClose() } }
  return <Dialog title="Lưu mẫu cài đặt vải" onClose={onClose} actions={<>
    <Button onClick={onClose}>Hủy</Button>
    <Button kind="primary" disabled={!title.trim()} onClick={submit}>{findPreset(presets, title) ? "Cập nhật mẫu" : "Lưu mẫu"}</Button>
  </>}>
    <Field label="Tên mẫu">
      <input autoFocus maxLength={60} autoComplete="off" value={title} onFocus={e => e.target.select()} onChange={e => setTitle(e.target.value)}
        onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); submit() } }} className="w-full font-semibold outline-none" />
    </Field>
    <p className="text-muted">{[summary, ...(price ? [`${money(price)}/m`] : []), ...changesOf(fabric)].join(", ")}.</p>
  </Dialog>
}
