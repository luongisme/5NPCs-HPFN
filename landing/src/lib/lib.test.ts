import { expect, test } from "vitest"
import { data, HERO_JOB, JOBS, MODES } from "./data.ts"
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
  expect(JOBS).toContain(HERO_JOB)
  expect(JOBS.length).toBeGreaterThan(3)
  expect(data.files).toHaveProperty(data.how.replay.job)
  expect(data.files).toHaveProperty(data.how.order.name)
})
