import { useCallback, useEffect, useLayoutEffect, useMemo, useState } from "react"
import {
  ApiError, getOption, getPlan, getPlanOrder, listPlans, type Key, type OptionDetail, type PlanRow, type PlanStatus, type ServerOrder,
} from "../../lib/api"
import type { Ratio } from "../../lib/plan"
import { showPlan, useApprovedPlan, useChosenPlan, type Chosen } from "./chosen"
import { orderOf } from "../../demo/orders"
import { getState, orderName, serverName, useEditor } from "./store"

export { orderName }
export const byEfficiency = (a: PlanRow, b: PlanRow) =>
  (b.efficiency ?? -1) - (a.efficiency ?? -1) || Date.parse(b.created) - Date.parse(a.created)

export function savedRows(all: PlanRow[], code: string, open?: string, serverOrderName?: string) {
  const source = all.find(row => row.plan_id === open)
  const local = orderOf(code)
  const known = serverOrderName ?? getState().work[code]?.serverOrderName ?? source?.order_name
  // Tên được thêm số để phân biệt tệp cục bộ không phải bằng chứng về đơn trên máy chủ.
  if (!known && local && local.stem !== code) return []
  const name = orderName(serverName(code, known ?? undefined))
  return all.filter(row => row.best && row.state !== "queued" && row.state !== "running"
    && (row.order_name ? orderName(row.order_name) === name : row === source)).sort(byEfficiency)
}

type Result<T> = { value: T } | { error: string }
type Load<T> = (signal: AbortSignal) => Promise<T>
export function watchRequest<T>(load: Load<T>, update: (result: Result<T>) => void) {
  const ctrl = new AbortController()
  load(ctrl.signal).then(value => {
    if (!ctrl.signal.aborted) update({ value })
  }, e => {
    if (!ctrl.signal.aborted) update({ error: e instanceof Error ? e.message : "Không tải được kế hoạch." })
  })
  return () => ctrl.abort()
}

// Không để dữ liệu đơn trước lọt vào lần vẽ đầu tiên sau khi đổi đơn.
function useRequest<T>(load: Load<T> | undefined) {
  const [reply, set] = useState<{ load: Load<T>; result: Result<T> }>()
  useEffect(() => load && watchRequest(load, result => set({ load, result })), [load])
  const result = reply && reply.load === load ? reply.result : undefined
  return { loading: !!load && !result, value: result && "value" in result ? result.value : undefined,
    error: result && "error" in result ? result.error : "" }
}

/** Các kế hoạch đã xong của một mã hàng trên máy chủ, hiệu suất cao đứng đầu. */
export function useSavedPlans(code: string): { rows: PlanRow[]; all?: PlanRow[]; loading: boolean; error: string } {
  const open = useEditor(s => s.work[code]?.planId)
  const name = useEditor(s => s.work[code]?.serverOrderName)
  const busy = useEditor(s => s.work[code]?.busy)
  const load = useCallback(async (signal: AbortSignal) => {
    const all = await listPlans(signal)
    return { all, rows: savedRows(all, code, open, name) }
  }, [code, open, name, busy])
  const { value, loading, error } = useRequest(load)
  return { rows: value?.rows ?? [], all: value?.all, loading, error }
}

export function matchesOrder(order: ServerOrder, width: number, ordered: Ratio) {
  const quantities = new Map(order.order.map(r => [r.size, r.quantity]))
  return order.width === width && Object.entries(ordered).every(([s, n]) => (quantities.get(s) ?? 0) === n)
    && order.order.every(r => (ordered[r.size] ?? 0) === r.quantity)
}

type Details = Partial<Record<Key, OptionDetail>>
type RunData = { row: PlanRow; order: ServerOrder; status: PlanStatus; details: Details; errors: Partial<Record<Key, string>> }

// order_key bao gồm khổ, lượng đặt và rập. Chỉ dùng chung đơn, không dùng lại kết quả qua lần tải danh sách mới.
const orders = new Map<string, Promise<ServerOrder>>()
function readOrder(row: PlanRow) {
  const key = row.order_key || row.plan_id
  let request = orders.get(key)
  if (!request) {
    request = getPlanOrder(row.plan_id).catch(e => { orders.delete(key); throw e })
    orders.set(key, request)
  }
  return request
}

// Mỗi đơn trả về độc lập để một phản hồi chậm không chặn các dòng đã sẵn sàng.
export function watchOrders(rows: PlanRow[], update: (key: string, order?: ServerOrder) => void) {
  const stops = rows.map(row => watchRequest(() => readOrder(row), result =>
    update(row.order_key || row.plan_id, "value" in result ? result.value : undefined)))
  return () => stops.forEach(stop => stop())
}

