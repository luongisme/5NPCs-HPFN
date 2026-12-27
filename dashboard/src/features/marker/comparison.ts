import { useEffect, useRef, useState } from "react"
import { getOption, listPlans, type Limits, type OptionDetail, type PlanRow } from "../../lib/api"
import { orderOf, sameOrderFile } from "../../demo/orders"
import { cm, num, percent } from "./format"
import { setsPerPly } from "./layout"
import { directions } from "./presets"
import { useLog, type Run } from "./runLog"
import { modes, runName, useEditor } from "./store"
import { byEfficiency, orderName } from "./savedPlans"

export type Entry = {
  id: string
  at: number
  code: string
  plan?: PlanRow
  detail?: OptionDetail
  run?: Run
  direction: number
  width?: number
  efficiency?: number | null
  /** Của kế hoạch thì máy chủ đếm từ lúc gửi, gồm cả lúc xếp hàng. */
  seconds?: number
  limits: Limits
}

export function entries(runs: Run[], plans: PlanRow[], options: Record<string, OptionDetail> = {}) {
  const all: Entry[] = runs.map(run => ({ run, id: run.id, at: run.at, code: run.code, direction: run.settings.direction,
    width: run.width, efficiency: run.kind === "draft" && !run.length ? undefined : run.efficiency, seconds: run.seconds, limits: run.limits }))
  for (const plan of plans) {
    const current = options[plan.plan_id]
    const detail = current?.key === plan.best ? current : undefined
    all.push({ plan, detail, id: plan.plan_id, at: Date.parse(plan.created), code: plan.order_name || plan.order_key,
      direction: modes.indexOf(plan.mode), width: detail?.width, efficiency: plan.efficiency, seconds: plan.elapsed_s, limits: plan.limits })
  }
  return all.sort((a, b) => b.at - a.at)
}

// Mở một kế hoạch cũng ghi lại từng sơ đồ của nó. Các bản đó để so sánh, không phải lần chạy mới.
export const isRun = (r: Entry) => r.run?.kind !== "plan"
export const comparable = (r: Entry) => r.plan ? !!r.plan.best : r.run?.kind !== "draft"

export function useEntries(compare = false) {
  const completed = useEditor(s => s.work[s.code].busy ? undefined : s.work[s.code].detail)
  const fetched = useRef(new Map<string, string>())
  const runs = useLog()
  const [plans, setPlans] = useState<PlanRow[]>([]), [error, setError] = useState("")
  const [options, setOptions] = useState<Record<string, OptionDetail>>({})
  const [limit, setLimit] = useState(100)
  const all = entries(runs, plans, options)
  const code = useEditor(s => s.code)
  const open = useEditor(s => s.work[s.code].planId)
  const pair = compare ? initialPair(all.filter(comparable), open, code) : undefined
  const preferred = pair?.other?.plan?.plan_id, shown = pair?.chosen?.plan?.plan_id
  useEffect(() => {
    const ctrl = new AbortController(), { signal } = ctrl
    let timer: ReturnType<typeof setTimeout>
    async function refresh() {
      try {
        const rows = await listPlans(signal)
        if (signal.aborted) return
        setPlans(rows)
        setError("")
        if (rows.some(r => r.state === "running" || r.state === "queued")) timer = setTimeout(refresh, 5000)
      } catch (e) { if (!signal.aborted && e instanceof Error) setError(e.message) }
    }
    void refresh()
    return () => { ctrl.abort(); clearTimeout(timer) }
  }, [completed])
  useEffect(() => {
    const ctrl = new AbortController(), { signal } = ctrl
    // Không tải lại hình của kế hoạch đã xong mỗi khi một kế hoạch khác cập nhật.
    const queue = (compare ? plans.filter(p => p.best) : plans)
      .filter((p, index) => p.best && (index < limit || p.plan_id === preferred || p.plan_id === shown) && fetched.current.get(p.plan_id) !== JSON.stringify(p))
    async function load() {
      for (let row = queue.shift(); row && !signal.aborted; row = queue.shift()) {
        const id = row.plan_id
        const detail = await getOption(id, row.best!, signal).catch(() => undefined)
        if (signal.aborted) return
        if (detail?.key === row.best) {
          fetched.current.set(id, JSON.stringify(row))
          setOptions(prev => ({ ...prev, [id]: detail }))
        } else {
          fetched.current.delete(id)
          setOptions(prev => {
            const { [id]: _, ...rest } = prev
            return rest
          })
        }
      }
    }
    for (let i = 0; i < 4; i++) void load()
    return () => ctrl.abort()
  }, [plans, limit, compare, preferred, shown])
  return { all: compare ? all : all.filter(isRun), error, limit, more: () => setLimit(n => n + 100) }
}

