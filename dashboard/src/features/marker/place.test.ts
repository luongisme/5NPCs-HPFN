import { expect, test } from "vitest"
import { listHash, markerHash, readPlace } from "./place"

test("đọc địa chỉ của trang giác", () => {
  expect(readPlace("#giac")).toEqual({ list: false, id: undefined, whole: false })
  expect(readPlace(listHash)).toEqual({ list: true, whole: false })
  expect(readPlace(markerHash("m3"))).toEqual({ list: false, id: "m3", whole: false })
  expect(readPlace(markerHash("m3", true))).toEqual({ list: false, id: "m3", whole: true })
})
