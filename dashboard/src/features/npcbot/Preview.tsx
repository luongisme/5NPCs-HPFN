import { useState, type ReactNode } from "react"
import { num } from "../../lib/format"
import {
  buildTrial, changedFields, editTarget, expectedMinutes, goalLine, limits, readLimit, readSettings, revise,
  type Draft, type Edits, type Mode, type Settings, type Trial,
} from "./api"

const modes = { one: "Tất cả 1 chiều", set: "Mỗi bộ 1 chiều", free: "Tự do (xoay 180°)" }
const directions = Object.keys(modes)
const sharedTitle = "Thiết lập chung"
const names = { mode: "Chiều hướng giác", table_len: "Bàn cắt", max_plies: "Số lớp", max_sets: "Số bộ" }
const labels = { table_len: "Chiều dài bàn cắt (m)", max_plies: "Số lớp tối đa trên một bàn trải", max_sets: "Số bộ tối đa trên một sơ đồ" }

function display(settings: Settings, key: keyof Edits) {
  if (key === "mode") return modes[settings.mode]
  const value = settings.limits[key]
  if (value === null) return "Tự động"
  return key === "table_len" ? (value / 1000).toLocaleString("vi-VN", { maximumFractionDigits: 12 }) + " m" : num(value)
}

export function submittedSettings(base: Settings, changed: (keyof Edits)[] = []) {
  const count = (key: "max_sets" | "max_plies", unit: string) => base.limits[key] === null
    ? names[key] + " tự động" : display(base, key) + " " + unit
  const table = base.limits.table_len === null ? "tự động" : display(base, "table_len")
  const values = { table_len: names.table_len + " " + table, max_sets: count("max_sets", "bộ"),
    max_plies: count("max_plies", "lớp"), mode: modes[base.mode] }
  return (Object.keys(values) as (keyof Edits)[]).filter(key => !changed.includes(key)).map(key => values[key]).join(", ")
}

function summary(before: Settings, after: Settings, key: keyof Edits) {
  return display(before, key) + " → " + display(after, key)
}

function Fields({ values, before, sourceMode, oneWay, change }: {
  oneWay?: boolean
  values: Edits, before?: Settings, sourceMode: Mode, change: (values: Edits) => void
}) {
  const next = readSettings(values, sourceMode)
  const changed = before && next ? changedFields(before, next) : []

  function previous(key: keyof Edits) {
    if (!before) return null
    return <span className="block font-normal text-(--fg-muted)">
      Trước đây {display(before, key)}
      {changed.includes(key) && <strong className="ml-2 text-(--primary)">Đã đổi</strong>}
    </span>
  }

  return <div className="mt-3 grid gap-4 sm:grid-cols-2">
    <label>Chiều hướng giác
      {previous("mode")}
      <select value={values.mode} onChange={e => change({ ...values, mode: e.target.value as Edits["mode"] })}>
        {!oneWay && <option value="">Tự động</option>}
        {Object.entries(modes).map(([id, name]) => (!oneWay || id === "one") && <option key={id} value={id}>{name}</option>)}
      </select>
      {!values.mode && <span className="block mt-1 font-normal">{modes[sourceMode]}</span>}
    </label>
    {limits.map(key => {
      const invalid = Number.isNaN(readLimit(key, values[key]))
      return <div key={key} className="min-w-0">
        <label>{labels[key]}
          {previous(key)}
          <input inputMode={key === "table_len" ? "decimal" : "numeric"}
            placeholder={key === "table_len" ? "Tối đa 8" : key === "max_plies" ? "Tối đa 80" : "Tự động"}
            value={values[key]} aria-invalid={invalid}
            onChange={e => change({ ...values, [key]: e.target.value })} />
        </label>
        {invalid && <p role="alert">{key === "table_len" ? "Nhập chiều dài lớn hơn 0, tối đa 8 m."
          : key === "max_plies" ? "Nhập từ 1 đến 80 lớp." : "Nhập từ 1 đến 100 bộ."}</p>}
        {key === "max_sets" && <button className="mt-1 border-0! px-1! text-(--primary)!" aria-label={labels[key] + " tự động"}
          disabled={!values[key]} onClick={() => change({ ...values, [key]: "" })}>Tự động</button>}
      </div>
    })}
  </div>
}

function Editor({ name, title, invalid, children }: {
  name: string, title: ReactNode, invalid: boolean, children: ReactNode
}) {
  const [editing, setEditing] = useState(false)
  const open = editing || invalid
  const action = open ? "Đóng" : "Sửa"
  return <>
    <div className="flex items-center justify-between gap-3">
      {title}
      <button className="min-h-11! min-w-11 shrink-0 border-0! px-1! font-normal! text-(--fg-muted)! hover:underline"
        aria-label={action + " " + name} aria-expanded={open} disabled={invalid}
        onClick={() => setEditing(!open)}>{action}</button>
    </div>
    {open && children}
  </>
}

