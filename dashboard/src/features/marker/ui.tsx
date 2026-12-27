import { useEffect, useRef, useState, type ComponentProps, type ReactNode } from "react"
import { ChevronDown, ChevronUp, CircleCheck, TriangleAlert } from "lucide-react"

const buttonBase = "inline-flex items-center justify-center gap-2 rounded border font-semibold whitespace-nowrap "
  + "disabled:cursor-not-allowed disabled:border-line disabled:bg-panel disabled:text-muted"
const buttonKinds = {
  plain: "min-h-9 border-control bg-surface px-3.5 enabled:hover:border-muted enabled:hover:bg-panel",
  primary: "min-h-9 border-accent bg-accent px-3.5 text-on-accent enabled:hover:bg-accent-strong",
  small: "min-h-7 border-control bg-surface px-2 text-xs enabled:hover:border-muted enabled:hover:bg-panel",
  icon: "size-9 border-control bg-surface enabled:hover:border-muted enabled:hover:bg-panel",
}
export const primaryLink = buttonBase + " " + buttonKinds.primary + " hover:bg-accent-strong"

export function Button({ kind = "plain", className = "", ...props }: ComponentProps<"button"> & { kind?: keyof typeof buttonKinds }) {
  return <button type="button" className={`${buttonBase} ${buttonKinds[kind]} ${className}`} {...props} />
}

/** Nhãn, khung nhập và đơn vị. `large` dùng cho vài ô chính của một trang. */
export function Field({ label, unit, large, children, swatch }: { label: string; unit?: string; large?: boolean; swatch?: { fill: string; line: string }; children: ReactNode }) {
  return <label className={`flex min-w-0 flex-col gap-1 text-muted ${large ? "text-[13px]" : "text-xs"}`}>
    <span>{swatch && <i aria-hidden="true" className="mr-2 inline-block size-3 rounded-xs border align-middle" style={{ background: swatch.fill, borderColor: swatch.line }} />}{label}</span>
    <span className={`flex items-center gap-1 rounded border border-control bg-surface text-ink focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent has-[[aria-invalid=true]]:border-bad
      ${large ? "min-h-11 px-3 text-xl" : "min-h-8.5 px-2 text-[13px]"}`}>
      {children}
      {unit && <span className={`shrink-0 whitespace-nowrap text-muted ${large ? "text-[13px]" : "text-xs"}`}>{unit}</span>}
    </span>
  </label>
}

type NumberFieldProps = {
  label: string
  unit: string
  value: number | null
  min?: number
  max?: number
  step?: number
  large?: boolean
  live?: boolean
  placeholder?: string
  onClear?: () => void
  onCap?: () => void
  onChange: (value: number) => void
}
export function liveNumber(text: string, min: number, max: number) {
  const value = Number(text.replace(",", "."))
  if (!/^(?:\d+|\d*[.,]\d+)$/.test(text) || !Number.isFinite(value) || value < min) return null
  return Math.min(value, max)
}

