import { describe, expect, it } from "vitest";
import { arrowPath, bounds, hueOf, pieceIndex, pieceKey, place } from "./geometry.ts";
import type { Point } from "./order.ts";

const rect: Point[] = [
  [0, 0],
  [100, 0],
  [100, 50],
  [0, 50],
];

// A U shape: the middle of its bounding box falls in the notch, outside the piece.
const u: Point[] = [
  [0, 0],
  [300, 0],
  [300, 300],
  [200, 300],
  [200, 100],
  [100, 100],
  [100, 300],
  [0, 300],
];

function inside(v: Point[], x: number, y: number): boolean {
  let hit = false;
  for (let i = 0; i < v.length; i++) {
    const [ax, ay] = v[i];
    const [bx, by] = v[(i + 1) % v.length];
    if (ay > y !== by > y && x < ax + ((y - ay) * (bx - ax)) / (by - ay)) hit = !hit;
  }
  return hit;
}

/** Points of "M x1 y H x2 M bx y1 L x2 y L bx y2". */
function arrowPoints(d: string): Point[] {
  const n = (d.match(/-?\d+(\.\d+)?/g) ?? []).map(Number);
  expect(n).toHaveLength(9);
  return [
    [n[0], n[1]],
    [n[2], n[1]],
    [n[3], n[4]],
    [n[5], n[6]],
    [n[7], n[8]],
  ];
}

describe("place", () => {
  it("moves the piece at 0", () => {
    expect(place(rect, { angle: 0, tx: 10, ty: 20 })).toEqual([
      [10, 20],
      [110, 20],
      [110, 70],
      [10, 70],
    ]);
  });

  it("turns the piece around its origin at 180", () => {
    const placed = place(rect, { angle: 180, tx: 300, ty: 100 });
    expect(placed).toEqual([
      [300, 100],
      [200, 100],
      [200, 50],
      [300, 50],
    ]);
    expect(bounds(placed)).toEqual({ x: 200, y: 50, w: 100, h: 50 });
  });
});

describe("arrowPath", () => {
  it.each([0, 180])("stays inside a concave piece at %i", (angle) => {
    const points = arrowPoints(arrowPath(u, angle));
    const [tail, tip] = points;
    for (let t = 0; t <= 1; t += 0.1) {
      expect(inside(u, tail[0] + (tip[0] - tail[0]) * t, tail[1])).toBe(true);
    }
    for (const [x, y] of points) expect(inside(u, x, y)).toBe(true);
    expect(Math.sign(tip[0] - tail[0])).toBe(angle === 0 ? 1 : -1);
    expect(tip[1]).toBe(tail[1]);
  });

  it("returns nothing for a degenerate shape", () => {
    expect(arrowPath([[0, 0], [1, 1]], 0)).toBe("");
  });
});

describe("hueOf and pieceIndex", () => {
  it("gives fixed hues to S M L XL and spaced hues to the others", () => {
    const sizes = ["S", "M", "2XL", "3XL"];
    expect(hueOf("M", sizes)).toBe(160);
    expect(hueOf("XL", sizes)).toBe(275);
    expect(hueOf("2XL", sizes)).toBe(330);
    expect(hueOf("3XL", sizes)).toBe(17);
  });

  it("finds pieces by size and id", () => {
    const front = { size: "M", id: "front", quantity: 1, vertices: rect };
    const index = pieceIndex([front]);
    expect(pieceKey("M", "front")).toBe('["M","front"]');
    expect(index.get(pieceKey("M", "front"))).toBe(front);
    expect(index.get(pieceKey("L", "front"))).toBeUndefined();
  });
});
