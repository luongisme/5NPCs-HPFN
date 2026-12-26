import { describe, expect, test } from "vitest"
import { bounds, overlaps, signedArea, tooClose, triangulate, type Shape } from "./geometry"
import type { Point } from "../../lib/plan"

const shape = (points: Point[]): Shape => ({ points, box: bounds(points) })
const square = (x: number, y: number, side = 100) => shape([[x, y], [x + side, y], [x + side, y + side], [x, y + side]])

describe("overlaps", () => {
  test.each([
    ["chạm cạnh", square(100, 0), false],
    ["lấn trong sai số làm tròn", square(99.995, 0), false],
    ["lấn 1 mm", square(99, 0), true],
    ["nằm gọn bên trong", square(40, 40, 10), true],
    ["trùng khít", square(0, 0), true],
    ["rời nhau", square(150, 0), false],
  ])("%s", (_, other, expected) => {
    expect(overlaps(square(0, 0), other)).toBe(expected)
    expect(overlaps(other, square(0, 0))).toBe(expected)
  })
})

test("tooClose tính theo khoảng cách tối thiểu", () => {
  expect(tooClose(square(0, 0), square(102, 0), 3)).toBe(true)
  expect(tooClose(square(0, 0), square(103, 0), 3)).toBe(false)
  expect(tooClose(square(0, 0), square(100, 0), 0)).toBe(false)
})

test("triangulate phủ đúng diện tích của hình lõm", () => {
  const points: Point[] = [[0, 0], [100, 0], [100, 100], [60, 100], [60, 40], [40, 40], [40, 100], [0, 100]]
  for (const outline of [points, points.toReversed()]) {
    const corners = triangulate(outline).map(i => outline[i])
    let area = 0
    for (let i = 0; i < corners.length; i += 3) area += Math.abs(signedArea(corners.slice(i, i + 3)))
    expect(area).toBeCloseTo(Math.abs(signedArea(outline)))
  }
})
