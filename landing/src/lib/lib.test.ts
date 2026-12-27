import { expect, test } from "vitest"
import { averageNow, bench, data, HERO_JOB, JOBS, MODES, orderSaved, ROWS, SHORT_ROWS } from "./data.ts"
import { looseStart, moveTo, overlapping, usedLength } from "./puzzle.ts"
import { buildReplay, PIECES } from "./replay.ts"

test("the loose start and the HPFN layout are both free of overlaps", () => {
  expect(overlapping(looseStart()).size).toBe(0)
  expect(overlapping(data.toy.p).size).toBe(0)
  expect(usedLength(data.toy.p)).toBeCloseTo(data.toy.L, 0)
})

test("a piece dropped on another is reported, and pieces stay on the cloth", () => {
  const poses = [...data.toy.p]
  poses[0] = moveTo(poses[0], poses[1][1], poses[1][2])
  expect(overlapping(poses).has(0)).toBe(true)
  expect(usedLength([moveTo(poses[0], -500, 0)])).toBeGreaterThan(0)
})

test.each(MODES)("replay $key ends with every piece inside the reported length", ({ key }) => {
  const { frames, drawn } = buildReplay(key)
  const end = drawn.at(-1)!
  expect(drawn).toHaveLength(frames.length)
  expect(end.filter((d) => d.shown)).toHaveLength(PIECES)
  expect(Math.max(...end.map((d) => d.x))).toBeLessThan(frames.at(-1)![2])
  if (key === "all") expect(end.every((d) => d.deg === 0)).toBe(true)
})

test("the page finds every job it shows", () => {
  expect(HERO_JOB).toBe("Z80252")
  expect(JOBS.slice(0, 3)).toEqual(["dev3-105-pcs", "Z80252", "IN51"])
  expect(Object.keys(bench.pictures).sort()).toEqual([...JOBS].sort())
  expect(orderSaved).toBeGreaterThan(0)
  expect(Math.max(...[...data.plans.A, ...data.plans.C].map(([, plies]) => plies))).toBeLessThanOrEqual(80)
})

test("the averages are the measured ones", () => {
  expect(ROWS).toHaveLength(11)
  expect(averageNow.toFixed(2)).toBe("89.99")
  const long = ROWS.filter((r) => r.order !== "dev3-105-pcs")
  expect((long.reduce((sum, r) => sum + r.a, 0) / long.length).toFixed(2)).toBe("89.47")
  // Every order ran for 15 minutes under the same limits.
  expect(SHORT_ROWS).toEqual([])
  expect(ROWS.every((r) => r.longest <= 8)).toBe(true)
})
