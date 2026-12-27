import { expect, test } from "vitest"
import { allocate, initialRatio } from "./sizeRatio"

test("chia phần dư theo cỡ, nhận cả dấu phẩy và chấm", () => {
  expect(allocate(["1", "2", "1,5", "3"], "810")).toEqual([108, 216, 162, 324])
  expect(allocate(["1", "2", "1.5", "3"], "100")).toEqual([13, 27, 20, 40])
  expect(allocate(["1", "1"], "5")).toEqual([3, 2])
  expect(allocate(["0", "0.1", "0.3"], "6")).toEqual([0, 2, 4])
  expect(initialRatio([0, 100, 150, 333])).toEqual(["0.00", "1.00", "1.50", "3.33"])
})

test("không phân bổ khi tỉ lệ hoặc tổng sai", () => {
  for (const value of ["", "-1", "1,", "a", "1.2.3"]) expect(allocate(["1", value], "5")).toBeNull()
  for (const value of ["0", "-1", "3.5", ""]) expect(allocate(["1"], value)).toBeNull()
  expect(allocate(["0", "0"], "10")).toBeNull()
})
