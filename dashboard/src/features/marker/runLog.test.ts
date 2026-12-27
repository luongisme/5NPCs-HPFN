import { afterEach, expect, test, vi } from "vitest"
import { addOrder, identityOf, samples } from "../../demo/orders"
import { createRunLog, fingerprint, runLog, type Run } from "./runLog"
import { comparable, comparison, entries, initialPair, runLabel } from "./comparison"
import type { Marker, PlanRow } from "../../lib/api"

const sample = { id: "one", kind: "auto", name: "SD-01", number: 2, code: "228", seconds: 80, at: 100,
  base: samples[0].base, orderIdentity: identityOf(samples[0]),
  settings: { direction: 0 }, width: 1500, efficiency: 88.25, length: 2000, ratio: { S: 2 }, spreads: [10, 20] } as unknown as Run
const plan = { plan_id: "a", best: "B", mode: "one", order_name: "228", order_key: "key", created: new Date(300).toISOString(),
  efficiency: 90, total_m: 74, markers: 3, spreads: 5, elapsed_s: 91, limits: { table_len: 6000, max_sets: null, max_plies: 20 } } as PlanRow

test("R4.1 tải chậm, ghi nối tiếp, xóa đúng mã và gộp hai thẻ", async () => {
  const pending = Promise.withResolvers<Run[]>(), first = Promise.withResolvers<void>()
  const started = Promise.withResolvers<void>()
  const writes: string[] = []
  const log = createRunLog({ load: () => pending.promise, write: async id => {
    writes.push(id)
    if (writes.length === 1) {
      started.resolve()
      await first.promise
    }
  } })
  log.put(sample, "A")
  log.put({ ...sample, id: "two" }, "A")
  pending.resolve([{ ...sample, length: 42 }, { ...sample, id: "three" }])
  await started.promise
  expect(log.read().find(r => r.id === sample.id)?.length).toBe(2000)
  expect(writes).toEqual(["one"])
  first.resolve()
  await log.flush()
  expect(writes).toEqual(["one", "two"])
  log.remove("two")
  await log.flush()
  expect(log.read().map(r => r.id).sort()).toEqual(["one", "three"])
})

test.each(["load", "write"])("R4.1 lỗi IndexedDB %s vẫn giữ mọi bản trong bộ nhớ", async fail => {
  const log = createRunLog({ load: async () => { if (fail === "load") throw Error()
    return [] }, write: async () => { throw Error() } })
  for (let i = 0; i < 105; i++) log.put({ ...sample, id: String(i) }, "A")
  await log.flush()
  expect(log.warning()).toBe(true)
  expect(log.read()).toHaveLength(105)
})

test("R4.3 mới nhất và cùng đơn khác chiều, loại kế hoạch thiếu best khỏi so sánh", () => {
  const lot = addOrder("Lot-B", samples[0].base)
  const second = { ...sample, at: 200, id: "two", code: lot.code, settings: { ...sample.settings, direction: 2 as const },
    base: lot.base, orderIdentity: identityOf(lot) }
  const all = entries([sample, second], [plan, { ...plan, plan_id: "bad", best: null }])
  expect(all).toHaveLength(4)
  const ready = all.filter(comparable)
  expect(initialPair(ready)).toEqual({ chosen: ready[0], other: ready[2] })
  const viewed = { ...ready[0], id: "viewed", at: 9e15, plan: undefined, run: { kind: "plan", name: "SD-01" } } as (typeof ready)[number]
  expect(initialPair([viewed, ...ready])).toEqual({ chosen: ready[0], other: ready[2] })
  expect(initialPair(ready, undefined, "Lot-B").chosen?.code).toBe("Lot-B")
  const older = { ...ready[0], id: "older", at: 1, plan: { ...plan, plan_id: "older", order_key: "khác" } }
  expect(initialPair([...ready, older], "older", "Lot-B").chosen?.code).toBe("Lot-B")
  expect(initialPair([...ready, older], "older", "228").chosen?.id).toBe("older")
  expect(initialPair(ready, "đã xóa", "Lot-B").chosen?.code).toBe("Lot-B")
  const larger = { ...ready[0], id: "larger", plan: { ...plan, order_key: "khác", total_m: 900 } }
  expect(comparison(ready[0], larger).at(-1)?.[3]).toBe("–")
  expect(runLabel(ready[2])).toContain("SD-01 · Lần 2 · Hai chiều · khổ 150 cm · 88,25 % · 01:20")
  expect(runLabel(ready[0])).toContain("Kế hoạch · 228 · Một chiều cả sơ đồ")
  expect(comparison(ready[0], ready[2]).find(r => r[0] === "Tổng vải trải")?.slice(1)).toEqual(["–", "–", "–"])
})

