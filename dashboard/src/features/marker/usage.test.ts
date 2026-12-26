import { beforeEach, expect, test } from "vitest"
import { normsCsv, savings, usage } from "./usage"
import { markerDxf, markerPlt, toSvg } from "./exportMarker"
import { runLog } from "./runLog"
import { entries, initialPair } from "./comparison"
import { serverMarker, changeSettings, firstState, setState } from "./store"

beforeEach(() => {
  for (const r of runLog.read()) runLog.remove(r.id)
  setState(firstState())
  const data = { marker_id: 1, ratio: [{ size: "S", sets: 3 }], spreads: [60, 60, 70], length_m: 2.526, efficiency: 80,
    placements: [{ size: "S", set_id: 1, piece_id: "BK", angle: 0 as const, tx: 0, ty: 0, locked: false, copy: 0 }] }
  const first = serverMarker("228", data, "p-1", "A")
  const next = serverMarker("228", { ...data, length_m: 2.553595 }, "p-1", undefined, first)
  setState({ markers: [next], id: next.id })
})

test("bản phương án tiết kiệm 5,243 m so với lần 1", () => {
  const [other, chosen] = runLog.read()
  expect([chosen!.kind, other!.kind]).toEqual(["plan", "auto"])
  const before = usage(other!), now = usage(chosen!)
  expect(savings(before.total!, now.total!, 95_000)).toEqual({ metres: 5.243, money: 498_085 })
  expect(savings(now.total!, before.total!, 95_000).money).toBe(-498_085)
})

test("ước tính chi phí không thay đổi định mức hay CSV", () => {
  const run = runLog.read()[1]
  changeSettings({ endLoss: 20, reserve: 10 })
  const { spread, perSet, total } = usage(run)
  expect(spread).toBeCloseTo(run.length)
  expect(perSet).toBeCloseTo(spread / 3)
  expect(total).toBeCloseTo(perSet * 570 / 1000)
  expect(normsCsv(run)).not.toContain("Dự phòng")
})

test("bản được chọn được chọn sẵn, sơ đồ một bản thì không có bản để so", () => {
  const [draft, planned] = entries(runLog.read(), [])
  expect(initialPair([draft, planned], draft.id)).toEqual({ chosen: draft, other: planned })
  expect(initialPair([draft])).toEqual({ chosen: draft, other: undefined })
  expect(initialPair([])).toEqual({ chosen: undefined, other: undefined })
})

test("tệp xuất ra có đủ mọi chi tiết", () => {
  const run = runLog.read()[1], count = run.items.length
  expect(toSvg(run).match(/stroke-width="3.5"/g)).toHaveLength(count)
  expect(markerPlt(run).match(/PD/g)).toHaveLength(count)
  // Thêm một đường bao cho khổ vải.
  expect(markerDxf(run).match(/POLYLINE/g)).toHaveLength(count + 1)
  expect(normsCsv(run)).toContain('"Dài sơ đồ (m)";"2,526"')
})
