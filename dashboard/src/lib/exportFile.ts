import type { Marker, OptionDetail, Placed, ServerPiece } from "./api.ts";
import { arrow, place, pieceIndex, pieceKey } from "./geometry.ts";
import type { Point } from "./order.ts";

const GAP_MM = 200;
const PLT_UNITS_PER_MM = 40;

const mm = (v: number) => String(Math.round(v * 1000) / 1000);
// DXF layer names are case-insensitive and stored upper case, so lower case letters are kept as letters.
const layerName = (name: string) => name.toUpperCase().replace(/[^A-Z0-9_-]/g, "_");

function placedPoints(index: Map<string, ServerPiece>, p: Placed): Point[] {
  const piece = index.get(pieceKey(p.size, p.piece_id));
  if (!piece) throw new Error(`Thiếu mảnh "${p.piece_id}" cỡ "${p.size}".`);
  return place(piece.vertices, p);
}

function polyline(out: (string | number)[], layer: string, points: Point[]): void {
  out.push(0, "POLYLINE", 8, layer, 66, 1, 10, 0, 20, 0, 30, 0, 70, 1);
  for (const [x, y] of points) out.push(0, "VERTEX", 8, layer, 10, mm(x), 20, mm(y), 30, 0);
  out.push(0, "SEQEND", 8, layer);
}

/** DXF R12 in mm; markers are stacked along y, each above the previous plus a 200 mm gap. */
export function toDxf(detail: Pick<OptionDetail, "markers" | "width">, pieces: ServerPiece[]): string {
  const index = pieceIndex(pieces);
  const out: (string | number)[] = [
    0, "SECTION", 2, "HEADER", 9, "$ACADVER", 1, "AC1009", 9, "$INSUNITS", 70, 4, 0, "ENDSEC",
    0, "SECTION", 2, "ENTITIES",
  ];
  let offset = 0;
  for (const marker of detail.markers) {
    for (const p of marker.placements) {
      const layer = layerName(`M${marker.marker_id}_${p.size}`);
      const points = placedPoints(index, p).map(([x, y]): Point => [x, y + offset]);
      polyline(out, layer, points);
      const a = arrow(points, p.angle);
      if (a) {
        const [tx, ty] = a.to;
        const back = tx - Math.sign(tx - a.from[0]) * a.head;
        for (const [x, y] of [a.from, [back, ty - a.head], [back, ty + a.head]]) {
          out.push(0, "LINE", 8, layer, 10, mm(x), 20, mm(y), 30, 0, 11, mm(tx), 21, mm(ty), 31, 0);
        }
      }
    }
    const length = marker.length_m * 1000;
    polyline(out, layerName(`M${marker.marker_id}_VAI`), [
      [0, offset],
      [length, offset],
      [length, offset + detail.width],
      [0, offset + detail.width],
    ]);
    offset += detail.width + GAP_MM;
  }
  out.push(0, "ENDSEC", 0, "EOF");
  return out.join("\r\n") + "\r\n";
}

/** HPGL, 40 plotter units per mm, one closed outline per placed piece. */
export function toPlt(marker: Marker, pieces: ServerPiece[]): string {
  const index = pieceIndex(pieces);
  const unit = (v: number) => String(Math.round(v * PLT_UNITS_PER_MM));
  let out = "IN;SP1;";
  for (const p of marker.placements) {
    const points = placedPoints(index, p).map(([x, y]) => `${unit(x)},${unit(y)}`);
    out += `PU${points[0]};PD${[...points.slice(1), points[0]].join(",")};`;
  }
  return out + "PU0,0;SP0;";
}

/** The contest's result file, built here only for single markers; plans use the server's checked export. */
export function toContest(detail: Pick<OptionDetail, "markers">, pieces: ServerPiece[]): string {
  const index = pieceIndex(pieces);
  return JSON.stringify({
    markers: detail.markers.map((m) => ({ marker_id: m.marker_id, spreads: m.spreads })),
    placements: detail.markers.flatMap((m) =>
      m.placements.map((p) => ({
        marker_id: m.marker_id,
        set_id: p.set_id,
        size: p.size,
        piece_id: p.piece_id,
        vertices: placedPoints(index, p).map(([x, y]) => [Number(x.toFixed(6)), Number(y.toFixed(6))]),
      })),
    ),
  });
}
