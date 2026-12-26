import { expect, test } from "vitest"
import { orderOf } from "../../demo/orders"
import { defaults } from "./layout"
import { checkPattern, kindsOf } from "./pattern"

const { pieceList, ordered, width } = orderOf("228"), settings = { ...defaults, width }
const errors = (...args: Parameters<typeof checkPattern>) => checkPattern(...args).filter(c => !c.ok).map(c => c.title)

test("rập của đơn mẫu hợp lệ", () => {
  expect(errors(pieceList, ordered, settings)).toEqual([])
})

test("báo khi rập rộng hơn khổ dùng được, tính cả biên và độ co ngang", () => {
  expect(errors(pieceList, ordered, { ...settings, width: 1120 })).toEqual([])
  expect(errors(pieceList, ordered, { ...settings, width: 1120, margin: 10 })).toEqual(["Rập rộng hơn khổ vải"])
  expect(errors(pieceList, ordered, { ...settings, width: 1120, shrinkY: 2 })).toEqual(["Rập rộng hơn khổ vải"])
  expect(errors(pieceList, { S: 1, M: 0, L: 0, XL: 0 }, { ...settings, width: 1000 })).toEqual([])
})

test("báo khi rập dài hơn sơ đồ, thiếu cỡ đã đặt hoặc đường bao hở", () => {
  expect(errors(pieceList, ordered, { ...settings, maxLength: 900 })).toEqual(["Rập dài hơn sơ đồ"])
  const [first, ...rest] = pieceList
  expect(errors(pieceList.filter(p => p.size !== "XL"), ordered, settings)).toEqual(["Thiếu cỡ"])
  expect(errors([{ ...first, points: first.points.slice(0, 2) }, ...rest], ordered, settings)).toEqual(["Đường bao bị hở"])
})

test("mỗi loại chi tiết một hình cỡ M, mảnh lớn đứng trước", () => {
  const { size, kinds, perSet } = kindsOf(pieceList)
  expect({ size, perSet, count: kinds.length, first: kinds[0].name }).toEqual({ size: "M", perSet: 22, count: 10, first: "Thân sau" })
  expect(kindsOf(pieceList.filter(p => p.size === "XL")).size).toBe("XL")
})
