import { expect, test } from "vitest"
import { defaults, fabricOf } from "./layout"
import { addPreset, changesOf, findPreset, samePreset, summarize } from "./presets"

const fabric = fabricOf(defaults), denim = { title: "Denim", fabric, price: 85_000 }

test("lưu trùng tên, không kể hoa thường, thì thay mẫu cũ", () => {
  const presets = addPreset(addPreset([denim], { ...denim, title: "Áo thun" }), { ...denim, title: "denim ", price: 90_000 })
  expect(presets.map(p => [p.title.trim(), p.price])).toEqual([["Áo thun", 85_000], ["denim", 90_000]])
  expect(findPreset(presets, "DENIM")?.price).toBe(90_000)
})

test("so mẫu với cài đặt hiện tại và viết phần khác mặc định thành chữ", () => {
  expect(samePreset(denim, { fabric: { ...fabric }, price: 85_000 })).toBe(true)
  expect(samePreset(denim, { fabric: { ...fabric, print: 1 }, price: 85_000 })).toBe(false)
  expect(changesOf(fabric)).toEqual([])
  expect(changesOf({ ...fabric, shrinkX: 2.5, maxPlies: 60 })).toEqual(["số lớp mỗi bàn 60", "độ co dọc 2,5 %"])
  expect(summarize({ ...fabric, width: 1485, direction: 1 })).toBe("Khổ 148,5 cm, một chiều theo bó")
})
