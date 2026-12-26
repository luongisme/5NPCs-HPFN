import type { OptionDetail, PlanRow } from "./api.ts";
import { num } from "./format.ts";

export type RunKind = "order" | "single";

const LABELS: Record<RunKind, string> = { order: "Đơn", single: "Lẻ" };

export function runName(kind: RunKind, sets: number): string {
  return `${LABELS[kind]} · ${num(sets)} bộ`;
}

export function parseRunName(name: string): { kind: RunKind; sets: number } | null {
  const match = /^(Đơn|Lẻ) · ([\d.]+) bộ$/.exec(name);
  if (!match) return null;
  const kind: RunKind = match[1] === LABELS.order ? "order" : "single";
  const sets = Number(match[2].replaceAll(".", ""));
  // Round trip rejects odd grouping such as "1.2.3" or leading zeros.
  return runName(kind, sets) === name ? { kind, sets } : null;
}

/** Sets really cut per size: sets in the marker times all its plies. */
export function produced(detail: OptionDetail): Map<string, number> {
  const out = new Map<string, number>();
  for (const m of detail.markers) {
    const plies = m.spreads.reduce((sum, n) => sum + n, 0);
    for (const r of m.ratio) out.set(r.size, (out.get(r.size) ?? 0) + r.sets * plies);
  }
  return out;
}

/** The rank 1 finished row of each order; single-set runs are left out. */
export function bestPerOrder(rows: PlanRow[]): PlanRow[] {
  const seen = new Set<string>();
  return rows.filter((row) => {
    if (row.rank !== 1 || row.best === null || seen.has(row.order_key)) return false;
    if (parseRunName(row.name)?.kind === "single") return false;
    seen.add(row.order_key);
    return true;
  });
}
