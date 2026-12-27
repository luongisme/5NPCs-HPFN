import { useMemo, useSyncExternalStore } from "react"
import { makePiece, type DemoOrder } from "../../demo/orders"
import type { OptionDetail, ServerOrder } from "../../lib/api"
import { assumptions, calculate, scenarios, type Inputs } from "./costModel"
import { num } from "./format"
import { orderName, serverName, useEditor } from "./store"

type CostInputs = { inputs: Inputs; trialPrice?: number; fob: boolean }
const values = new Map<string, CostInputs>()
const listeners = new Set<() => void>()
function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}

const costKey = (code: string) => orderName(serverName(code))
export function setCostInputs(code: string, value: CostInputs) {
  values.set(costKey(code), value)
  listeners.forEach(fn => fn())
}

type Actual = { meters: number; price: number; good: number }
const actuals = new Map<string, Actual>()

export function useActual(planId?: string, option?: string) {
  const key = planId + "/" + option
  const read = () => actuals.get(key)
  const actual = useSyncExternalStore(subscribe, read, read)
  function setActual(value?: Actual) {
    if (!planId || !option) return
    if (value) actuals.set(key, value)
    else actuals.delete(key)
    listeners.forEach(fn => fn())
  }
  return { key, actual, setActual }
}

function planOrder(code: string, order: ServerOrder): DemoOrder {
  const ordered = Object.fromEntries(order.order.map(r => [r.size, r.quantity]))
  const pieceList = order.pieces.map(piece => makePiece(code, piece))
  return { code, name: code, stem: code, sample: false, width: order.width, ordered, sizes: Object.keys(ordered),
    source: order.pieces, importedEstimates: [], base: { W: order.width, order: ordered, pieces: order.pieces },
    pieceList, pieces: new Map(pieceList.map(p => [p.key, p])), pieceNames: [...new Set(pieceList.map(p => p.name))] }
}

export const compactMoney = (v: number) => Math.abs(v) < 1000 ? num(v) + " đ" : Math.abs(v) < 1e6
  ? num(v / 1000, 1) + " nghìn đ" : num(v / 1e6, 1) + " triệu đ"

export function useCosts(code: string, order?: ServerOrder, detail?: OptionDetail) {
  const name = useEditor(() => costKey(code))
  const read = () => values.get(name)
  const settings = useEditor(s => s.settings[code]), price = useEditor(s => s.prices[code])
  const current = useSyncExternalStore(subscribe, read, read) ?? { inputs: assumptions(settings), fob: true }
  const { inputs, trialPrice, fob } = current
  const update = (patch: Partial<CostInputs>) => setCostInputs(code, { ...(read() ?? current), ...patch })
  const qty = order?.order.reduce((total, r) => total + r.quantity, 0) ?? 0
  const plan = useMemo(() => order && detail ? scenarios(planOrder(code, order), detail) : null, [code, order, detail])
  const unitPrice = trialPrice ?? (price ? price / inputs.rate : inputs.quotePrice)
  const chosen = calculate(plan, qty, inputs, unitPrice, fob)
  const share = fob ? 1 : inputs.share / 100
  const threshold = chosen && chosen.gain > 0 && chosen.fabric && share ? chosen.gain / (chosen.fabric * share) : null
  return { settings, inputs, fob, update, qty, plan, unitPrice, chosen, share, threshold }
}
