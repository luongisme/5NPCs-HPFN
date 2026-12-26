import type { Ratio } from "./planner.ts";

export type MarkerResult = {
  ratio: Ratio;
  plies: number;
  spreads: number[];
  length: number;
};

export type Metrics = {
  markers: number;
  spreads: number;
  efficiency: number;
  fabric: number;
  waste: number;
  wasteArea: number;
  perProduct: number;
  perSize: Record<string, number>;
  products: number;
};

export function computeMetrics(
  rows: MarkerResult[],
  areas: Record<string, number>,
  W: number,
): Metrics {
  let spreads = 0;
  let products = 0;
  let fabricMm = 0;
  let pieceAreaMm2 = 0;
  const fabricBySize: Record<string, number> = {};
  const productsBySize: Record<string, number> = {};

  for (const row of rows) {
    spreads += row.spreads.length;
    const rowFabricMm = row.length * row.plies;
    const rowFabricM = rowFabricMm / 1000;
    fabricMm += rowFabricMm;

    let rowSetArea = 0;
    for (const [size, count] of Object.entries(row.ratio)) {
      if (count <= 0) continue;
      rowSetArea += (areas[size] ?? 0) * count;
      products += count * row.plies;
      productsBySize[size] = (productsBySize[size] ?? 0) + count * row.plies;
    }
    pieceAreaMm2 += rowSetArea * row.plies;

    if (rowSetArea > 0) {
      for (const [size, count] of Object.entries(row.ratio)) {
        if (count <= 0) continue;
        const share = ((areas[size] ?? 0) * count) / rowSetArea;
        fabricBySize[size] = (fabricBySize[size] ?? 0) + rowFabricM * share;
      }
    }
  }

  const fabric = fabricMm / 1000;
  const fabricAreaMm2 = fabricMm * W;
  const wasteAreaMm2 = fabricAreaMm2 - pieceAreaMm2;
  const efficiency =
    fabricAreaMm2 > 0 ? (100 * pieceAreaMm2) / fabricAreaMm2 : 0;
  const wasteArea = wasteAreaMm2 / 1_000_000;
  const waste = W > 0 ? wasteAreaMm2 / (W * 1000) : 0;
  const perProduct = products > 0 ? fabric / products : 0;

  const perSize: Record<string, number> = {};
  for (const [size, count] of Object.entries(productsBySize)) {
    perSize[size] = count > 0 ? (fabricBySize[size] ?? 0) / count : 0;
  }

  return {
    markers: rows.length,
    spreads,
    efficiency,
    fabric,
    waste,
    wasteArea,
    perProduct,
    perSize,
    products,
  };
}