test.each([
  [{ S: 2 }, [30], "+30,000 m"], [{ S: 2 }, [10], "–"], [{ M: 2 }, [30], "–"], [{ S: 2 }, [], "–"],
] as const)("R4.3 tổng theo đúng tỉ lệ và lớp %j %j", (ratio, spreads, change) => {
  const [a, b] = entries([{ ...sample, at: 101, length: 3000 }, { ...sample, ratio, spreads: [...spreads], id: "b" }], [])
  const rows = comparison(a, b)
  expect(rows.find(r => r[0] === "Tổng vải trải")?.[3]).toBe(change)
  expect(rows.find(r => r[0] === "Mỗi sản phẩm")?.[2]).toBe("1,500 m")
})

test("R4.3 so kế hoạch lấy mét, bàn, sơ đồ, giới hạn và thời gian từ máy", () => {
  const [a, b] = entries([], [plan, { ...plan, plan_id: "b", total_m: 76, elapsed_s: 81, markers: 2, spreads: 4 }])
  const rows = comparison(a, b)
  expect(rows.find(r => r[0] === "Tổng vải trải")?.[3]).toBe("−2,000 m")
  expect(rows.flat()).toEqual(expect.arrayContaining(["+10 giây", "6,000 m", "01:31", "+1"]))
})

test("R4.4 dấu phiên bản gồm tỉ lệ, bàn và vị trí", () => {
  const original = { ratio: [{ size: "S", sets: 2 }], spreads: [4], placements: [{ ty: 0 }] } as Marker
  for (const change of [{ ratio: [] }, { spreads: [3] }, { placements: [{ ty: 1 }] }]) {
    expect(fingerprint(original)).not.toBe(fingerprint({ ...original, ...change } as Marker))
  }
})

const initial = { ...sample, kind: "draft", layout: "layout", items: [{ ty: 80 }] } as Run

function sharedStore(seed = initial, wait?: () => Promise<void>) {
  const records = new Map([[seed.id, structuredClone(seed)]])
  const storage: Parameters<typeof createRunLog>[0] = {
    load: async () => structuredClone([...records.values()]),
    write: async (id, change) => {
      await wait?.()
      const stored = records.get(id)
      if (!change) records.delete(id)
      else if (typeof change === "function") {
        const value = change(structuredClone(stored))
        records.set(value.id, structuredClone(value))
      } else if (stored) records.set(id, { ...stored, approved: change.approved })
    },
  }
  return { records, storage }
}

test.each(["hand-first", "draft-first", "both-drafts"] as const)("R5.2 hai thẻ cùng bản nháp %s", async mode => {
  const { records, storage } = sharedStore()
  const a = createRunLog(storage), b = createRunLog(storage)
  await Promise.all([a.flush(), b.flush()])
  const edit = (log: typeof a, ty: number, hand = false) => {
    const source = log.get(initial.id)!
    log.put({ ...source, id: log === a ? "a" : "b", kind: hand ? "hand" : "draft",
      items: [{ ...source.items[0], ty }] }, log === a ? "A" : "B")
  }
  if (mode === "draft-first") {
    edit(b, 100)
    await b.flush()
    edit(a, 90, true)
  } else {
    edit(a, 90, mode === "hand-first")
    await a.flush()
    edit(b, 99)
    edit(b, 100)
  }
  await Promise.all([a.flush(), b.flush()])
  const reload = createRunLog(storage)
  await reload.flush()
  expect(reload.read().map(r => r.items[0].ty).sort((a, b) => a - b)).toEqual([80, 90, 100])
  const saved = reload.read().find(r => r.items[0].ty === 90)!
  expect(saved.kind).toBe(mode === "both-drafts" ? "draft" : "hand")
  const mine = b.read().find(r => r.items[0].ty === 100)!
  expect(mine.id).not.toBe(saved.id)
  b.put({ ...mine, items: [{ ...mine.items[0], ty: 110 }] }, "B")
  await b.flush()
  expect(records.size).toBe(3)
  expect(records.get(initial.id)).toEqual(initial)
  expect(records.get(saved.id)?.items[0].ty).toBe(90)
  expect(records.get(mine.id)?.items[0].ty).toBe(110)
})

