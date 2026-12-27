import { expect, test } from "vitest"
import { listHash, markerHash, readPlace, type Step } from "./place"

test("đọc địa chỉ của trang giác", () => {
  expect(readPlace("#giac")).toEqual({ list: false, id: undefined, whole: false, step: "marker" })
  expect(readPlace(listHash)).toEqual({ list: true, whole: false, step: "marker" })
  expect(readPlace(markerHash("m3"))).toEqual({ list: false, id: "m3", whole: false, step: "marker" })
  for (const step of ["order", "price", "marker", "compare", "cost"] satisfies Step[]) for (const whole of [false, true]) {
    expect(readPlace(markerHash("m3", { whole, step }))).toEqual({ list: false, id: "m3", whole, step })
  }
})

test("chọn mã khác giữ bước, từ danh sách và trang ngoài về đơn hàng", async () => {
  const { pickerHash } = await import("./place")
  for (const step of ["order", "price", "marker", "compare", "cost", "report"] as const) {
    expect(pickerHash("9968", markerHash("m3", { step, whole: true }))).toBe(markerHash("order-9968", { step, whole: true }))
  }
  for (const hash of ["", "#giac", listHash, "#npc-bot", "#xep"]) expect(pickerHash("9968", hash)).toBe("#giac/order-9968/don")
})
