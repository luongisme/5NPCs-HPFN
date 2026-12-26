import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Piece } from "./order.ts";
import { parseOrder, polygonArea, setAreas, sizesOf } from "./order.ts";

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

describe("order helpers", () => {
  it("computes absolute polygonArea regardless of winding", () => {
    expect(polygonArea(rect(100, 50))).toBe(5000);
    expect(polygonArea([...rect(100, 50)].reverse())).toBe(5000);
    expect(
      polygonArea([
        [0, 0],
        [10, 0],
        [0, 10],
      ]),
    ).toBe(50);
  });

  it("orders standard sizes before custom sizes in file order", () => {
    const pieces: Piece[] = [
      { id: "a", size: "CUSTOM1", quantity: 1, vertices: rect(10, 10) },
      { id: "b", size: "XL", quantity: 1, vertices: rect(10, 10) },
      { id: "c", size: "XS", quantity: 1, vertices: rect(10, 10) },
      { id: "d", size: "CUSTOM2", quantity: 1, vertices: rect(10, 10) },
      { id: "e", size: "M", quantity: 1, vertices: rect(10, 10) },
      { id: "f", size: "XXL", quantity: 1, vertices: rect(10, 10) },
      { id: "g", size: "CUSTOM1", quantity: 1, vertices: rect(10, 10) },
      { id: "h", size: "S", quantity: 1, vertices: rect(10, 10) },
      { id: "i", size: "L", quantity: 1, vertices: rect(10, 10) },
    ];
    expect(sizesOf(pieces)).toEqual([
      "XS",
      "S",
      "M",
      "L",
      "XL",
      "XXL",
      "CUSTOM1",
      "CUSTOM2",
    ]);
  });

  it("computes setAreas including piece quantity", () => {
    const pieces: Piece[] = [
      { id: "front", size: "M", quantity: 1, vertices: rect(100, 200) },
      { id: "sleeve", size: "M", quantity: 2, vertices: rect(50, 100) },
      { id: "front", size: "L", quantity: 1, vertices: rect(110, 200) },
    ];
    expect(setAreas(pieces)).toEqual({ M: 30000, L: 22000 });
  });
});

describe("parseOrder", () => {
  it("parses the sample order", () => {
    expect(datasetFiles).toHaveLength(1);
    for (const file of datasetFiles) {
      const text = readFileSync(path.join(DATASET_DIR, file), "utf8");
      const res = parseOrder(text);
      expect(res.ok, file).toBe(true);
      if (res.ok) {
        expect(res.value.data.W).toBeGreaterThan(0);
        expect(res.value.data.pieces.length).toBeGreaterThan(0);
      }
    }
  });

  it("parses a minimal file with only pieces and leading BOM", () => {
    const text =
      "\uFEFF" +
      JSON.stringify({
        pieces: [{ id: "body", vertices: rect(200, 300) }],
      });
    const res = parseOrder(text);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.hasOrder).toBe(false);
    expect(res.value.hasWidth).toBe(false);
    expect(res.value.length).toBeNull();
    expect(res.value.data.W).toBe(1500);
    expect(res.value.data.order).toEqual({ M: 0 });
    expect(res.value.data.pieces).toEqual([
      { id: "body", size: "M", quantity: 1, vertices: rect(200, 300) },
    ]);
  });

  it("reads positive L or length and ignores non-positive values", () => {
    const withL = parseOrder(
      JSON.stringify({
        L: 4500,
        pieces: [{ id: "p1", size: "S", vertices: rect(10, 10) }],
      }),
    );
    expect(withL.ok && withL.value.length).toBe(4500);

    const withLength = parseOrder(
      JSON.stringify({
        length: 3200,
        pieces: [{ id: "p1", size: "S", vertices: rect(10, 10) }],
      }),
    );
    expect(withLength.ok && withLength.value.length).toBe(3200);

    const withZero = parseOrder(
      JSON.stringify({
        L: -10,
        pieces: [{ id: "p1", size: "S", vertices: rect(10, 10) }],
      }),
    );
    expect(withZero.ok && withZero.value.length).toBeNull();
  });

  it("accepts valid angles [0], [180], [0, 180] and rejects invalid ones", () => {
    const okRes = parseOrder(
      JSON.stringify({
        pieces: [
          { id: "a", size: "M", angles: [0], vertices: rect(10, 10) },
          { id: "b", size: "M", angles: [180], vertices: rect(10, 10) },
          { id: "c", size: "M", angles: [0, 180], vertices: rect(10, 10) },
        ],
      }),
    );
    expect(okRes.ok).toBe(true);

    const badRes = parseOrder(
      JSON.stringify({
        pieces: [
          { id: "a", size: "M", angles: [90], vertices: rect(10, 10) },
          { id: "b", size: "M", angles: [180, 0], vertices: rect(10, 10) },
        ],
      }),
    );
    expect(badRes.ok).toBe(false);
    if (!badRes.ok) {
      expect(badRes.errors.length).toBe(2);
      expect(badRes.errors[0]).toContain("a");
      expect(badRes.errors[0]).toContain("M");
      expect(badRes.errors[1]).toContain("b");
    }
  });

  it("never throws and collects multiple errors in Vietnamese", () => {
    expect(parseOrder("{bad json").ok).toBe(false);
    expect(parseOrder("[]").ok).toBe(false);

    const bad = parseOrder(
      JSON.stringify({
        W: -5,
        order: { M: -1, XL: 2, L: 1.5 },
        pieces: [
          { id: "p1", size: "M", quantity: 0, vertices: [[0, 0], [10, 0], [20, 0]] },
          { id: "p1", size: "M", vertices: [[0, 0], [10, 0]] },
          { id: "p2", vertices: rect(10, 10) },
          { id: "", size: "S", vertices: [[0, 0], [Number.NaN, 0], [0, 10]] },
        ],
      }),
    );
    expect(bad.ok).toBe(false);
    if (!bad.ok) {
      expect(bad.errors.some((e) => e.includes("W"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("p1") && e.includes("M"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("XL"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("trùng"))).toBe(true);
      expect(bad.errors.some((e) => e.includes("size"))).toBe(true);
    }
  });
});
