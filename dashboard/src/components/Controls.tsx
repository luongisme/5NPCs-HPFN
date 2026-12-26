import type { ReactNode } from "react";
import type { Mode, State } from "../lib/api.ts";
import { sizeColors } from "../features/marker/colors";
import { hueOf } from "../lib/geometry.ts";
import type { Point } from "../lib/order.ts";

export const btnCls =
  "inline-flex items-center justify-center gap-2 min-h-[42px] max-[600px]:min-h-[44px] px-3.5 py-2 rounded-md border border-(--border-strong) bg-(--surface) text-(--fg) text-[14px] font-semibold cursor-pointer enabled:hover:bg-(--surface-muted) disabled:opacity-50 disabled:cursor-default whitespace-nowrap";

export const btnPrimaryCls =
  "inline-flex items-center justify-center gap-2 min-h-[42px] max-[600px]:min-h-[44px] px-3.5 py-2 rounded-md border border-transparent bg-(--primary) text-(--on-primary) text-[14px] font-semibold cursor-pointer enabled:hover:bg-(--primary-hover) disabled:opacity-50 disabled:cursor-default whitespace-nowrap";

export const btnStopCls =
  "inline-flex items-center justify-center gap-2 min-h-[42px] max-[600px]:min-h-[44px] px-3.5 py-2 rounded-md border border-(--danger) bg-(--surface) text-(--danger) text-[14px] font-semibold cursor-pointer enabled:hover:bg-(--danger-soft) disabled:opacity-50 disabled:cursor-default whitespace-nowrap";

export const inputCls =
  "block w-full h-[42px] mt-1.5 border border-(--border-strong) rounded-md bg-(--surface) text-(--fg) px-2 text-[14px] font-normal font-(--mono) tabular-nums read-only:bg-(--surface-muted) aria-[invalid=true]:border-(--danger)";

export const selectCls =
  "block w-full h-[42px] mt-1.5 border border-(--border-strong) rounded-md bg-(--surface) text-(--fg) px-2 text-[14px] font-normal";

export const labelCls = "block font-semibold text-[13px]";

export const modeLabel: Record<Mode, string> = {
  one: "1 chiều",
  set: "Mỗi bộ",
  free: "Tự do",
};

export function pointsToString(points: Point[]): string {
  return points.map(([x, y]) => `${x},${y}`).join(" ");
}

export function sizeFillVar(size: string, sizes: string[]): string {
  if (Object.hasOwn(sizeColors,size)) return sizeColors[size as keyof typeof sizeColors].fill;
  return `hsl(${hueOf(size, sizes)} 58% var(--fl))`;
}

export function sizeStrokeVar(size: string, sizes: string[]): string {
  if (Object.hasOwn(sizeColors,size)) return sizeColors[size as keyof typeof sizeColors].line;
  return `hsl(${hueOf(size, sizes)} 60% var(--st))`;
}

export function sizeSwatchBg(size: string, sizes: string[]): string {
  return sizeFillVar(size,sizes);
}

export function sizeSwatchBorder(size: string, sizes: string[]): string {
  return sizeStrokeVar(size,sizes);
}

export function SizeSwatch({ size, sizes }: { size: string; sizes: string[] }) {
  return (
    <i
      aria-hidden="true"
      className="inline-block w-[11px] h-[11px] rounded-[3px] mr-1.5 border shrink-0 align-[-1px]"
      style={{
        backgroundColor: sizeSwatchBg(size, sizes),
        borderColor: sizeSwatchBorder(size, sizes),
      }}
    />
  );
}

export function Panel({
  children,
  className = "",
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={`panel bg-(--surface) border border-(--border) rounded-lg overflow-hidden ${className}`}
    >
      {children}
    </section>
  );
}

export function PanelHeader({
  title,
  meta,
  children,
}: {
  title: string;
  meta?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-center gap-2.5 min-h-[52px] px-4 py-1.5 bg-(--surface-muted) border-b border-(--border) flex-wrap">
      <h2 className="text-[15px] font-semibold mr-auto m-0">{title}</h2>
      {meta !== undefined && (
        <span className="text-[13px] text-(--fg-muted) font-(--mono) tabular-nums">{meta}</span>
      )}
      {children}
    </div>
  );
}

const pillMap: Record<State, { label: string; cls: string }> = {
  done: { label: "Hoàn tất", cls: "text-(--primary) bg-(--primary-soft)" },
  stopped: { label: "Đã dừng", cls: "text-(--accent) bg-(--accent-soft)" },
  failed: { label: "Lỗi", cls: "text-(--danger) bg-(--danger-soft)" },
  running: { label: "Đang xếp", cls: "text-(--primary) bg-(--primary-soft)" },
  queued: { label: "Đang chờ", cls: "text-(--fg-muted) bg-(--surface-muted)" },
};

export function StatusPill({ state }: { state: State }) {
  const info = pillMap[state];
  return (
    <span className={`text-[12px] font-semibold rounded px-2.5 py-[3px] whitespace-nowrap ${info.cls}`}>
      {info.label}
    </span>
  );
}

export type SegOption<T extends string> = { value: T; label: string };

export function SegmentedControl<T extends string>({
  legend,
  ariaLabel,
  value,
  options,
  onChange,
}: {
  legend?: string;
  ariaLabel?: string;
  value: T;
  options: SegOption<T>[];
  onChange: (value: T) => void;
}) {
  return (
    <fieldset className="border-0 p-0 m-0" aria-label={legend ? undefined : ariaLabel}>
      {legend && <legend className={labelCls}>{legend}</legend>}
      <div
        className={`grid grid-flow-col auto-cols-[minmax(max-content,1fr)] gap-1 bg-(--surface-muted) p-1 rounded-lg overflow-x-auto ${
          legend ? "mt-1.5" : ""
        }`}
      >
        {options.map((opt) => {
          const active = value === opt.value;
          return (
            <button
              key={opt.value}
              type="button"
              aria-pressed={active}
              onClick={() => onChange(opt.value)}
              className={`inline-flex items-center justify-center rounded-md border min-h-[38px] text-[13px] px-1.5 py-1 font-semibold whitespace-nowrap cursor-pointer ${
                active
                  ? "bg-(--primary-soft) border-(--primary) text-(--primary)"
                  : "bg-transparent border-transparent text-(--fg) hover:bg-(--surface)"
              }`}
            >
              {opt.label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}
