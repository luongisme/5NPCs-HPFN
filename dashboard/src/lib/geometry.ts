import type { Point } from "./order.ts";

export type Pose = { angle: 0 | 180; tx: number; ty: number };
export type Arrow = { from: Point; to: Point; head: number };

/** Server rule: 0 keeps the piece, 180 turns it around its origin, then it moves by (tx, ty). */
export function place(vertices: Point[], p: Pose): Point[] {
  const s = p.angle === 180 ? -1 : 1;
  return vertices.map(([x, y]): Point => [p.tx + s * x, p.ty + s * y]);
}

export function bounds(points: Point[]): { x: number; y: number; w: number; h: number } {
  if (points.length === 0) return { x: 0, y: 0, w: 0, h: 0 };
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of points) {
    minX = Math.min(minX, x);
    minY = Math.min(minY, y);
    maxX = Math.max(maxX, x);
    maxY = Math.max(maxY, y);
  }
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/** Shortest distance from (x, y) to any edge of the polygon. */
function clearance(v: Point[], x: number, y: number): number {
  let best = Infinity;
  for (let i = 0; i < v.length; i++) {
    const [ax, ay] = v[i];
    const [bx, by] = v[(i + 1) % v.length];
    const len2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = len2 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / len2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay)));
  }
  return best;
}

/** Sorted x where the horizontal line at y crosses the polygon; pairs bound the inside. */
function crossings(v: Point[], y: number): number[] {
  const xs: number[] = [];
  for (let i = 0; i < v.length; i++) {
    const [ax, ay] = v[i];
    const [bx, by] = v[(i + 1) % v.length];
    if (ay > y !== by > y) xs.push(ax + ((y - ay) * (bx - ax)) / (by - ay));
  }
  return xs.sort((a, b) => a - b);
}

/** Grain arrow along x, placed in the inside span with the most room, so it stays inside concave pieces. */
export function arrow(points: Point[], angle: number): Arrow | null {
  if (points.length < 3) return null;
  const ys = points.map((p) => p[1]);
  const lo = Math.min(...ys);
  const hi = Math.max(...ys);
  let best = { room: 0, x: 0, y: 0, width: 0 };
  for (let k = 1; k < 10; k++) {
    const y = lo + ((hi - lo) * k) / 10;
    const xs = crossings(points, y);
    for (let i = 0; i + 1 < xs.length; i += 2) {
      const width = xs[i + 1] - xs[i];
      const x = (xs[i] + xs[i + 1]) / 2;
      const room = Math.min(width / 3, clearance(points, x, y));
      if (room > best.room) best = { room, x, y, width };
    }
  }
  if (best.room === 0) return null;
  const half = Math.min(best.width * 0.32, 95);
  const head = Math.min(half * 0.55, best.room * 0.7, 26);
  const s = angle === 180 ? -1 : 1;
  return { from: [best.x - s * half, best.y], to: [best.x + s * half, best.y], head };
}

export function arrowPath(points: Point[], angle: number): string {
  const a = arrow(points, angle);
  if (!a) return "";
  const [x1, y] = a.from;
  const [x2] = a.to;
  const back = x2 - Math.sign(x2 - x1) * a.head;
  return `M${x1} ${y}H${x2}M${back} ${y - a.head}L${x2} ${y}L${back} ${y + a.head}`;
}

const HUES: Record<string, number> = { S: 42, M: 160, L: 215, XL: 275 };

export function hueOf(size: string, sizes: string[]): number {
  if (Object.hasOwn(HUES, size)) return HUES[size];
  const others = sizes.filter((s) => !Object.hasOwn(HUES, s));
  return (330 + 47 * Math.max(0, others.indexOf(size))) % 360;
}

export function pieceKey(size: string, id: string): string {
  return JSON.stringify([size, id]);
}

export function pieceIndex<T extends { size: string; id: string }>(pieces: T[]): Map<string, T> {
  return new Map(pieces.map((p): [string, T] => [pieceKey(p.size, p.id), p]));
}
