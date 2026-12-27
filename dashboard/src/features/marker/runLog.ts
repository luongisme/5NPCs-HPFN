import { useSyncExternalStore } from "react"
import { getOption, type Key, type Limits, type Marker as ServerMarker, type OptionDetail } from "../../lib/api"
import type { Order, OrderPiece, Ratio } from "../../lib/plan"
import { makePiece, type OrderIdentity } from "../../demo/orders"
import type { Item, Settings } from "./layout"

export type Run = {
  id: string
  layout: string
  owner?: string
  resume?: boolean
  orderIdentity?: OrderIdentity
  at: number
  kind: "auto" | "plan" | "hand" | "draft"
  code: string
  orderName: string
  serverOrderName?: string
  approved?: boolean
  name: string
  number: number
  planId?: string
  option?: Key
  markerId: number
  fingerprint?: string
  ratio: Ratio
  seconds?: number
  spreads: number[]
  length: number
  efficiency: number
  width: number
  settings: Settings
  limits: Limits
  signature: string
  ordered: Ratio
  base: Order
  estimates: OrderPiece[]
  items: Item[]
}

export const newId = () => crypto.getRandomValues(new Uint32Array(4)).join("-")
export const fingerprint = (m: ServerMarker) => JSON.stringify([
  m.ratio.map(r => [r.size, r.sets]).sort(), m.spreads,
  m.placements.map(p => [p.set_id, p.size, p.piece_id, p.copy, p.angle, p.tx, p.ty, p.locked]).sort(),
])

export function matches(run: Run, detail: OptionDetail) {
  const marker = detail.markers.find(m => m.marker_id === run.markerId)
  return !!marker && detail.key === run.option && fingerprint(marker) === run.fingerprint
}

export async function currentOption(run: Run, signal?: AbortSignal) {
  if (!run.planId || !run.option || !run.fingerprint) return
  try {
    return await checkedOption(run, signal)
  } catch { /* Không xác nhận được phiên bản thì chỉ dùng bản cục bộ. */ }
}

export async function checkedOption(run: Run, signal?: AbortSignal) {
  if (!run.planId || !run.option) return
  const detail = await getOption(run.planId, run.option, signal)
  if (matches(run, detail)) return detail
}

export function runPieces({ base, estimates, code }: Run) {
  return new Map([...base.pieces, ...estimates].map(p => {
    const piece = makePiece(code, p)
    return [piece.key, piece]
  }))
}

type Storage = {
  load: () => Promise<Run[]>
  write: (id: string, change?: ((stored?: Run) => Run) | { approved: boolean }) => Promise<void>
}
type Stored = Omit<Run, "base" | "estimates" | "orderIdentity"> & {
  base: Omit<Order, "pieces">
  real: string
  estimated: string
  orderIdentity?: Omit<OrderIdentity, "importedEstimates"> & { importedEstimates: string }
}

// Tách rập thật và rập ước tính khỏi các lần chạy. Mỗi giao dịch chỉ ghi một mã,
// kể cả khi hai thẻ đang mở. Kiểm tra thêm hạn mức lưu trữ trên máy cắt.
function browserStorage(): Storage {
  const outlines = new Map<string, OrderPiece[]>()
  const refs = new Map<string, string>()
  const cached = new WeakMap<OrderPiece[], string>()
  function remember(id: string, pieces: OrderPiece[]) {
    outlines.set(id, pieces)
    refs.set(JSON.stringify(pieces), id)
    cached.set(pieces, id)
  }
  function unpack({ base, real, estimated, orderIdentity, ...run }: Stored): Run {
    return { ...run, base: { ...base, pieces: outlines.get(real)! }, estimates: outlines.get(estimated)!,
      orderIdentity: orderIdentity && { ...orderIdentity, importedEstimates: outlines.get(orderIdentity.importedEstimates)! } }
  }
  let db: IDBDatabase
  return {
    async load() {
      db = await new Promise<IDBDatabase>((resolve, reject) => {
        const request = indexedDB.open("hpfn-marker-log", 1)
        request.onupgradeneeded = () => {
          request.result.createObjectStore("runs")
          request.result.createObjectStore("outlines", { keyPath: "id" })
        }
        request.onerror = () => reject(request.error)
        request.onblocked = () => reject(Error("Không mở được nhật ký."))
        request.onsuccess = () => resolve(request.result)
      })
      const tx = db.transaction(["runs", "outlines"])
      const rows = tx.objectStore("runs").getAll()
      const shapes = tx.objectStore("outlines").getAll()
      await completed(tx)
      for (const { id, pieces } of shapes.result) remember(id, pieces)
      return rows.result.map(unpack)
    },
    async write(id, change) {
      const tx = db.transaction(["runs", "outlines"], "readwrite")
      const runs = tx.objectStore("runs")
      function reference(pieces: OrderPiece[]) {
        const existing = cached.get(pieces)
        if (existing) return existing
        const key = JSON.stringify(pieces), known = refs.get(key)
        const id = known ?? newId()
        cached.set(pieces, id)
        if (known) return known
        refs.set(key, id)
        outlines.set(id, pieces)
        tx.objectStore("outlines").add({ id, pieces })
        return id
      }
      if (change) {
        // Đọc và quyết định mã ngay trong giao dịch ghi, không có khoảng trống cho thẻ khác.
        const request = runs.get(id)
        request.onsuccess = () => {
          const stored: Stored | undefined = request.result
          if (typeof change !== "function") {
            if (stored) runs.put({ ...stored, approved: change.approved }, id)
            return
          }
          const commit = () => {
            const run = change(stored && unpack(stored))
            const key = run.id
            const { base: { pieces, ...base }, estimates, orderIdentity, ...rest } = run
            const identity = orderIdentity && { ...orderIdentity, importedEstimates: reference(orderIdentity.importedEstimates) }
            const row: Stored = { ...rest, id: key, orderIdentity: identity, base, real: reference(pieces), estimated: reference(estimates) }
            if (key === id) runs.put(row, key)
            else runs.add(row, key)
          }
          // Thẻ kia có thể đã thêm rập sau khi thẻ này tải nhật ký.
          if (!stored) return commit()
          const ids = new Set([stored.real, stored.estimated])
          if (stored.orderIdentity) ids.add(stored.orderIdentity.importedEstimates)
          const missing = [...ids].filter(key => !outlines.has(key))
          let pending = missing.length
          if (!pending) return commit()
          for (const key of missing) {
            const shape = tx.objectStore("outlines").get(key)
            shape.onsuccess = () => {
              if (!shape.result) return tx.abort()
              remember(key, shape.result.pieces)
              if (!--pending) commit()
            }
          }
        }
      } else runs.delete(id)
      await completed(tx)
    },
  }
}

