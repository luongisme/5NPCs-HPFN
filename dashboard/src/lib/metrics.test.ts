import { describe, expect, it } from "vitest";
import type { MarkerResult } from "./metrics.ts";
import { computeMetrics } from "./metrics.ts";

describe("computeMetrics", () => {
  it("computes exact metrics for a single marker with known values", () => {
    const res = computeMetrics(
      [{ ratio: { M: 2 }, plies: 10, spreads: [10], length: 2000 }],
      { M: 1_200_000 },
      1500,
    );
    // fabric = 20 m, fabricArea = 30 m2, pieceArea = 24 m2
    expect(res.markers).toBe(1);
    expect(res.spreads).toBe(1);
    expect(res.products).toBe(20);
    expect(res.fabric).toBeCloseTo(20, 6);
    expect(res.efficiency).toBeCloseTo(80, 6);
    expect(res.wasteArea).toBeCloseTo(6, 6);
    expect(res.waste).toBeCloseTo(4, 6);
    expect(res.perProduct).toBeCloseTo(1, 6);
    expect(res.perSize.M).toBeCloseTo(1, 6);
  });

  it("splits each marker fabric across sizes by piece area", () => {
    const areas = { S: 1_000_000, L: 2_000_000 };
    const rows: MarkerResult[] = [
      { ratio: { S: 1, L: 1 }, plies: 10, spreads: [5, 5], length: 3000 },
      { ratio: { L: 2 }, plies: 5, spreads: [5], length: 4000 },
    ];
    const res = computeMetrics(rows, areas, 1500);
    // Row 1: fabric = 30 m, S gets 1/3 (10 m -> 1 m/pc), L gets 2/3 (20 m -> 2 m/pc)
    // Row 2: fabric = 20 m, L gets 20 m (10 pcs)
    // Totals: S = 10/10 = 1.0 m/pc, L = 40/20 = 2.0 m/pc
    expect(res.markers).toBe(2);
    expect(res.spreads).toBe(3);
    expect(res.products).toBe(30);
    expect(res.fabric).toBeCloseTo(50, 6);
    expect(res.perProduct).toBeCloseTo(50 / 30, 6);
    expect(res.perSize.S).toBeCloseTo(1, 6);
    expect(res.perSize.L).toBeCloseTo(2, 6);
    expect(res.perSize.S * 10 + res.perSize.L * 20).toBeCloseTo(res.fabric, 6);
  });

  it("returns zeros for empty rows", () => {
    expect(computeMetrics([], {}, 1500)).toEqual({
      markers: 0,
      spreads: 0,
      efficiency: 0,
      fabric: 0,
      waste: 0,
      wasteArea: 0,
      perProduct: 0,
      perSize: {},
      products: 0,
    });
  });
});