type Props = {
  draft: Draft
  sourceMode: Mode
  busy: boolean
  error: string
  onChange: (draft: Draft | null) => void
  onRun: (trial: Trial) => void
}

export default function Preview({ draft, sourceMode, busy, error, onChange, onRun }: Props) {
  if (draft.sent) return null
  const { minutes, scenarios, current, base, notes } = draft
  const trial = buildTrial(draft, sourceMode)
  const shared = readSettings(base, sourceMode)
  const changed = shared ? changedFields(current, shared) : []
  const unchanged = shared && submittedSettings(shared, changed)
  function edit(changes: Partial<Draft>) {
    onChange(revise({ ...draft, ...changes }))
  }

  return <section className="rounded-lg border border-(--border) bg-(--surface) p-3! sm:p-5!">
    {draft.goal && <p className="mb-2 font-semibold">{goalLine(draft.goal)}</p>}
    {draft.earlier && <p role="status" className="mb-3 font-semibold wrap-anywhere">
      Đây là đề xuất trước, chưa gồm câu bạn vừa hỏi.
    </p>}
    <fieldset disabled={busy}>
      <Editor name={sharedTitle} invalid={!shared} title={
        <div className="min-w-0">
          <h2 className="sr-only">{sharedTitle}</h2>
          {shared && changed.map(key => <strong className="block text-base" key={key}>
            {names[key]} {summary(current, shared, key)}
          </strong>)}
          {unchanged && <p className="text-sm">Giữ nguyên: {unchanged}</p>}
        </div>
      }>
        <Fields values={base} before={current} sourceMode={sourceMode} oneWay={draft.one_way}
          change={values => onChange(editTarget(draft, "base", values))} />
      </Editor>
      {trial && shared && changedFields(trial.base, shared).length > 0 &&
        <p className="mt-1 text-sm">So với thiết lập hiện tại: {submittedSettings(trial.base)}</p>}
      {notes.filter(n => n.target === "base").map(n => <p className="hint" key={n.field}>{n.text}</p>)}
      {scenarios.map(s => {
        function update(changes: Partial<typeof s>) {
          edit({ scenarios: scenarios.map(item => item.id === s.id ? { ...item, ...changes } : item) })
        }
        const settings = readSettings(s.settings, sourceMode)
        const label = shared && settings ? changedFields(shared, settings)
          .map(key => names[key] + " " + summary(shared, settings, key)).join(", ") || "Giữ nguyên thiết lập" : s.id
        const relaxed = shared && settings && directions.indexOf(settings.mode) > directions.indexOf(shared.mode)
        return <div key={s.id} className="mt-1 border-t border-(--border) pt-1 sm:mt-2 sm:pt-2">
          <Editor name={s.id} invalid={!settings} title={
            <label className="flex! min-h-11 cursor-pointer items-center gap-3">
              <input type="checkbox" className="mt-0! size-5! min-h-0! shrink-0 accent-(--primary)"
                checked={s.enabled} onChange={e => update({ enabled: e.target.checked })} />
              <span className="min-w-0 text-sm">{label}
                {relaxed && <span className="block font-normal text-(--accent)">
                  {s.warning ?? "Chỉ dùng cho vải không có tuyết, không có chiều."}
                </span>}
              </span>
            </label>
          }>
            <Fields values={s.settings} sourceMode={sourceMode} oneWay={draft.one_way}
              change={values => onChange(editTarget(draft, s.id, values))} />
          </Editor>
          {notes.filter(n => n.target === s.id).map(n => <p className="hint" key={n.field}>{n.text}</p>)}
        </div>
      })}
      {error && <p role="alert">{error}</p>}
      <div className="mt-3 grid grid-cols-[auto_1fr] items-end gap-2 border-t border-(--border) pt-3 sm:flex sm:flex-wrap">
        <label>Thời gian mỗi lượt
          <select value={minutes} onChange={e => edit({ minutes: Number(e.target.value) })}>
            {[1, 2, 3, 5].map(m => <option key={m} value={m}>{num(m)} phút</option>)}
          </select>
        </label>
        {trial && <p className="py-2 text-right sm:text-left">{trial.goal
          ? <strong>Nhiều nhất {num(expectedMinutes(trial))} phút, dừng sớm khi đạt</strong>
          : <>Dự kiến <strong>{num(expectedMinutes(trial))} phút</strong></>}</p>}
        <div className="col-span-2 flex justify-end gap-2 sm:ml-auto">
          <button className="shrink-0" onClick={() => onChange(null)}>Bỏ qua</button>
          <button className="primary min-w-0 whitespace-normal" disabled={!trial} onClick={() => trial && onRun(trial)}>
            {draft.earlier ? "Chạy đề xuất trước" : "Chạy thử"}
          </button>
        </div>
      </div>
    </fieldset>
  </section>
}