export const duration = (n?: number) => n == null ? "–" : [Math.floor(Math.round(n) / 60), Math.round(n) % 60].map(v => String(v).padStart(2, "0")).join(":")
export const direction = (e: Entry) => directions[e.direction]?.name ?? "–"
export const width = (e: Entry) => e.width ? cm(e.width, e.width % 10 ? 1 : 0) + " cm" : "–"

export function runLabel(e: Entry) {
  const title = e.run ? e.run.name + " · " + runName(e.run) : "Kế hoạch · " + e.code
  return [title, direction(e), "khổ " + width(e), e.efficiency == null ? "–" : percent(e.efficiency), duration(e.seconds) + (e.plan ? " (gồm lúc chờ)" : "")].join(" · ")
}

function sameOrder(a: Entry, b: Entry) {
  if (a.plan && b.plan) return !!a.plan.order_key && a.plan.order_key === b.plan.order_key
  if (a.run?.orderIdentity && b.run?.orderIdentity) {
    return sameOrderFile(a.run.orderIdentity, a.run.base, b.run.orderIdentity, b.run.base)
  }
  return false
}

export function initialPair(rows: Entry[], id?: string, code?: string) {
  const order = code && orderOf(code)
  const candidates = !code ? rows : rows.filter(r => r.run?.orderIdentity && order
    ? sameOrderFile(order, order.base, r.run.orderIdentity, r.run.base)
    : !!r.plan && orderName(r.code) === orderName(code))
  const chosen = candidates.find(r => r.id === id) ?? candidates.find(isRun) ?? candidates[0]
  if (!chosen) return { chosen: undefined, other: undefined }
  const alike = candidates.filter(r => r !== chosen && sameOrder(r, chosen))
  if (chosen.plan) {
    const runs = candidates.filter(r => r !== chosen && r.plan && orderName(r.code) === orderName(chosen.code))
      .sort((a, b) => byEfficiency(a.plan!, b.plan!))
    const other = runs.find(r => r.plan?.max_minutes === chosen.plan?.max_minutes) ?? runs[0]
      ?? candidates.find(r => r.run && isRun(r) && r.code === chosen.code)
    return { chosen, other }
  }
  const other = alike.find(r => r.direction !== chosen.direction) ?? alike.find(r => r.run?.name === chosen.run?.name)
    ?? alike[0] ?? candidates.find(r => r !== chosen && r.code === chosen.code && !r.run?.orderIdentity)
  return { chosen, other }
}

const plies = (r: Run) => r.spreads.reduce((a, b) => a + b, 0)
const ratio = (r: Run) => JSON.stringify(Object.entries(r.ratio).sort())
const signed = (value: number, digits: number, unit: string) => {
  const text = num(Math.abs(value), digits)
  return text === num(0, digits) ? "0" : (value > 0 ? "+" : "−") + text + unit
}

export function comparison(a: Entry, b?: Entry) {
  const rows: string[][] = []
  const same = !b || sameOrder(a, b)
  function metric(label: string, read: (entry: Entry) => number | undefined | null, digits = 0, unit = "") {
    const before = b && read(b), after = read(a)
    const format = (v?: number | null) => v == null ? "–" : unit === " giây" ? duration(v) : num(v, digits) + unit
    rows.push([label, format(before), format(after), before == null || after == null || label === "Tổng vải trải" && !same ? "–" :
      signed(after - before, digits, unit === " %" ? " điểm" : unit)])
  }
  metric("Hiệu suất", r => r.efficiency, 2, " %")
  const mixed = b && !!a.plan !== !!b.plan
  if (a.plan || mixed) {
    rows.push(["Chiều vải", b && !mixed ? direction(b) : "–", mixed ? "–" : direction(a), "–"])
    metric("Khổ vải", r => !mixed && r.width ? r.width / 10 : undefined, 1, " cm")
    metric("Dài bàn tối đa", r => !mixed && r.limits.table_len ? r.limits.table_len / 1000 : undefined, 3, " m")
    metric("Lớp mỗi bàn", r => mixed ? null : r.limits.max_plies)
    metric("Bộ tối đa", r => mixed ? null : r.limits.max_sets)
    metric("Sơ đồ", r => mixed ? null : r.plan?.markers)
    metric("Bàn trải", r => mixed ? null : r.plan?.spreads)
    metric("Thời gian (gồm lúc chờ)", r => mixed ? null : r.seconds, 0, " giây")
  }
  if (a.run || mixed) {
    metric("Dài sơ đồ", r => !mixed && r.run ? r.run.length / 1000 : null, 3, " m")
    metric("Mỗi sản phẩm", r => !mixed && r.run && setsPerPly(r.run.ratio) ? r.run.length / 1000 / setsPerPly(r.run.ratio) : null, 3, " m")
  }
  const equal = a.run && b?.run && ratio(a.run) === ratio(b.run) && plies(a.run) > 0 && plies(a.run) === plies(b.run)
  metric("Tổng vải trải", r => mixed ? null : equal && r.run ? plies(r.run) * r.run.length / 1000 : r.plan?.total_m, 3, " m")
  return rows
}
