import { useMemo, useState } from "react";
import { bounds, pieceKey } from "../../lib/geometry.ts";
import { sizesOf, type Piece } from "../../lib/order.ts";
import { Panel, PanelHeader, sizeFillVar, sizeStrokeVar, pointsToString, SegmentedControl } from "../../components/Controls.tsx";

export type AngleChoice = 0 | 180 | undefined;

const NEXT: Record<string, AngleChoice> = { undefined: 0, "0": 180, "180": undefined };

export function Pieces({
  pieces,
  canTurn,
  angles,
  onAngles,
}: {
  pieces: Piece[];
  canTurn: boolean;
  /** Keyed by pieceKey(size, id). */
  angles: Record<string, AngleChoice>;
  onAngles: (next: Record<string, AngleChoice>) => void;
}) {
  const sizes = sizesOf(pieces);
  const [picked, setPicked] = useState("");
  const size = sizes.includes(picked) ? picked : "";
  const shown = useMemo(() => {
    const byId = new Map<string, Piece>();
    for (const p of pieces) if ((!size || p.size === size) && !byId.has(p.id)) byId.set(p.id, p);
    return [...byId.values()];
  }, [pieces, size]);

  /** One size, or every size that has this piece. */
  const keysOf = (id: string) =>
    pieces.filter((p) => p.id === id && (!size || p.size === size)).map((p) => pieceKey(p.size, p.id));

  return (
    <Panel>
      <PanelHeader
        title="Mảnh rập trong một bộ"
        meta={`${shown.length} loại · ${shown.reduce((sum, p) => sum + p.quantity, 0)} mảnh`}
      >
        {sizes.length > 1 && (
          <SegmentedControl
            ariaLabel="Cỡ đang xem"
            value={size}
            options={[{ value: "", label: "Mọi cỡ" }, ...sizes.map((s) => ({ value: s, label: s }))]}
            onChange={setPicked}
          />
        )}
      </PanelHeader>
      <div className="p-4 grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
        {shown.map((p) => {
          const box = bounds(p.vertices);
          const padW = Math.max(box.w, 1);
          const padH = Math.max(box.h, 1);
          const keys = keysOf(p.id);
          const choice = angles[keys[0]];
          const mixed = keys.some((k) => angles[k] !== choice);
          const label = mixed ? "Khác nhau" : choice === undefined ? "0° / 180°" : `${choice}°`;
          return (
            <div
              key={p.id}
              className="border border-(--border) pattern-piece rounded-md p-2 grid gap-1.5 text-[13px]"
            >
              <svg
                viewBox={`${box.x} ${box.y} ${padW} ${padH}`}
                aria-hidden="true"
                className="h-[92px] w-full p-1.5"
                style={{ fill: size ? sizeFillVar(size,sizes) : "var(--pattern)", stroke: size ? sizeStrokeVar(size,sizes) : "var(--primary)" }}
              >
                <polygon
                  points={pointsToString(p.vertices)}
                  transform={`translate(0 ${2 * box.y + padH}) scale(1 -1)`}
                  vectorEffect="non-scaling-stroke"
                />
              </svg>
              <div className="flex justify-between gap-2 items-baseline">
                <b className="font-semibold truncate">{p.id}</b>
                <span className="text-[13px] text-(--fg-muted) font-(--mono) tabular-nums shrink-0">
                  ×{p.quantity}
                </span>
              </div>
              {canTurn && (
                <button
                  type="button"
                  aria-pressed={mixed || choice !== undefined}
                  aria-label={`Góc xoay ${p.id}: ${label}`}
                  onClick={() => onAngles({ ...angles, ...Object.fromEntries(keys.map((k) => [k, NEXT[String(choice)]])) })}
                  className={`inline-flex items-center justify-center min-h-[34px] rounded-md border px-2 text-[13px] font-semibold cursor-pointer ${
                    mixed || choice !== undefined
                      ? "bg-(--primary-soft) border-(--primary) text-(--primary)"
                      : "bg-(--surface) border-(--border-strong) text-(--fg) hover:bg-(--surface-muted)"
                  }`}
                >
                  {label}
                </button>
              )}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