test.each([
  ["draft", undefined], ["draft", "B"], ["hand", "A"], ["plan", "A"], ["auto", "A"],
] as const)("R7 giao dịch từ chối ghi đè %s của %s dù bộ nhớ còn nháp", async (kind, owner) => {
  const { records, storage } = sharedStore({ ...initial, owner: "A" })
  const log = createRunLog(storage)
  await log.flush()
  const protectedRun = { ...initial, kind, owner }
  records.set(initial.id, protectedRun)
  log.put({ ...initial, owner, length: 120 }, "A")
  await log.flush()
  expect(records.get(initial.id)).toEqual(protectedRun)
  const other = [...records.values()].find(r => r.id !== initial.id)!
  expect(other).toMatchObject({ length: 120, owner: "A" })
  expect(log.get(other.id)).toEqual(other)
})

test("R7 nháp bị thẻ khác xóa được ghi lại đúng mã một lần", async () => {
  const { records, storage } = sharedStore({ ...initial, owner: "A" })
  const a = createRunLog(storage), b = createRunLog(storage)
  await Promise.all([a.flush(), b.flush()])
  b.remove(initial.id)
  await b.flush()
  expect(records.size).toBe(0)
  a.put({ ...initial, length: 120 }, "A")
  await a.flush()
  expect([...records.values()]).toMatchObject([{ id: initial.id, length: 120, owner: "A" }])
})

test.each([true, false])("R7 duyệt chỉ sửa cờ, bản gốc còn tồn tại = %s", async exists => {
  const { records, storage } = sharedStore()
  const log = createRunLog(storage)
  await log.flush()
  const latest = { ...initial, owner: "B", items: [{ ...initial.items[0], ty: 120 }] }
  if (exists) records.set(initial.id, latest)
  else records.delete(initial.id)
  log.approve(initial.id, true)
  await log.flush()
  expect(records.get(initial.id)).toEqual(exists ? { ...latest, approved: true } : undefined)
})

test.each(["thiếu", "khác tệp", "khác khổ"] as const)("R7 trùng mã nhưng danh tính %s", mode => {
  const unknown = { ...sample, id: "old", length: 3000, at: 200,
    orderIdentity: mode === "thiếu" ? undefined : { ...sample.orderIdentity!, stem: mode === "khác tệp" ? "B" : sample.orderIdentity!.stem },
    base: mode === "khác khổ" ? { ...sample.base, W: 1234 } : sample.base }
  const [a, b, c] = entries([unknown, sample, { ...sample, id: "match", code: "228 (2)", at: 50 }], [])
  expect(comparison(a, b).at(-1)?.[3]).toBe("–")
  expect(initialPair([a, b, c], undefined, sample.code)).toEqual({ chosen: b, other: c })
})

test("R7 thiếu cả hai mã đơn kế hoạch không suy ra cùng đơn", () => {
  const [a, b] = entries([], [plan, { ...plan, plan_id: "b", total_m: 76 }].map(p => ({ ...p, order_key: "" })))
  expect(comparison(a, b).at(-1)?.[3]).toBe("–")
})

// Mỗi thẻ có kho màn hình và hàng đợi riêng, cùng đọc ghi một nhật ký.
async function twoTabs(wait?: () => Promise<void>) {
  const editor = await import("./store")
  vi.useFakeTimers()
  const { firstState, setState, getState, activeMarker, serverMarker, openLogged, applyEdit, saveHand } = editor
  setState(firstState())
  const data = { marker_id: 1, spreads: [], ratio: [{ size: "S", sets: 1 }], efficiency: 50, length_m: 2,
    placements: [{ angle: 0 as const, copy: 0, locked: false, piece_id: "BK", set_id: 1, size: "S", tx: 300, ty: 80 }] }
  const pieces = samples[0].base.pieces.filter(p => p.size === "S" && p.id === "BK")
  const code = editor.importOrder("R7", { W: 1500, order: { S: 1 }, pieces })
  const source = serverMarker(code, data, "first")
  const seed = { ...runLog.get(source.run)!, kind: "draft" as const, owner: "old" }
  const { records, storage } = sharedStore(seed, wait)
  const tab = () => ({ state: firstState(), log: createRunLog(storage) })
  const tabs = [tab(), tab()]
  await Promise.all(tabs.map(t => t.log.flush()))
  let active = tabs[0]
  vi.spyOn(runLog, "get").mockImplementation(id => active.log.get(id))
  vi.spyOn(runLog, "read").mockImplementation(() => active.log.read())
  vi.spyOn(runLog, "put").mockImplementation((value, session) => active.log.put(value, session))
  function focus(index: number) {
    active.state = getState()
    active = tabs[index]
    setState(active.state)
    return active.log
  }
  const marker = () => activeMarker(getState())
  const move = (ty: number) => applyEdit(marker().id, [{ ...marker().items[0], ty }])
  const save = () => saveHand(marker(), data, true)
  const nestAgain = () => {
    const m = marker(), next = serverMarker(code, data, m.id, undefined, m)
    editor.patch(() => next)
  }
  return { records, seed, focus, marker, move, save, openLogged, nestAgain, openMarker: editor.openMarker, undo: editor.undo,
    reload: async (index: number) => {
      tabs[index] = tab()
      await tabs[index].log.flush()
      return focus(index)
    } }
}

