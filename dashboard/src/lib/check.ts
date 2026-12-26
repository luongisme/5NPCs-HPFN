import type { Direction, Order, Piece, Point } from "./order.ts";
import type { Ratio } from "./planner.ts";

export type Placement = {
  marker_id: number;
  set_id: number;
  size: string;
  piece_id: string;
  vertices: Point[];
};

const TOL = 0.01;
const EPS = 1e-10;

type BBox = { minX: number; minY: number; maxX: number; maxY: number };

function bbox(poly: Point[]): BBox {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [x, y] of poly) {
    if (x < minX) minX = x;
    if (y < minY) minY = y;
    if (x > maxX) maxX = x;
    if (y > maxY) maxY = y;
  }
  return { minX, minY, maxX, maxY };
}

function pointInPolygon(px: number, py: number, poly: Point[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i];
    const [xj, yj] = poly[j];
    if ((yi > py) !== (yj > py)) {
      const xIntersect = xi + ((py - yi) * (xj - xi)) / (yj - yi);
      if (px < xIntersect) inside = !inside;
    }
  }
  return inside;
}

function pointToSegmentDistSq(
  px: number,
  py: number,
  ax: number,
  ay: number,
  bx: number,
  by: number,
): number {
  const dx = bx - ax;
  const dy = by - ay;
  const lenSq = dx * dx + dy * dy;
  if (lenSq === 0) {
    const ex = px - ax;
    const ey = py - ay;
    return ex * ex + ey * ey;
  }
  let t = ((px - ax) * dx + (py - ay) * dy) / lenSq;
  if (t < 0) t = 0;
  else if (t > 1) t = 1;
  const ex = px - (ax + t * dx);
  const ey = py - (ay + t * dy);
  return ex * ex + ey * ey;
}

function isDeepInside(
  px: number,
  py: number,
  poly: Point[],
  tolSq: number,
): boolean {
  if (!pointInPolygon(px, py, poly)) return false;
  for (let i = 0; i < poly.length; i++) {
    const [ax, ay] = poly[i];
    const [bx, by] = poly[(i + 1) % poly.length];
    if (pointToSegmentDistSq(px, py, ax, ay, bx, by) <= tolSq) return false;
  }
  return true;
}

function edgeSplitParams(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  polyB: Point[],
): number[] {
  const rX = bx - ax;
  const rY = by - ay;
  const rLenSq = rX * rX + rY * rY;
  const ts = [0, 1];
  if (rLenSq === 0) return ts;

  const eMinX = ax < bx ? ax : bx;
  const eMaxX = ax > bx ? ax : bx;
  const eMinY = ay < by ? ay : by;
  const eMaxY = ay > by ? ay : by;

  for (let j = 0; j < polyB.length; j++) {
    const [cx, cy] = polyB[j];
    const [dx, dy] = polyB[(j + 1) % polyB.length];

    const bMinX = cx < dx ? cx : dx;
    const bMaxX = cx > dx ? cx : dx;
    const bMinY = cy < dy ? cy : dy;
    const bMaxY = cy > dy ? cy : dy;
    if (
      eMaxX < bMinX - EPS ||
      bMaxX < eMinX - EPS ||
      eMaxY < bMinY - EPS ||
      bMaxY < eMinY - EPS
    ) {
      continue;
    }

    const sX = dx - cx;
    const sY = dy - cy;
    const denom = rX * sY - rY * sX;
    if (Math.abs(denom) > 1e-12) {
      const t = ((cx - ax) * sY - (cy - ay) * sX) / denom;
      const u = ((cx - ax) * rY - (cy - ay) * rX) / denom;
      if (t > EPS && t < 1 - EPS && u >= -EPS && u <= 1 + EPS) {
        ts.push(t);
      }
    } else {
      const cross = (cx - ax) * rY - (cy - ay) * rX;
      if (Math.abs(cross) <= 1e-9 * Math.sqrt(rLenSq)) {
        const tc = ((cx - ax) * rX + (cy - ay) * rY) / rLenSq;
        const td = ((dx - ax) * rX + (dy - ay) * rY) / rLenSq;
        if (tc > EPS && tc < 1 - EPS) ts.push(tc);
        if (td > EPS && td < 1 - EPS) ts.push(td);
      }
    }
  }

  ts.sort((p, q) => p - q);
  return ts;
}

