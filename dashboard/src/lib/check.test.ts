import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import type { Order, Point } from "./order.ts";
import { parseOrder } from "./order.ts";
import type { Placement } from "./check.ts";
import { checkLayout, overlaps } from "./check.ts";

const DATASET_DIR = fileURLToPath(new URL("../../../data/sample", import.meta.url));
const datasetFiles = readdirSync(DATASET_DIR)
  .filter((f) => f === "228.json")
  .sort();

const rect = (x: number, y: number, w: number, h: number): Point[] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
];

const move = (pts: Point[], dx: number, dy: number): Point[] =>
  pts.map(([x, y]) => [x + dx, y + dy]);

const rot180 = (pts: Point[], dx: number, dy: number): Point[] =>
  pts.map(([x, y]) => [-x + dx, -y + dy]);

describe("overlaps", () => {
  it("accepts separated, touching, and <= 0.01 mm overlaps", () => {
    expect(overlaps(rect(0, 0, 10, 10), rect(20, 0, 10, 10))).toBe(false);
    expect(overlaps(rect(0, 0, 10, 10), rect(10, 0, 10, 10))).toBe(false);
    expect(overlaps(rect(0, 0, 10, 10), rect(10, 10, 10, 10))).toBe(false);
    expect(overlaps(rect(0, 0, 10, 10), rect(9.995, 0, 10, 10))).toBe(false);
  });

  it("rejects overlaps deeper than 0.01 mm, containment, and equal shapes", () => {
    expect(overlaps(rect(0, 0, 10, 10), rect(9.98, 0, 10, 10))).toBe(true);
    expect(overlaps(rect(0, 0, 10, 10), rect(2, 2, 4, 4))).toBe(true);
    expect(overlaps(rect(0, 0, 10, 10), rect(0, 0, 10, 10))).toBe(true);
  });

  it("handles concave polygons accurately", () => {
    const lShape: Point[] = [
      [0, 0],
      [20, 0],
      [20, 10],
      [10, 10],
      [10, 20],
      [0, 20],
    ];
    expect(overlaps(lShape, rect(10, 10, 10, 10))).toBe(false);
    expect(overlaps(lShape, rect(9.98, 10, 10, 10))).toBe(true);
    expect(overlaps(lShape, lShape)).toBe(true);
  });
});

describe("checkLayout", () => {
  const tri: Point[] = [
    [0, 0],
    [100, 0],
    [0, 50],
  ];
  const symRect: Point[] = rect(0, 0, 80, 40);

  const sampleOrder: Order = {
    W: 200,
    order: { M: 2 },
    pieces: [
      { id: "tri", size: "M", quantity: 1, vertices: tri, angles: [0] },
      { id: "box", size: "M", quantity: 2, vertices: symRect },
    ],
  };

  it("accepts a valid touching layout and returns largest x as length", () => {
    const placements: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", placements, 200)).toEqual({
      ok: true,
      length: 180,
    });
  });

  it("rejects overlap > 0.01 mm, out of bounds, and exceeding maxLength", () => {
    const overlapP: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 99.9, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", overlapP, null).ok).toBe(false);

    const outY: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 180) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", outY, null).ok).toBe(false);

    const valid: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", valid, 150).ok).toBe(false);
  });

  it("rejects changed shape, mirror, and wrong vertex order", () => {
    const deformed: Point[] = [
      [0.05, 0],
      [100, 0],
      [0, 50],
    ];
    const p1: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: deformed },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", p1, null).ok).toBe(false);

    const mirrored: Point[] = [
      [0, 0],
      [0, 50],
      [100, 0],
    ];
    const p2: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: mirrored },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", p2, null).ok).toBe(false);
  });

  it("checks direction modes all, set, free, angles, and 180-symmetric pieces", () => {
    // Symmetric box at 180 counts as 0 in direction "all"
    const symRotated: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: rot180(symRect, 180, 40) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", symRotated, null).ok).toBe(true);

    // Asymmetric tri at 180: rejected in "all", accepted in "set" (whole set at 180)
    // and rejected in "free" because tri has angles: [0]
    const setRotated: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: rot180(tri, 100, 50) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: rot180(symRect, 180, 40) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: rot180(symRect, 180, 80) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", setRotated, null).ok).toBe(false);
    expect(checkLayout(sampleOrder, { M: 1 }, "set", setRotated, null).ok).toBe(true);
    expect(checkLayout(sampleOrder, { M: 1 }, "free", setRotated, null).ok).toBe(false);
  });

  it("rejects missing, extra, or wrong-ratio sets", () => {
    const missing: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", missing, null).ok).toBe(false);

    const extra: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 80) },
    ];
    expect(checkLayout(sampleOrder, { M: 1 }, "all", extra, null).ok).toBe(false);

    const wrongRatio: Placement[] = [
      { marker_id: 0, set_id: 0, size: "M", piece_id: "tri", vertices: move(tri, 0, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 0) },
      { marker_id: 0, set_id: 0, size: "M", piece_id: "box", vertices: move(symRect, 100, 40) },
    ];
    expect(checkLayout(sampleOrder, { M: 2 }, "all", wrongRatio, null).ok).toBe(false);
  });

  it("validates a hand-packed single set from a real dataset file", () => {
    const parsed = parseOrder(
      readFileSync(path.join(DATASET_DIR, datasetFiles[0]), "utf8"),
    );
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const data = parsed.value.data;
    const size = data.pieces[0].size;
    const setPieces = data.pieces.filter((p) => p.size === size);

    const placements: Placement[] = [];
    let cursorX = 0;
    for (const p of setPieces) {
      const xs = p.vertices.map((v) => v[0]);
      const ys = p.vertices.map((v) => v[1]);
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      for (let q = 0; q < p.quantity; q++) {
        placements.push({
          marker_id: 0,
          set_id: 0,
          size,
          piece_id: p.id,
          vertices: move(p.vertices, cursorX - minX, -minY),
        });
        cursorX += maxX - minX;
      }
    }

    const res = checkLayout(data, { [size]: 1 }, "all", placements, null);
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.length).toBeCloseTo(cursorX, 6);
    }
  });
});
