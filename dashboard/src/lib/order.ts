export type Point = [number, number];
export type Direction = "all" | "set" | "free";
export type Piece = {
  id: string;
  size: string;
  quantity: number;
  vertices: Point[];
  angles?: number[];
};
export type Order = {
  W: number;
  order: Record<string, number>;
  pieces: Piece[];
};
export type Parsed = {
  data: Order;
  hasOrder: boolean;
  hasWidth: boolean;
  length: number | null;
};

const SIZE_ORDER = ["XS", "S", "M", "L", "XL", "XXL"];

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isValidAngles(v: unknown): v is number[] {
  if (!Array.isArray(v)) return false;
  if (v.length === 1) return v[0] === 0 || v[0] === 180;
  if (v.length === 2) return v[0] === 0 && v[1] === 180;
  return false;
}

export function polygonArea(v: Point[]): number {
  if (v.length < 3) return 0;
  let sum = 0;
  for (let i = 0; i < v.length; i++) {
    const [x1, y1] = v[i];
    const [x2, y2] = v[(i + 1) % v.length];
    sum += x1 * y2 - x2 * y1;
  }
  return Math.abs(sum) * 0.5;
}

export function sizesOf(pieces: Piece[]): string[] {
  const seen = new Set<string>();
  const others: string[] = [];
  for (const p of pieces) {
    if (seen.has(p.size)) continue;
    seen.add(p.size);
    if (!SIZE_ORDER.includes(p.size)) others.push(p.size);
  }
  return [...SIZE_ORDER.filter((s) => seen.has(s)), ...others];
}

/** Body for POST /orders. Rotation choices belong to POST /plans. */
export function toServerOrder(
  data: Order,
  quantities: Record<string, number>,
  width: number,
): string {
  const order: Record<string, number> = {};
  for (const [size, n] of Object.entries(quantities)) {
    if (n > 0) order[size] = n;
  }
  const pieces = data.pieces.map(({ id, size, quantity, vertices }) => ({
    id,
    size,
    quantity,
    vertices,
  }));
  return JSON.stringify({ W: width, order, pieces });
}

