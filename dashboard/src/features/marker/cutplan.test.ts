import { expect, test } from "vitest"
import { splitPlies } from "./cutplan"

test("chia lớp không quá giới hạn mỗi bàn", () => {
  expect(splitPlies(190, 80)).toEqual([80, 80, 30])
  expect(splitPlies(80, 80)).toEqual([80])
  expect(splitPlies(0, 80)).toEqual([])
})