function completed(tx: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
  })
}

export function createRunLog(storage: Storage) {
  const records = new Map<string, Run>(), listeners = new Set<() => void>()
  const touched = new Set<string>()
  let rows: Run[] = [], failed = false, loading = true, lastAt = 0
  const publish = () => {
    rows = [...records.values()].reverse().sort((a, b) => b.at - a.at)
    listeners.forEach(listener => listener())
  }
  const memory = () => { failed = true; publish() }
  const loaded = storage.load().then(saved => {
    for (const run of saved) {
      lastAt = Math.max(lastAt, run.at)
      if (!touched.has(run.id)) records.set(run.id, run)
    }
    publish()
  }).catch(memory).finally(() => { loading = false; touched.clear() })
  let queue = loaded
  function change(id: string, value: Run | undefined, write: () => Promise<void>) {
    if (loading) touched.add(id)
    if (value) records.set(id, value)
    else records.delete(id)
    queue = queue.then(() => { if (!failed) return write() }).catch(memory)
    publish()
  }

  // Phiên do sơ đồ đang mở cấp. Kiểm tra lại trong giao dịch kể cả khi bộ nhớ còn nháp.
  // Chỉ cập nhật bản nháp của phiên này. Kiểm tra tiếp trên hai thẻ khi ổ đĩa chậm.
  function put(value: Omit<Run, "at">, session: string) {
    const editable = value.kind === "draft" || value.kind === "hand"
    const allowed = (stored?: Run) => !stored || editable && stored.kind === "draft" && !!session && stored.owner === session
    const id = allowed(records.get(value.id)) ? value.id : newId()
    lastAt = Math.max(Date.now(), lastAt + 1)
    const run = { ...value, id, at: lastAt, owner: editable ? session : undefined }
    change(id, run, async () => {
      let conflict: { stored: Run; fresh: Run } | undefined
      await storage.write(id, stored => {
        if (!stored || allowed(stored)) return run
        conflict = { stored, fresh: { ...run, id: newId() } }
        return conflict.fresh
      })
      if (conflict) {
        if (records.get(id) === run) records.set(id, conflict.stored)
        records.set(conflict.fresh.id, conflict.fresh)
        publish()
      }
    })
    return run
  }
  return {
    pendingLoad: () => loading ? loaded : undefined,
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener) } },
    read: () => rows,
    get: (id: string) => records.get(id),
    put,
    approve(id: string, approved: boolean) {
      const run = records.get(id)
      if (run) change(id, { ...run, approved }, () => storage.write(id, { approved }))
    },
    remove: (id: string) => change(id, undefined, () => storage.write(id)),
    warning: () => failed,
    flush: () => queue,
  }
}

export const runLog = createRunLog(browserStorage())
export const useLog = () => useSyncExternalStore(runLog.subscribe, runLog.read, runLog.read)
export const useLogWarning = () => useSyncExternalStore(runLog.subscribe, runLog.warning, runLog.warning)
