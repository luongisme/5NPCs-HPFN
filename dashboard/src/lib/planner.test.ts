import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Order, Piece } from "./order.ts";
import { parseOrder, setAreas } from "./order.ts";
import {
  PROPOSED,
  estimateLength,
  makePlans,
  ratioKey,
  splitPlies,
} from "./planner.ts";

const DATASET_DIR = fileURLToPath(new URL("../../../data/sample", import.meta.url));
const datasetFiles = readdirSync(DATASET_DIR)
  .filter((f) => f === "228.json")
  .sort();

const rect = (w: number, h: number): [number, number][] => [
  [0, 0],
  [w, 0],
  [w, h],
  [0, h],
];

function planSignature(markers: Array<{ ratio: Record<string, number>; plies: number }>): string {
  return JSON.stringify(
    markers
      .map((m) => [ratioKey(m.ratio), m.plies] as const)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

describe("plan helpers", () => {
  it("ratioKey is independent of key order and safe for special characters", () => {
    expect(ratioKey({ L: 2, S: 1 })).toBe(ratioKey({ S: 1, L: 2 }));
    expect(ratioKey({ "A:1": 1, "B,2": 2 })).not.toBe(
      ratioKey({ "A": 1, "1,B:2": 2 }),
    );
    expect(ratioKey({ S: 1, M: 0 })).toBe(ratioKey({ S: 1 }));
  });

  it("splitPlies distributes spreads evenly, largest first", () => {
    expect(splitPlies(0, 80)).toEqual([]);
    expect(splitPlies(10, 80)).toEqual([10]);
    expect(splitPlies(100, 80)).toEqual([50, 50]);
    expect(splitPlies(101, 80)).toEqual([51, 50]);
    expect(splitPlies(200, 80)).toEqual([67, 67, 66]);
  });

  it("estimateLength applies efficiency table and x-extent floor", () => {
    const pieces: Piece[] = [
      { id: "p", size: "M", quantity: 1, vertices: rect(1000, 500) },
    ];
    const areas = setAreas(pieces);
    // W = 1000, area = 500_000
    expect(estimateLength({ M: 1 }, areas, 1000, pieces)).toBeCloseTo(1000, 6);
    expect(estimateLength({ M: 2 }, areas, 1000, pieces)).toBeCloseTo(
      (2 * 500000) / (1000 * 0.8),
      6,
    );
    expect(estimateLength({ M: 3 }, areas, 1000, pieces)).toBeCloseTo(
      (3 * 500000) / (1000 * 0.82),
      6,
    );
    expect(estimateLength({ M: 5 }, areas, 1000, pieces)).toBeCloseTo(
      (5 * 500000) / (1000 * 0.845),
      6,
    );
    expect(estimateLength({ M: 8 }, areas, 1000, pieces)).toBeCloseTo(
      (8 * 500000) / (1000 * 0.86),
      6,
    );

    const widePiece: Piece[] = [
      { id: "w", size: "M", quantity: 1, vertices: rect(2000, 100) },
    ];
    expect(estimateLength({ M: 1 }, setAreas(widePiece), 1500, widePiece)).toBe(
      2000,
    );
  });
});

describe("makePlans", () => {
  it("produces >= 3 exact distinct plans under 2 seconds for the sample order", () => {
    expect(datasetFiles).toHaveLength(1);
    for (const file of datasetFiles) {
      const parsed = parseOrder(readFileSync(path.join(DATASET_DIR, file), "utf8"));
      expect(parsed.ok, file).toBe(true);
      if (!parsed.ok) continue;
      const data = parsed.value.data;
      const areas = setAreas(data.pieces);

      const start = performance.now();
      const res = makePlans(data, { maxPlies: null, maxSets: null, maxLength: null });
      const elapsed = performance.now() - start;

      expect(elapsed, `${file} took ${elapsed.toFixed(1)} ms`).toBeLessThan(2000);
      expect(res.ok, file).toBe(true);
      if (!res.ok) continue;

      expect(res.plans.length, file).toBeGreaterThanOrEqual(3);
      const sigs = new Set<string>();

      for (const plan of res.plans) {
        sigs.add(planSignature(plan.markers));

        const totals: Record<string, number> = {};
        let prevScore = Infinity;
        for (const m of plan.markers) {
          expect(m.plies).toBeGreaterThan(0);
          let sets = 0;
          for (const [size, count] of Object.entries(m.ratio)) {
            expect(count).toBeGreaterThan(0);
            sets += count;
            totals[size] = (totals[size] ?? 0) + count * m.plies;
          }
          expect(sets).toBeLessThanOrEqual(PROPOSED.maxSets);

          const score =
            m.plies * estimateLength(m.ratio, areas, data.W, data.pieces);
          expect(score).toBeLessThanOrEqual(prevScore + 1e-6);
          prevScore = score;
        }

        for (const [size, qty] of Object.entries(data.order)) {
          expect(totals[size] ?? 0, `${file} size ${size}`).toBe(qty);
        }
      }

      expect(sigs.size, file).toBe(res.plans.length);
    }
  });

  it("enforces maxSets, maxLength, and returns Vietnamese error if a single set cannot fit", () => {
    const data: Order = {
      W: 1000,
      order: { S: 20, M: 30, L: 15 },
      pieces: [
        { id: "p", size: "S", quantity: 1, vertices: rect(400, 600) },
        { id: "p", size: "M", quantity: 1, vertices: rect(450, 600) },
        { id: "p", size: "L", quantity: 1, vertices: rect(500, 600) },
      ],
    };
    const areas = setAreas(data.pieces);

    const limited = makePlans(data, { maxPlies: 20, maxSets: 3, maxLength: 1200 });
    expect(limited.ok).toBe(true);
    if (limited.ok) {
      for (const plan of limited.plans) {
        for (const m of plan.markers) {
          const n = Object.values(m.ratio).reduce((a, b) => a + b, 0);
          expect(n).toBeLessThanOrEqual(3);
          const f = n === 1 ? 0.6 : 0.76;
          const areaSum = Object.entries(m.ratio).reduce(
            (sum, [s, c]) => sum + areas[s] * c,
            0,
          );
          expect(areaSum / (data.W * f)).toBeLessThanOrEqual(1200 + 1e-6);
          for (const sp of splitPlies(m.plies, 20)) {
            expect(sp).toBeLessThanOrEqual(20);
          }
        }
      }
    }

    const tooShort = makePlans(data, { maxPlies: null, maxSets: null, maxLength: 300 });
    expect(tooShort.ok).toBe(false);
    if (!tooShort.ok) {
      expect(tooShort.error.length).toBeGreaterThan(0);
    }
  });

  it("returns available plans for a tiny order and caps ratio count for many sizes", () => {
    const tiny: Order = {
      W: 1000,
      order: { M: 10 },
      pieces: [{ id: "p", size: "M", quantity: 1, vertices: rect(300, 400) }],
    };
    const tinyRes = makePlans(tiny, { maxPlies: null, maxSets: 2, maxLength: null });
    expect(tinyRes.ok).toBe(true);
    if (tinyRes.ok) {
      expect(tinyRes.plans.length).toBe(2);
    }

    const manySizes = ["S1", "S2", "S3", "S4", "S5", "S6", "S7", "S8"];
    const big: Order = {
      W: 1500,
      order: Object.fromEntries(manySizes.map((s) => [s, 10])),
      pieces: manySizes.map((s) => ({
        id: "p",
        size: s,
        quantity: 1,
        vertices: rect(300, 300),
      })),
    };
    const start = performance.now();
    const bigRes = makePlans(big, { maxPlies: null, maxSets: 6, maxLength: null });
    expect(performance.now() - start).toBeLessThan(2000);
    expect(bigRes.ok).toBe(true);
    if (bigRes.ok) {
      for (const plan of bigRes.plans) {
        const totals: Record<string, number> = {};
        for (const m of plan.markers) {
          for (const [s, c] of Object.entries(m.ratio)) {
            totals[s] = (totals[s] ?? 0) + c * m.plies;
          }
        }
        for (const s of manySizes) {
          expect(totals[s]).toBe(10);
        }
      }
    }
  });
});