export function useChangeOrders(row: PlanRow, rows: PlanRow[]) {
  const requests = useMemo(() => {
    const unique = new Map<string, PlanRow>()
    for (const other of rows) {
      const key = other.order_key || other.plan_id
      if (key !== (row.order_key || row.plan_id) && other.max_minutes === row.max_minutes && !unique.has(key))
        unique.set(key, other)
    }
    return [...unique.values()]
  }, [row, rows])
  const [reply, set] = useState<{ requests: PlanRow[]; data: Map<string, ServerOrder | undefined> }>()
  useEffect(() => watchOrders(requests, (key, order) => set(prev => ({
    requests, data: new Map(prev?.requests === requests ? prev.data : undefined).set(key, order),
  }))), [requests])
  const data = reply?.requests === requests ? reply.data : new Map<string, ServerOrder | undefined>()
  return { data, loading: data.size < requests.length }
}

async function readRun(row: PlanRow): Promise<RunData> {
  const [status, order] = await Promise.all([getPlan(row.plan_id), readOrder(row)])
  const details: Details = {}, errors: RunData["errors"] = {}
  await Promise.all(status.options.map(async ({ key }) => {
    try {
      const detail = await getOption(row.plan_id, key)
      if (detail.key !== key) throw Error("Máy chủ trả về sai phương án.")
      details[key] = detail
    } catch (e) {
      errors[key] = e instanceof Error ? e.message : "Không tải được phương án."
    }
  }))
  return { row, order, status, details, errors }
}

export function planReader() {
  const runs = new Map<string, Promise<RunData>>()
  return (row: PlanRow) => {
    let request = runs.get(row.plan_id)
    if (!request) {
      request = readRun(row).catch(e => { runs.delete(row.plan_id); throw e })
      runs.set(row.plan_id, request)
    }
    return request
  }
}

export type Selection = {
  rows: PlanRow[]
  all?: PlanRow[]
  picked?: Chosen
  approved?: Chosen
  open?: string
  preferOpen?: boolean
  width: number
  ordered: Ratio
}

export function validOption(status: PlanStatus, key?: Key | null): key is Key {
  return status.options.some(o => o.key === key && o.valid)
}

type SelectionResult = Partial<RunData> & {
  rows: PlanRow[]
  option?: Key
  detail?: OptionDetail
  differs: boolean
  approved: boolean
  missingApproval: boolean
}

export async function resolveCostPlan(input: Selection, read: ReturnType<typeof planReader>, signal?: AbortSignal): Promise<SelectionResult> {
  const { picked, approved, open, width, ordered } = input
  let rows = input.rows
  let missingApproval = !!approved && !(input.all ?? rows).some(r => r.plan_id === approved.planId)
  while (rows.length) {
    signal?.throwIfAborted()
    let row = [picked?.planId, input.preferOpen && open, approved?.planId, open].map(id => rows.find(r => r.plan_id === id)).find(Boolean)
    try {
      if (!row) {
        const seen = new Set<string>()
        for (const candidate of rows) {
          const key = candidate.order_key || candidate.plan_id
          if (seen.has(key)) continue
          seen.add(key)
          signal?.throwIfAborted()
          row = candidate
          if (matchesOrder(await readOrder(candidate), width, ordered)) break
          row = undefined
        }
      }
      row ??= rows[0]
      signal?.throwIfAborted()
      const data = await read(row)
      const { status, details } = data
      const option = [picked?.planId === row.plan_id && picked.option, approved?.planId === row.plan_id && approved.option,
        status.best, status.options.find(o => o.valid)?.key].find((k): k is Key => !!k && validOption(status, k))
      return { rows, ...data, option, detail: option && details[option], differs: !matchesOrder(data.order, width, ordered),
        approved: approved?.planId === row.plan_id && approved.option === option,
        missingApproval }
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 404) || !row) throw e
      if (row.plan_id === approved?.planId) missingApproval = true
      rows = rows.filter(r => r !== row)
    }
  }
  return { rows, differs: false, approved: false, missingApproval }
}

export function useCostPlan(code: string) {
  const list = useSavedPlans(code), { rows, all } = list
  const picked = useChosenPlan(code), approved = useApprovedPlan(code)
  const open = useEditor(s => s.work[code]?.planId)
  const width = useEditor(s => s.settings[code].width), ordered = useEditor(s => s.ordered[code])
  const read = useMemo(planReader, [rows])
  const load = useCallback((signal: AbortSignal) =>
    resolveCostPlan({ rows, all, picked, approved, open, preferOpen: true, width, ordered }, read, signal),
  [rows, all, picked, approved, open, width, ordered, read])
  const result = useRequest(list.loading || list.error ? undefined : load)
  const value = result.value
  const shown = value?.row?.plan_id
  useLayoutEffect(() => showPlan(code, shown), [code, shown])
  const error = list.error || result.error || (value?.row && !value.option ? "Không có phương án hợp lệ."
    : value?.option && value.errors?.[value.option]) || ""
  return { ...value, rows: value?.rows ?? rows, read, loading: list.loading || result.loading, error }
}
export type CostPlan = ReturnType<typeof useCostPlan>

export function useOtherRun(row: PlanRow | undefined, read: CostPlan["read"]) {
  const load = useCallback(() => read(row!), [row, read])
  return useRequest(row ? load : undefined)
}
