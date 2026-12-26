import { expect, test } from "vitest"
import { listHash, markerHash, readPlace } from "./place"

test("đọc địa chỉ của trang giác", () => {
  expect(readPlace("#giac")).toEqual({ list: false, id: undefined, whole: false, compare: false })
  expect(readPlace(listHash)).toEqual({ list: true, whole: false, compare: false })
  expect(readPlace(markerHash("m3"))).toEqual({ list: false, id: "m3", whole: false, compare: false })
  expect(readPlace(markerHash("m3", { whole: true }))).toEqual({ list: false, id: "m3", whole: true, compare: false })
  expect(readPlace(markerHash("m3", { compare: true }))).toEqual({ list: false, id: "m3", whole: false, compare: true })
  expect(readPlace(markerHash("m3", { whole: true, compare: true }))).toEqual({ list: false, id: "m3", whole: true, compare: true })
})
