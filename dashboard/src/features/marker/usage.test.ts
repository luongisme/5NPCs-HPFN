import { beforeEach, expect, test } from "vitest"
import { defaultPair, normsCsv, savings, usage } from "./usage"
import { markerDxf, markerPlt, toSvg } from "./exportMarker"
import { activeMarker, changeSettings, firstState, getState, setState } from "./store"

const marker = () => activeMarker(getState())
beforeEach(() => setState(firstState()))

test("SD-01 của đơn 228: bản phương án tiết kiệm 5,243 m so với lần 1", () => {
  const { chosen, other } = defaultPair(marker().runs)
  expect([chosen!.kind, other!.kind]).toEqual(["plan", "auto"])
  const before = usage(marker(), other!), now = usage(marker(), chosen!)
  expect(savings(before.total, now.total, 95_000)).toEqual({ metres: 5.243, money: 498_085 })
  expect(savings(now.total, before.total, 95_000).money).toBe(-498_085)
})

test("đầu bàn và dự phòng được cộng vào định mức", () => {
  const [run] = marker().runs
  changeSettings({ endLoss: 20, reserve: 10 })
  const { spread, perSet, reservedPerSet, needed } = usage(marker(), run)
  expect(spread).toBeCloseTo(run.length + 20)
  expect(perSet).toBeCloseTo(spread / 3)
  expect(reservedPerSet).toBeCloseTo(perSet * 1.1)
  expect(needed).toBeCloseTo(reservedPerSet * 570 / 1000)
})

test("bản đã gửi duyệt được chọn sẵn, sơ đồ một bản thì không có bản để so", () => {
  const [draft, planned] = marker().runs
  expect(defaultPair(marker().runs, draft.id)).toEqual({ chosen: draft, other: planned })
  expect(defaultPair([draft])).toEqual({ chosen: draft, other: undefined })
  expect(defaultPair([])).toEqual({ chosen: undefined, other: undefined })
})

test("tệp xuất ra có đủ mọi chi tiết", () => {
  const run = marker().runs.at(-1)!, count = run.items.length
  expect(toSvg(marker(), run).match(/stroke-width="3.5"/g)).toHaveLength(count)
  expect(markerPlt(marker(), run).match(/PD/g)).toHaveLength(count)
  // Thêm một đường bao cho khổ vải.
  expect(markerDxf(marker(), run).match(/POLYLINE/g)).toHaveLength(count + 1)
  expect(normsCsv(marker(), run)).toContain('"Dài sơ đồ (m)";"2,526"')
})
