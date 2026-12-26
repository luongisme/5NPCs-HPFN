import { expect, test } from "vitest"
import order from "../../../data/sample/228.json"
import planA from "../../../data/sample/228-phuong-an-A.json"
import planB from "../../../data/sample/228-phuong-an-B.json"
import planC from "../../../data/sample/228-phuong-an-C.json"
import { sizes, summarize, type Order, type Plan } from "./plan"

const need = (order as unknown as Order).order

test.each([["A", planA, 715.8], ["B", planB, 722.5], ["C", planC, 717.6]])(
  "phương án mẫu %s cắt đúng số bộ và đúng tổng vải", (_, json, meters) => {
    const markers = summarize(json as unknown as Plan)
    for (const size of sizes) {
      expect(markers.reduce((sum, m) => sum + m.ratio[size] * m.plies, 0)).toBe(need[size])
    }
    const fabric = markers.reduce((sum, m) => sum + m.length * m.plies, 0) / 1000
    expect(fabric).toBeCloseTo(meters, 1)
  })