afterEach(() => {
  vi.restoreAllMocks()
  vi.useRealTimers()
})

test("R7 tải lại sau hoàn tác giác vẫn còn nháp 90 và 120", async () => {
  const { seed, focus, marker, openLogged, move, nestAgain, openMarker, undo, reload } = await twoTabs()
  const log = focus(0)
  await openLogged(seed)
  const id = marker().id
  move(90)
  const draft = log.get(marker().draftId!)!
  nestAgain()
  await openLogged(draft)
  move(120)
  openMarker(id)
  undo()
  await log.flush()
  const saved = await reload(0)
  expect(saved.read().filter(r => r.kind === "draft").map(r => r.items[0].ty).sort((a, b) => a - b)).toEqual([80, 90, 120])
})

test("R7 ghi chậm, mở lại khi chưa ghi xong và sửa vẫn giữ 120 và 100 sau tải lại", async () => {
  const gate = Promise.withResolvers<void>(), started = Promise.withResolvers<void>()
  try {
    let writes = 0
    const { seed, focus, openLogged, move, reload } = await twoTabs(async () => {
      if (++writes !== 2) return
      started.resolve()
      await gate.promise
    })
    const a = focus(0)
    await openLogged(a.get(seed.id)!)
    const b = focus(1)
    await openLogged(b.get(seed.id)!)
    focus(0)
    move(120)
    await a.flush()
    focus(1)
    move(99)
    await started.promise
    await openLogged(b.get(seed.id)!)
    gate.resolve()
    await Promise.all([a.flush(), b.flush()])
    move(100)
    await b.flush()
    const log = await reload(1)
    expect(log.read().map(r => r.items[0].ty).sort((a, b) => a - b)).toEqual([80, 99, 100, 120])
  } finally {
    gate.resolve()
  }
})

test("R7 hai thẻ ngẫu nhiên không sửa bản của phiên khác sau mỗi thao tác", async () => {
  const { records, focus, marker, move, save, openLogged, undo, reload } = await twoTabs()
  let seed = 7123
  const pick = (n: number) => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    return Math.floor(seed / 2 ** 32 * n)
  }
  const steps = new Set<string>()
  for (let i = 0; i < 300; i++) {
    const index = pick(2), log = focus(index)
    // Kho thay nguyên dòng bằng bản sao mỗi lần ghi. Cùng tham chiếu nghĩa là chưa ghi lại.
    const before = new Map(records), current = marker()
    const choices = ["edit", "edit", "open", "reload"]
    if (current?.dirty) choices.push("save")
    if (current?.undo.length) choices.push("undo")
    if (records.size > 1 && log.read().length > 1) choices.push("delete")
    const action = current ? choices[pick(choices.length)] : "open"
    const row = log.read()[pick(log.read().length)]
    let deleted: string | undefined
    if (action === "open") await openLogged(row)
    else if (action === "edit") move(10 + i)
    else if (action === "undo") undo()
    else if (action === "save") save()
    else if (action === "reload") await reload(index)
    else if (action === "delete") {
      deleted = row.id
      log.remove(deleted)
    }
    steps.add(action)
    await log.flush()
    expect(log.warning()).toBe(false)
    for (const [id, old] of before) {
      if (id === deleted) expect(records.has(id)).toBe(false)
      else if (old.owner !== current?.session || old.kind !== "draft" || action === "open" || action === "reload") {
        expect(records.get(id)).toBe(old)
      }
    }
    for (const [id, value] of records) if (!before.has(id)) expect(value.owner).toBe(current.session)
  }
  expect([...steps].sort()).toEqual(["delete", "edit", "open", "reload", "save", "undo"])
})
