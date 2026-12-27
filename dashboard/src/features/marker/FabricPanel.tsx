import { useState } from "react"
import { Trash2 } from "lucide-react"
import { Button, Dialog, Field, NumberField } from "./ui"
import { capLimit, fabricOf, lengthLimit, pliesLimit, type Direction, type Fabric, type Settings } from "./layout"
import { addPreset, changesOf, directions, findPreset, samePreset, summarize, type Preset } from "./presets"
import { useSavedPlans } from "./savedPlans"
import { changeFabric, setLimits, setPrice, toast, useEditor } from "./store"
import { money, num, parseBig } from "../../lib/format"

import { orderOf } from "../../demo/orders"
import type { Limits } from "../../lib/api"

type Props = { settings: Settings; price: number | null; presets: Preset[] }
const select = "min-h-10.5 w-full rounded border border-control bg-surface px-2.5 text-sm font-semibold text-ink"

/** Vải của mã hàng, dùng chung cho mọi sơ đồ của mã. */
export function FabricPanel({ code, settings, price, askPrice, presets, onChange }: Props & {
  code: string
  /** Đặt sẵn con trỏ ở ô giá vải. */
  askPrice: boolean
  onChange: (presets: Preset[], message: string, undo?: () => void) => void
}) {
  const width = orderOf(code).width
  const fabric = fabricOf(settings), current = presets.find(p => samePreset(p, { fabric, price }))
  const change = (next: Partial<Fabric>) => changeFabric(code, next)
  function apply(preset: Preset) {
    const { maxLength, maxPlies } = preset.fabric
    if (!change({ ...preset.fabric, maxLength: Math.min(maxLength, lengthLimit), maxPlies: Math.min(maxPlies, pliesLimit) })) return
    setPrice(code, preset.price)
    toast(`Đang dùng mẫu ${preset.title}.`, () => { if (change(fabric)) setPrice(code, price) })
  }
  function remove(preset: Preset) {
    const rest = presets.filter(p => p !== preset)
    onChange(rest, `Đã xóa mẫu ${preset.title}.`, () => onChange(addPreset(rest, preset), `Đã giữ lại mẫu ${preset.title}.`))
  }
  return <aside aria-labelledby="fabric-title" className="page-card flex flex-col gap-5">
    <h2 id="fabric-title" className="text-[15px]">Vải</h2>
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
    <div className="grid grid-cols-[repeat(auto-fit,minmax(130px,1fr))] gap-3">
      <NumberField live large label="Khổ vải" unit="cm" min={50} max={500} step={0.1} value={fabric.width ? fabric.width / 10 : null} onChange={v => change({ width: v * 10 })} />
      <PriceField price={price} focus={askPrice} onChange={value => setPrice(code, value)} />
    </div>
    {!fabric.width && <p role="alert" className="text-bad">File không có khổ vải, hãy nhập</p>}
    {!!width && fabric.width !== width && <Button onClick={() => change({ width })}>Theo file: {num(width / 10, width % 10 ? 1 : 0)} cm</Button>}
    <LimitFields code={code} />
    <fieldset>
      <legend className="pb-1 text-[13px] text-muted">Chiều vải</legend>
      {directions.map(({ name, note }, i) => <label key={name}
        className="-mt-px grid min-h-14.5 cursor-pointer grid-cols-[70px_minmax(0,1fr)_auto] items-center gap-3 border border-line py-1.5 pr-3.5 pl-2.5 text-muted first-of-type:rounded-t last-of-type:rounded-b has-checked:relative has-checked:border-accent has-checked:bg-accent-soft">
        <svg viewBox="0 0 74 40" aria-hidden="true" className={`h-9.5 w-17.5 fill-none stroke-2 [stroke-linecap:round] [stroke-linejoin:round] ${fabric.direction === i ? "stroke-accent" : "stroke-muted"}`}><path d={arrows[i]} /></svg>
        <span className="text-[12.5px] leading-snug"><strong className="text-sm text-ink">{name}</strong><br />{note}</span>
        <input type="radio" name="fabric-direction" className="size-4.5" checked={fabric.direction === i} onChange={() => change({ direction: i as Direction })} />
      </label>)}
    </fieldset>
  </aside>
}

function LimitFields({ code }: { code: string }) {
  const limits = useEditor(s => s.limits[code])
  const open = useEditor(s => s.work[code].detail?.proposed ?? s.work[code].status?.proposed)
  const saved = useSavedPlans(code)
  const proposed = open ?? saved.rows[0]?.proposed
  const fields: [keyof Limits, string, string][] = [
    ["max_plies", "Số lớp mỗi bàn", "lớp"], ["table_len", "Dài bàn tối đa", "m"], ["max_sets", "Bộ tối đa / sơ đồ", "bộ"],
  ]
  return <fieldset className="grid gap-2">
    <legend className="mb-2 font-semibold">Giới hạn khi cắt</legend>
    <p className="text-muted">Tối đa {pliesLimit} lớp và bàn dài {lengthLimit / 1000} m.</p>
    {fields.map(([key, label, unit]) => {
      const factor = key === "table_len" ? 1000 : 1
      const limit = limits[key], cap = capLimit(key, null), suggestion = proposed?.[key]
      const apply = (value: number | null) => setLimits(code, { [key]: capLimit(key, value) })
      return <div key={key} className="grid min-w-0 gap-1">
        <NumberField live label={label} unit={unit} min={1 / factor} step={1 / factor} max={cap == null ? undefined : cap / factor}
          placeholder="Máy đề xuất" value={limit == null ? null : limit / factor}
          onChange={n => apply(Math.round(n * factor))} onClear={() => apply(null)}
          onCap={() => { if (cap != null) toast(`${label}: nhiều nhất ${cap / factor} ${unit}.`) }} />
        <div className="flex items-center justify-between gap-2 text-xs text-muted">
          {suggestion != null ? <>
            <span>Máy đề xuất {(suggestion / factor).toLocaleString("vi-VN")} {unit}</span>
            {limit !== suggestion && <Button kind="small" className="text-accent" onClick={() => apply(suggestion)}>Dùng</Button>}
          </> : !open && saved.loading ? "Đang tải…" : !open && saved.error ? saved.error : "Có sau lần chạy đầu"}
        </div>
      </div>
    })}
  </fieldset>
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
      value={draft ?? (price ? num(price) : "")} onChange={e => {
        const text = e.target.value, next = parseBig(text)
        setDraft(text)
        if (next != null && !/[.,]$/.test(text)) onChange(next)
      }} onBlur={commit} onKeyDown={e => {
        if (e.key === "Enter") commit()
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault()
          onChange(Math.max(1, (price ?? 0) + (e.key === "ArrowUp" ? 1 : -1)))
          setDraft(null)
        }
      }}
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
