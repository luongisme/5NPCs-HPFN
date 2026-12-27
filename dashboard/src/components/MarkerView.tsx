import { memo, useMemo, type ReactNode } from "react";
import type { Marker, Placed, ServerPiece } from "../lib/api.ts";
import { num } from "../lib/format.ts";
import { arrowPath, pieceIndex, pieceKey, place } from "../lib/geometry.ts";
import { Panel, PanelHeader, pointsToString, SizeSwatch, sizeFillVar, sizeStrokeVar } from "./Controls.tsx";

type ComputedPiece = {
  key: string;
  index: number;
  size: string;
  points: string;
  arrow: string;
};

const PieceShape = memo(function PieceShape({
  piece,
  sizes,
  animateDrop,
  isProblem,
}: {
  piece: ComputedPiece;
  sizes: string[];
  animateDrop: boolean;
  isProblem: boolean;
}) {
  const fill = isProblem ? "var(--danger-soft)" : sizeFillVar(piece.size, sizes);
  const stroke = isProblem ? "var(--danger)" : sizeStrokeVar(piece.size, sizes);
  return (
    <g
      className={animateDrop ? "marker-drop" : undefined}
      style={animateDrop ? { animationDelay: `${Math.min(piece.index * 4, 120)}ms` } : undefined}
    >
      <polygon
        points={piece.points}
        style={{
          fill,
          stroke,
          strokeWidth: isProblem ? 2 : 1,
        }}
      />
      {piece.arrow && (
        <path
          d={piece.arrow}
          fill="none"
          style={{ stroke: isProblem ? stroke : "var(--grain)" }}
          strokeWidth={7}
          strokeLinecap="round"
        />
      )}
    </g>
  );
});

export function buildPlacedShapes(placements: Placed[], pieces: ServerPiece[]): ComputedPiece[] {
  const idx = pieceIndex(pieces);
  const out: ComputedPiece[] = [];
  for (let i = 0; i < placements.length; i++) {
    const p = placements[i];
    const def = idx.get(pieceKey(p.size, p.piece_id));
    if (!def) continue;
    const world = place(def.vertices, p);
    out.push({
      key: `${p.set_id}-${p.size}-${p.piece_id}-${p.copy}`,
      index: i,
      size: p.size,
      points: pointsToString(world),
      arrow: arrowPath(world, p.angle),
    });
  }
  return out;
}

export function MarkerView({
  marker,
  pieces,
  width,
  sizes,
  title,
  running = false,
  animateDrop = false,
  problemIndices,
  lengthM,
  efficiency,
  headerExtra,
  noteContent,
}: {
  marker: Marker;
  pieces: ServerPiece[];
  width: number;
  sizes: string[];
  title?: string;
  running?: boolean;
  animateDrop?: boolean;
  problemIndices?: Set<number>;
  lengthM?: number;
  efficiency?: number;
  headerExtra?: ReactNode;
  noteContent?: ReactNode;
}) {
  const shownLengthM = lengthM ?? marker.length_m;
  const shownEff = efficiency ?? marker.efficiency;
  const lengthMm = Math.max(1, shownLengthM * 1000);
  const safeWidth = Math.max(1, width);
  const shapes = useMemo(
    () => buildPlacedShapes(marker.placements, pieces),
    [marker.placements, pieces],
  );

  const heading = title ?? `Sơ đồ ${marker.marker_id}`;
  const wide = lengthMm > safeWidth;

  return (
    <Panel>
      <PanelHeader title={heading} meta={`${num(shownLengthM, 2)} m · ${num(shownEff, 1)}%`}>
        {headerExtra}
      </PanelHeader>
      <div className="paper p-[22px] max-[600px]:p-3 max-[600px]:overflow-x-auto">
        <div
          className="mx-auto"
          style={{ width: `min(100%, calc(56vh * ${lengthMm / safeWidth}))` }}
        >
          <div className="dim-line text-[13px] text-(--fg-muted) font-(--mono) tabular-nums mb-2">
            {num(Math.round(lengthMm))} × {num(Math.round(safeWidth))} mm
          </div>
          <svg
            key={running ? marker.marker_id : undefined}
            viewBox={`0 0 ${lengthMm} ${safeWidth}`}
            role="img"
            aria-label={heading}
            className={`marker-svg block w-full bg-(--sheet-bg) outline outline-1 outline-(--border-strong) ${
              wide && !running ? "max-[600px]:min-w-[640px]" : ""
            }`}
          >
            <g transform={`translate(0 ${safeWidth}) scale(1 -1)`}>
              {shapes.map((s) => (
                <PieceShape
                  key={s.key}
                  piece={s}
                  sizes={sizes}
                  animateDrop={animateDrop}
                  isProblem={problemIndices?.has(s.index) ?? false}
                />
              ))}
            </g>
          </svg>
        </div>
        {running && <div className="sweep" aria-hidden="true" />}
      </div>
      <div className="flex flex-wrap gap-x-[18px] gap-y-2 px-4 py-3 border-t border-(--border) text-[13px] items-center">
        {noteContent ?? <span>Chiều vải →</span>}
        {marker.ratio
          .filter((r) => r.sets > 0)
          .map((r) => (
            <span key={r.size} className="inline-flex items-center">
              <SizeSwatch size={r.size} sizes={sizes} />
              {r.size} ×{r.sets}
            </span>
          ))}
        <span className="ml-auto max-[600px]:ml-0 font-(--mono) text-[13px] text-(--fg-muted) tabular-nums">
          → 0° &nbsp; ← 180°
        </span>
      </div>
    </Panel>
  );
}

export function MarkerThumb({
  marker,
  pieces,
  width,
  sizes,
}: {
  marker: Marker;
  pieces: ServerPiece[];
  width: number;
  sizes: string[];
}) {
  const lengthMm = Math.max(1, marker.length_m * 1000);
  const safeWidth = Math.max(1, width);
  const shapes = useMemo(
    () => buildPlacedShapes(marker.placements, pieces),
    [marker.placements, pieces],
  );
  return (
    <svg
      viewBox={`0 0 ${lengthMm} ${safeWidth}`}
      width={78}
      height={34}
      preserveAspectRatio="xMinYMid meet"
      aria-hidden="true"
      className="block shrink-0"
    >
      <g transform={`translate(0 ${safeWidth}) scale(1 -1)`}>
        {shapes.map((s) => (
          <polygon
            key={s.key}
            points={s.points}
            fill={sizeFillVar(s.size, sizes)} stroke={sizeStrokeVar(s.size,sizes)} strokeWidth={5}
          />
        ))}
      </g>
    </svg>
  );
}