function hasDeepEdgePoint(
  polyA: Point[],
  boxB: BBox,
  polyB: Point[],
  tol: number,
  tolSq: number,
): boolean {
  for (let i = 0; i < polyA.length; i++) {
    const [ax, ay] = polyA[i];
    const [bx, by] = polyA[(i + 1) % polyA.length];

    if (
      ax > boxB.minX + tol &&
      ax < boxB.maxX - tol &&
      ay > boxB.minY + tol &&
      ay < boxB.maxY - tol &&
      isDeepInside(ax, ay, polyB, tolSq)
    ) {
      return true;
    }

    const eMinX = ax < bx ? ax : bx;
    const eMaxX = ax > bx ? ax : bx;
    const eMinY = ay < by ? ay : by;
    const eMaxY = ay > by ? ay : by;
    if (
      eMaxX <= boxB.minX + tol ||
      eMinX >= boxB.maxX - tol ||
      eMaxY <= boxB.minY + tol ||
      eMinY >= boxB.maxY - tol
    ) {
      continue;
    }

    const ts = edgeSplitParams(ax, ay, bx, by, polyB);
    const rX = bx - ax;
    const rY = by - ay;
    for (let k = 0; k < ts.length - 1; k++) {
      if (ts[k + 1] - ts[k] <= EPS) continue;
      const tm = (ts[k] + ts[k + 1]) * 0.5;
      const mx = ax + tm * rX;
      const my = ay + tm * rY;
      if (isDeepInside(mx, my, polyB, tolSq)) return true;
    }
  }
  return false;
}

function findInteriorPoint(poly: Point[], tolSq: number): Point | null {
  if (poly.length < 3) return null;

  let cx = 0;
  let cy = 0;
  for (const [x, y] of poly) {
    cx += x;
    cy += y;
  }
  cx /= poly.length;
  cy /= poly.length;
  if (isDeepInside(cx, cy, poly, tolSq)) return [cx, cy];

  const sortedY = poly.map((p) => p[1]).sort((a, b) => a - b);
  const gaps: Array<{ y: number; h: number }> = [];
  for (let i = 0; i < sortedY.length - 1; i++) {
    const h = sortedY[i + 1] - sortedY[i];
    if (h > 1e-9) {
      gaps.push({ y: (sortedY[i] + sortedY[i + 1]) * 0.5, h });
    }
  }
  gaps.sort((a, b) => b.h - a.h);

  for (const gap of gaps) {
    const y = gap.y;
    const xs: number[] = [];
    for (let i = 0; i < poly.length; i++) {
      const [x1, y1] = poly[i];
      const [x2, y2] = poly[(i + 1) % poly.length];
      if ((y1 > y) !== (y2 > y)) {
        xs.push(x1 + ((y - y1) * (x2 - x1)) / (y2 - y1));
      }
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const mx = (xs[k] + xs[k + 1]) * 0.5;
      if (isDeepInside(mx, y, poly, tolSq)) return [mx, y];
    }
  }

  return null;
}

export function overlaps(a: Point[], b: Point[], tol = TOL): boolean {
  if (a.length < 3 || b.length < 3) return false;
  const boxA = bbox(a);
  const boxB = bbox(b);
  if (
    boxA.maxX <= boxB.minX + tol ||
    boxB.maxX <= boxA.minX + tol ||
    boxA.maxY <= boxB.minY + tol ||
    boxB.maxY <= boxA.minY + tol
  ) {
    return false;
  }

  const tolSq = tol * tol;
  if (hasDeepEdgePoint(a, boxB, b, tol, tolSq)) return true;
  if (hasDeepEdgePoint(b, boxA, a, tol, tolSq)) return true;

  const pa = findInteriorPoint(a, tolSq);
  if (pa && isDeepInside(pa[0], pa[1], b, tolSq)) return true;

  const pb = findInteriorPoint(b, tolSq);
  if (pb && isDeepInside(pb[0], pb[1], a, tolSq)) return true;

  return false;
}

