import { useMemo } from "react";
import type { Marker, OptionDetail, ServerPiece } from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { polygonArea } from "../../lib/order.ts";
import { Panel, PanelHeader, sizeSwatchBg } from "../../components/Controls.tsx";

export type SpreadBlock = {
  marker: Marker;
  markerIdx: number;
  plies: number;
  spreadInMarker: number;
};

export function flattenSpreads(markers: Marker[]): SpreadBlock[] {
  return markers.flatMap((marker, markerIdx) =>
    marker.spreads.map((plies, spreadInMarker) => ({
      marker,
      markerIdx,
      plies,
      spreadInMarker,
    })),
  );
}

export function Spreads({
  detail,
  pieces,
  sizes,
  selectedIdx,
  onSelect,
}: {
  detail: OptionDetail;
  pieces: ServerPiece[];
  sizes: string[];
  selectedIdx: number;
  onSelect: (index: number) => void;
}) {
  const blocks = useMemo(() => flattenSpreads(detail.markers), [detail.markers]);

  const sizeArea = useMemo(() => {
    const map = new Map<string, number>();
    for (const p of pieces) {
      const prev = map.get(p.size) ?? 0;
      map.set(p.size, prev + polygonArea(p.vertices) * p.quantity);
    }
    return map;
  }, [pieces]);

  if (blocks.length === 0) return null;

  const maxLen = Math.max(...blocks.map((b) => b.marker.length_m), 0.001);
  const maxPlies = Math.max(...blocks.map((b) => b.plies), 1);

  return (
    <Panel>
      <PanelHeader title="Bàn trải" meta={`${blocks.length} bàn`} />
      <div className="flex gap-2 overflow-x-auto items-end p-4">
        {blocks.map((b, idx) => {
          const active = idx === selectedIdx;
          const totalArea = Math.max(1, b.marker.length_m * 1000 * detail.width);
          const shares = b.marker.ratio
            .filter((r) => r.sets > 0)
            .map((r) => ({
              size: r.size,
              pct: Math.max(0, ((r.sets * (sizeArea.get(r.size) ?? 0)) / totalArea) * 100),
            }));
          const barW = 44 + (74 * b.marker.length_m) / maxLen;
          const barH = Math.max(5, (90 * b.plies) / maxPlies);
          return (
            <button
              key={`${b.marker.marker_id}-${b.spreadInMarker}`}
              type="button"
              aria-pressed={active}
              aria-label={`Bàn ${idx + 1}: sơ đồ ${b.marker.marker_id}, ${b.plies} lớp, ${num(b.marker.length_m, 2)} m`}
              onClick={() => onSelect(idx)}
              className={`inline-flex flex-col items-center justify-end gap-1 rounded-md shrink-0 text-[13px] font-normal cursor-pointer whitespace-nowrap ${
                active
                  ? "border-2 border-(--primary) bg-(--primary-soft) p-[7px]"
                  : "border border-transparent bg-transparent p-2 hover:bg-(--surface-muted)"
              }`}
            >
              <b className="font-semibold font-(--mono) tabular-nums">{b.plies} lớp</b>
              <i
                aria-hidden="true"
                className="flex border border-(--border-strong)"
                style={{ width: `${barW}px`, height: `${barH}px` }}
              >
                {shares.map((s) => (
                  <u
                    key={s.size}
                    className="block h-full no-underline"
                    style={{
                      width: `${s.pct}%`,
                      backgroundColor: sizeSwatchBg(s.size, sizes),
                    }}
                  />
                ))}
                <u className="block h-full flex-1 bg-(--surface-muted) no-underline" />
              </i>
              <span className="text-(--fg-muted) tabular-nums">
                Bàn {idx + 1} · {num(b.marker.length_m, 2)} m
              </span>
            </button>
          );
        })}
      </div>
    </Panel>
  );
}