/** Ô thập phân giữ nguyên dấu phẩy và vị trí con trỏ đến khi rời ô. */
export function NumberField({ label, unit, value, min = 0, max = Infinity, step = 1, large, live = unit === "giây",
  placeholder, onClear, onCap, onChange }: NumberFieldProps) {
  const [draft, setDraft] = useState<string | null>(null)
  const before = useRef(value)
  const capped = useRef(false)
  const upper = Number.isFinite(max) ? max : undefined
  const commit = () => {
    if (draft === null) return
    const text = draft.trim(), next = liveNumber(text, 0, max)
    if (onClear && (!text || next === 0)) onClear()
    else if (next !== null) onChange(Math.max(min, next))
    else if (live && capped.current) {
      if (before.current == null) onClear?.()
      else onChange(before.current)
    }
    capped.current = false
    setDraft(null)
  }
  function type(text: string) {
    setDraft(text)
    if (!live) return
    // Khi thay cả số, giữ giá trị trước đó. Mức trần chỉ tạm áp dụng trong khi gõ.
    if (draft == null || !capped.current && !text.startsWith(draft)) before.current = value
    const next = liveNumber(text, min, Infinity)
    if (next == null) return
    capped.current = next > max
    if (capped.current) onCap?.()
    onChange(Math.min(next, max))
  }
  function move(delta: number) {
    const current = liveNumber(draft?.trim() ?? "", 0, Infinity) ?? value ?? 0
    capped.current = false
    if (current >= max && delta > 0) onCap?.()
    const next = Math.min(max, Math.max(min, +(current + delta * step).toFixed(6)))
    setDraft(null)
    onChange(next)
  }
  const field = <Field label={label} unit={unit} large={large}>
    <input type="text" inputMode={step < 1 ? "decimal" : "numeric"}
      role="spinbutton" aria-valuemin={min} aria-valuemax={upper} aria-valuenow={value ?? undefined}
      className="w-full min-w-0 font-semibold outline-none" min={min} max={upper} step={step} placeholder={placeholder}
      aria-invalid={value == null && !onClear || undefined} value={draft ?? value ?? ""} onChange={e => type(e.target.value)} onBlur={commit}
      onKeyDown={e => {
        if (e.key === "Enter") commit()
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
          e.preventDefault()
          move(e.key === "ArrowUp" ? 1 : -1)
        }
      }} />
  </Field>
  if (!live) return field
  return <div className="live-number relative min-w-0">
    {field}
    <div className={`number-arrows absolute right-px bottom-px grid w-6 ${large ? "h-10" : "h-8"}`}>
      {([ChevronUp, ChevronDown] as const).map((Icon, i) => <button type="button" key={i} tabIndex={-1}
        title={(i ? "Giảm " : "Tăng ") + label.toLowerCase()} className="grid place-items-center text-muted hover:bg-panel"
        onMouseDown={e => e.preventDefault()} onClick={() => move(i ? -1 : 1)}>
        <Icon className="size-3.5" aria-hidden="true" />
      </button>)}
    </div>
  </div>
}

export function Choices<T extends string | number>({ label, value, options, onChange }: {
  label: string
  value: T
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return <fieldset>
    <legend className="pb-1 text-xs text-muted">{label}</legend>
    <div className="flex flex-wrap gap-x-4 gap-y-1">
      {options.map(([key, text]) => <label key={key} className="inline-flex min-h-7.5 items-center gap-1.5">
        <input type="radio" className="size-4" name={label} checked={key === value} onChange={() => onChange(key)} />{text}
      </label>)}
    </div>
  </fieldset>
}

export function Row({ label, children }: { label: string; children: ReactNode }) {
  return <div className="flex justify-between gap-3 border-b border-line py-1.75">
    <span className="text-muted">{label}</span><span className="text-right font-semibold">{children}</span>
  </div>
}

const notices = {
  good: ["bg-good-soft text-good", CircleCheck],
  warn: ["bg-warn-soft text-warn", TriangleAlert],
  bad: ["bg-bad-soft text-bad", TriangleAlert],
} as const
export function Notice({ kind, title, children }: { kind: keyof typeof notices; title: string; children: ReactNode }) {
  const [tone, Icon] = notices[kind]
  return <div className={`flex gap-2 rounded px-3 py-2.5 ${tone}`}>
    <Icon className="size-4.5 shrink-0" aria-hidden="true" />
    <div><strong>{title}</strong><br />{children}</div>
  </div>
}

export function Tabs<T extends string>({ value, tabs, onChange }: {
  value: T
  tabs: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}) {
  return <div role="tablist" className="-mx-4 flex border-b border-line px-2">
    {tabs.map(([key, text]) => <button key={key} type="button" role="tab" aria-selected={key === value} onClick={() => onChange(key)}
      className="min-h-10.5 flex-1 border-b-3 border-transparent text-muted aria-selected:border-accent aria-selected:font-semibold aria-selected:text-ink">
      {text}
    </button>)}
  </div>
}

export function Dialog({ title, wide, actions, onClose, children }: {
  title: string
  wide?: boolean
  /** Mặc định là một nút Đóng. */
  actions?: ReactNode
  onClose: () => void
  children: ReactNode
}) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => { ref.current?.showModal() }, [])
  return <dialog ref={ref} onClose={onClose} aria-label={title}
    className={`m-auto rounded-md border border-line p-5 text-ink backdrop:bg-ink/45 ${wide ? "w-[min(680px,94vw)]" : "w-[min(520px,92vw)]"}`}>
    <div className="flex flex-col gap-3.5">
      <h2 className="text-base">{title}</h2>
      {children}
      <div className="flex justify-end gap-2">{actions ?? <Button kind="primary" onClick={onClose}>Đóng</Button>}</div>
    </div>
  </dialog>
}
