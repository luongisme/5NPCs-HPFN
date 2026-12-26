import { describe, expect, it } from "vitest";
import type { Marker, OptionDetail, Placed, ServerPiece } from "./api.ts";
import { toDxf, toPlt } from "./exportFile.ts";

const pieces: ServerPiece[] = [
  { size: "M", id: "front", quantity: 1, vertices: [[0, 0], [100, 0], [100, 50], [0, 50]] },
  { size: "2xl/b", id: "back", quantity: 1, vertices: [[0, 0], [40, 0], [40, 40], [0, 40]] },
];

const placed = (size: string, piece_id: string, angle: 0 | 180, tx: number, ty: number): Placed => ({
  set_id: 1,
  size,
  piece_id,
  copy: 0,
  angle,
  tx,
  ty,
  locked: false,
});

const marker = (marker_id: number, placements: Placed[]): Marker => ({
  marker_id,
  ratio: [{ size: "M", sets: 1 }],
  spreads: [10],
  length_m: 0.5,
  efficiency: 80,
  placements,
});

const limits = { max_plies: null, max_sets: null, table_len: null };
const detail: OptionDetail = {
  key: "A",
  name: "Phương án A",
  mode: "free",
  width: 1500,
  edited: false,
  proposed: limits,
  metrics: { markers: 2, spreads: 2, total_m: 1, efficiency: 80, avg_m: 0.5, per_size_m: [], waste_m: 0, minutes: 1 },
  markers: [
    marker(1, [
      placed("M", "front", 0, 10, 20),
      placed("M", "front", 180, 300, 100),
      placed("2xl/b", "back", 0, 600, 0),
    ]),
    marker(2, [placed("M", "front", 0, 10, 20)]),
  ],
};

type Entity = { type: string; groups: [number, string][] };

function entities(dxf: string): Entity[] {
  const lines = dxf.split("\r\n");
  const out: Entity[] = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i]);
    if (code === 0) out.push({ type: lines[i + 1], groups: [] });
    else out.at(-1)?.groups.push([code, lines[i + 1]]);
  }
  return out;
}

const group = (e: Entity, code: number) => e.groups.find((g) => g[0] === code)?.[1];

function polylines(dxf: string): { layer: string; closed: string; points: number[][] }[] {
  const out: { layer: string; closed: string; points: number[][] }[] = [];
  for (const e of entities(dxf)) {
    if (e.type === "POLYLINE") out.push({ layer: group(e, 8) ?? "", closed: group(e, 70) ?? "", points: [] });
    if (e.type === "VERTEX") out.at(-1)?.points.push([Number(group(e, 10)), Number(group(e, 20))]);
  }
  return out;
}

describe("toDxf", () => {
  const dxf = toDxf(detail, pieces);

  it("writes an R12 file in mm", () => {
    expect(dxf).toContain("$ACADVER\r\n1\r\nAC1009");
    expect(dxf).toContain("$INSUNITS\r\n70\r\n4");
    expect(dxf.endsWith("0\r\nEOF\r\n")).toBe(true);
  });

  it("writes every placed piece at its true position, markers stacked 200 mm apart", () => {
    const p = polylines(dxf);
    expect(p.map((x) => x.layer)).toEqual(["M1_M", "M1_M", "M1_2XL_B", "M1_VAI", "M2_M", "M2_VAI"]);
    expect(p.every((x) => x.closed === "1")).toBe(true);
    expect(p[0].points).toEqual([[10, 20], [110, 20], [110, 70], [10, 70]]);
    expect(p[1].points).toEqual([[300, 100], [200, 100], [200, 50], [300, 50]]);
    expect(p[3].points).toEqual([[0, 0], [500, 0], [500, 1500], [0, 1500]]);
    expect(p[4].points).toEqual([[10, 1720], [110, 1720], [110, 1770], [10, 1770]]);
    expect(p[5].points).toEqual([[0, 1700], [500, 1700], [500, 3200], [0, 3200]]);
  });

  it("draws one arrow (shaft and two head lines) per piece and keeps layer names clean", () => {
    const all = entities(dxf);
    expect(all.filter((e) => e.type === "LINE")).toHaveLength(12);
    for (const e of all) {
      const layer = group(e, 8);
      if (layer !== undefined) expect(layer).toMatch(/^[A-Z0-9_-]+$/);
    }
  });
});

describe("toPlt", () => {
  it("writes closed outlines in 40 units per mm, rounded", () => {
    const plt = toPlt(
      marker(1, [placed("M", "front", 0, 10.004, 20), placed("M", "front", 180, 300, 100)]),
      pieces,
    );
    expect(plt).toBe(
      "IN;SP1;" +
        "PU400,800;PD4400,800,4400,2800,400,2800,400,800;" +
        "PU12000,4000;PD8000,4000,8000,2000,12000,2000,12000,4000;" +
        "PU0,0;SP0;",
    );
  });

  it("refuses a placement whose piece is missing", () => {
    expect(() => toPlt(marker(1, [placed("S", "none", 0, 0, 0)]), pieces)).toThrow();
  });
});