function matchesRotation(
  src: Point[],
  placed: Point[],
  deg: 0 | 180,
  tol: number,
): boolean {
  if (src.length !== placed.length) return false;
  const sign = deg === 0 ? 1 : -1;
  let sumDx = 0;
  let sumDy = 0;
  for (let i = 0; i < src.length; i++) {
    sumDx += placed[i][0] - sign * src[i][0];
    sumDy += placed[i][1] - sign * src[i][1];
  }
  const tx = sumDx / src.length;
  const ty = sumDy / src.length;
  const tolSq = (tol + 1e-12) * (tol + 1e-12);
  for (let i = 0; i < src.length; i++) {
    const ex = placed[i][0] - (sign * src[i][0] + tx);
    const ey = placed[i][1] - (sign * src[i][1] + ty);
    if (ex * ex + ey * ey > tolSq) return false;
  }
  return true;
}

// A piece looks identical at 0 and 180 if a 180-deg rotation equals a cyclic vertex shift.
function is180Symmetric(src: Point[], tol: number): boolean {
  const n = src.length;
  if (n < 3) return false;
  const b = bbox(src);
  const tx = b.minX + b.maxX;
  const ty = b.minY + b.maxY;
  const tolSq = (tol + 1e-12) * (tol + 1e-12);

  for (let shift = 0; shift < n; shift++) {
    let ok = true;
    for (let i = 0; i < n; i++) {
      const [sx, sy] = src[i];
      const [qx, qy] = src[(i + shift) % n];
      const ex = qx - (tx - sx);
      const ey = qy - (ty - sy);
      if (ex * ex + ey * ey > tolSq) {
        ok = false;
        break;
      }
    }
    if (ok) return true;
  }
  return false;
}