export function parseOrder(
  text: string,
): { ok: true; value: Parsed } | { ok: false; errors: string[] } {
  const clean = text.startsWith("\uFEFF") ? text.slice(1) : text;
  let raw: unknown;
  try {
    raw = JSON.parse(clean);
  } catch {
    return { ok: false, errors: ["File không phải định dạng JSON hợp lệ."] };
  }

  if (!isRecord(raw)) {
    return { ok: false, errors: ["Nội dung JSON phải là một đối tượng."] };
  }

  const errors: string[] = [];

  let W = 1500;
  let hasWidth = false;
  if (raw.W !== undefined) {
    if (typeof raw.W === "number" && Number.isFinite(raw.W) && raw.W > 0) {
      W = raw.W;
      hasWidth = true;
    } else {
      errors.push("Khổ vải (W) phải là số hữu hạn lớn hơn 0.");
    }
  }

  const rawLen = raw.L !== undefined ? raw.L : raw.length;
  const length =
    typeof rawLen === "number" && Number.isFinite(rawLen) && rawLen > 0
      ? rawLen
      : null;

  const pieces: Piece[] = [];
  const pieceSizes = new Set<string>();
  const seenPieceKeys = new Set<string>();

  if (!Array.isArray(raw.pieces) || raw.pieces.length === 0) {
    errors.push("Danh sách mảnh (pieces) phải là mảng không rỗng.");
  } else {
    const allMissingSize = raw.pieces.every(
      (item) => isRecord(item) && item.size === undefined,
    );

    for (let i = 0; i < raw.pieces.length; i++) {
      const item = raw.pieces[i];
      if (!isRecord(item)) {
        errors.push(`Mảnh thứ ${i + 1} phải là một đối tượng.`);
        continue;
      }

      const hasValidId = typeof item.id === "string" && item.id.trim().length > 0;
      const id = hasValidId ? (item.id as string) : "";
      const idLabel = hasValidId ? id : `#${i + 1}`;

      let size = "";
      let hasValidSize = false;
      if (allMissingSize) {
        size = "M";
        hasValidSize = true;
      } else if (typeof item.size === "string" && item.size.trim().length > 0) {
        size = item.size;
        hasValidSize = true;
      }
      const sizeLabel = hasValidSize ? size : "?";
      const label = `Mảnh "${idLabel}" (size "${sizeLabel}")`;

      if (!hasValidId) {
        errors.push(`${label}: id phải là chuỗi không rỗng.`);
      }
      if (!hasValidSize) {
        errors.push(`${label}: size phải là chuỗi không rỗng.`);
      }
      if (hasValidId && hasValidSize) {
        const key = JSON.stringify([id, size]);
        if (seenPieceKeys.has(key)) {
          errors.push(`${label}: bị trùng cặp (id, size).`);
        } else {
          seenPieceKeys.add(key);
        }
        pieceSizes.add(size);
      }

      let quantity = 1;
      if (item.quantity !== undefined) {
        if (
          typeof item.quantity === "number" &&
          Number.isInteger(item.quantity) &&
          item.quantity > 0
        ) {
          quantity = item.quantity;
        } else {
          errors.push(`${label}: quantity phải là số nguyên lớn hơn 0.`);
        }
      }

      const vertices: Point[] = [];
      let verticesOk = true;
      if (!Array.isArray(item.vertices)) {
        errors.push(`${label}: vertices phải là mảng các tọa độ.`);
        verticesOk = false;
      } else if (item.vertices.length < 3 || item.vertices.length > 2048) {
        errors.push(`${label}: số đỉnh phải từ 3 đến 2048 (hiện có ${item.vertices.length}).`);
        verticesOk = false;
      } else {
        for (let vIdx = 0; vIdx < item.vertices.length; vIdx++) {
          const pt = item.vertices[vIdx];
          if (
            !Array.isArray(pt) ||
            pt.length !== 2 ||
            typeof pt[0] !== "number" ||
            !Number.isFinite(pt[0]) ||
            typeof pt[1] !== "number" ||
            !Number.isFinite(pt[1])
          ) {
            errors.push(`${label}: đỉnh thứ ${vIdx + 1} phải là cặp số hữu hạn.`);
            verticesOk = false;
          } else {
            vertices.push([pt[0], pt[1]]);
          }
        }
        if (verticesOk && polygonArea(vertices) <= 0) {
          errors.push(`${label}: diện tích đa giác phải lớn hơn 0.`);
          verticesOk = false;
        }
      }

      let angles: number[] | undefined;
      if (item.angles !== undefined) {
        if (isValidAngles(item.angles)) {
          angles = [...item.angles];
        } else {
          errors.push(`${label}: angles chỉ được là [0], [180] hoặc [0, 180].`);
        }
      }

      if (hasValidId && hasValidSize && verticesOk) {
        const piece: Piece = { id, size, quantity, vertices };
        if (angles !== undefined) piece.angles = angles;
        pieces.push(piece);
      }
    }
  }

  const order: Record<string, number> = {};
  let hasOrder = false;
  if (raw.order === undefined) {
    for (const s of sizesOf(pieces)) {
      order[s] = 0;
    }
  } else if (!isRecord(raw.order)) {
    errors.push("Đơn hàng (order) phải là một đối tượng.");
  } else {
    hasOrder = true;
    let positiveCount = 0;
    for (const [size, val] of Object.entries(raw.order)) {
      if (typeof val === "number" && Number.isInteger(val) && val >= 0) {
        order[size] = val;
        if (val > 0) {
          positiveCount++;
          if (Array.isArray(raw.pieces) && raw.pieces.length > 0 && !pieceSizes.has(size)) {
            errors.push(`Size "${size}" có đơn hàng (${val}) nhưng không có mảnh nào.`);
          }
        }
      } else {
        errors.push(`Số lượng đơn hàng cho size "${size}" phải là số nguyên >= 0.`);
      }
    }
    if (positiveCount === 0) {
      errors.push("Đơn hàng phải có ít nhất một size có số lượng lớn hơn 0.");
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      data: { W, order, pieces },
      hasOrder,
      hasWidth,
      length,
    },
  };
}