export function checkLayout(
  data: Order,
  ratio: Ratio,
  direction: Direction,
  placements: Placement[],
  maxLength: number | null,
): { ok: true; length: number } | { ok: false; errors: string[] } {
  const errors: string[] = [];

  const piecesBySize = new Map<string, Map<string, Piece>>();
  const symCache = new Map<string, boolean>();
  for (const p of data.pieces) {
    let byId = piecesBySize.get(p.size);
    if (!byId) {
      byId = new Map<string, Piece>();
      piecesBySize.set(p.size, byId);
    }
    byId.set(p.id, p);
  }

  let maxX = 0;
  const setInfo = new Map<
    number,
    { sizes: Set<string>; counts: Map<string, number>; can0: boolean; can180: boolean }
  >();
  const validForOverlap: Array<{ p: Placement; box: BBox }> = [];

  for (const pl of placements) {
    const label = `Mảnh "${pl.piece_id}" (size "${pl.size}", set ${pl.set_id})`;
    let info = setInfo.get(pl.set_id);
    if (!info) {
      info = { sizes: new Set(), counts: new Map(), can0: true, can180: true };
      setInfo.set(pl.set_id, info);
    }
    info.sizes.add(pl.size);
    info.counts.set(pl.piece_id, (info.counts.get(pl.piece_id) ?? 0) + 1);

    if (!Array.isArray(pl.vertices) || pl.vertices.length < 3) {
      errors.push(`${label}: danh sách đỉnh không hợp lệ.`);
      continue;
    }

    let finite = true;
    let outOfBounds = false;
    for (const pt of pl.vertices) {
      if (
        !Array.isArray(pt) ||
        pt.length !== 2 ||
        !Number.isFinite(pt[0]) ||
        !Number.isFinite(pt[1])
      ) {
        finite = false;
        break;
      }
      if (pt[0] < -TOL || pt[1] < -TOL || pt[1] > data.W + TOL) {
        outOfBounds = true;
      }
      if (pt[0] > maxX) maxX = pt[0];
    }
    if (!finite) {
      errors.push(`${label}: chứa tọa độ không hợp lệ.`);
      continue;
    }
    if (outOfBounds) {
      errors.push(`${label}: nằm ngoài khổ vải (x >= 0, 0 <= y <= ${data.W}).`);
    }

    const src = piecesBySize.get(pl.size)?.get(pl.piece_id);
    if (!src) {
      errors.push(`${label}: không tồn tại trong dữ liệu đơn hàng.`);
      continue;
    }

    const fits0 = matchesRotation(src.vertices, pl.vertices, 0, TOL);
    const fits180 = matchesRotation(src.vertices, pl.vertices, 180, TOL);

    if (!fits0 && !fits180) {
      errors.push(`${label}: hình dạng không khớp mảnh gốc (xoay 0° hoặc 180°, không lật).`);
    } else {
      const cacheKey = JSON.stringify([pl.size, pl.piece_id]);
      let sym = symCache.get(cacheKey);
      if (sym === undefined) {
        sym = is180Symmetric(src.vertices, TOL);
        symCache.set(cacheKey, sym);
      }
      const allow0 = fits0 || sym;
      const allow180 = fits180 || sym;

      info.can0 = info.can0 && allow0;
      info.can180 = info.can180 && allow180;

      if (direction === "all" && !allow0) {
        errors.push(`${label}: sai hướng (chế độ "all" yêu cầu góc 0°).`);
      } else if (direction === "free" && src.angles !== undefined) {
        const angleOk =
          (allow0 && src.angles.includes(0)) ||
          (allow180 && src.angles.includes(180));
        if (!angleOk) {
          errors.push(
            `${label}: sai góc xoay (chế độ "free" chỉ cho phép ${JSON.stringify(src.angles)}).`,
          );
        }
      }
    }

    validForOverlap.push({ p: pl, box: bbox(pl.vertices) });
  }

  if (maxLength !== null && maxX > maxLength + TOL) {
    errors.push(
      `Chiều dài sơ đồ (${maxX.toFixed(2)} mm) vượt giới hạn bàn cắt (${maxLength} mm).`,
    );
  }

  const setsPerSize: Record<string, number> = {};
  for (const [setId, info] of setInfo) {
    if (direction === "set" && !info.can0 && !info.can180) {
      errors.push(`Set ${setId}: các mảnh không cùng chung một góc xoay (0° hoặc 180°).`);
    }
    if (info.sizes.size !== 1) {
      errors.push(
        `Set ${setId}: phải chứa đúng một size, hiện có ${[...info.sizes].join(", ")}.`,
      );
      continue;
    }
    const [size] = info.sizes;
    setsPerSize[size] = (setsPerSize[size] ?? 0) + 1;
    const expected = piecesBySize.get(size);
    if (!expected) continue;

    for (const [pid, piece] of expected) {
      const got = info.counts.get(pid) ?? 0;
      if (got < piece.quantity) {
        errors.push(
          `Set ${setId} (size "${size}"): thiếu mảnh "${pid}" (cần ${piece.quantity}, có ${got}).`,
        );
      } else if (got > piece.quantity) {
        errors.push(
          `Set ${setId} (size "${size}"): thừa mảnh "${pid}" (cần ${piece.quantity}, có ${got}).`,
        );
      }
    }
    for (const [pid, got] of info.counts) {
      if (!expected.has(pid)) {
        errors.push(
          `Set ${setId} (size "${size}"): có mảnh lạ "${pid}" (${got} cái).`,
        );
      }
    }
  }

  const allSizes = new Set([
    ...Object.keys(ratio).filter((s) => ratio[s] > 0),
    ...Object.keys(setsPerSize),
  ]);
  for (const size of allSizes) {
    const want = ratio[size] > 0 ? ratio[size] : 0;
    const got = setsPerSize[size] ?? 0;
    if (got !== want) {
      errors.push(`Size "${size}": số bộ sai (tỷ lệ yêu cầu ${want}, có ${got}).`);
    }
  }

  for (let i = 0; i < validForOverlap.length; i++) {
    const a = validForOverlap[i];
    for (let j = i + 1; j < validForOverlap.length; j++) {
      const b = validForOverlap[j];
      if (
        a.box.maxX <= b.box.minX + TOL ||
        b.box.maxX <= a.box.minX + TOL ||
        a.box.maxY <= b.box.minY + TOL ||
        b.box.maxY <= a.box.minY + TOL
      ) {
        continue;
      }
      if (overlaps(a.p.vertices, b.p.vertices, TOL)) {
        errors.push(
          `Mảnh "${a.p.piece_id}" (size "${a.p.size}", set ${a.p.set_id}) chồng lên mảnh "${b.p.piece_id}" (size "${b.p.size}", set ${b.p.set_id}).`,
        );
      }
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, length: maxX };
}
