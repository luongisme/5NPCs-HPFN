import {
  ApiError,
  startNest,
  startRenest,
  waitNest,
  type Marker,
  type Mode,
  type OptionDetail,
  type Ratio,
  type ServerPiece,
} from "./api.ts";
import { polygonArea } from "./order.ts";

/** One marker nested on its own. The server keeps no history for these, so the browser does. */
export type SingleRun = {
  id: string;
  order_name: string;
  created: string;
  mode: Mode;
  width: number;
  table_len: number | null;
  pieces: ServerPiece[];
  ratio: Ratio;
  marker: Marker;
  elapsed_s: number;
  edited: boolean;
};

const STORE = "hpfn-singles";
const KEEP = 30;
export const isSingleId = (id: string) => id.startsWith("le-");
export const setsOf = (ratio: Ratio) => ratio.reduce((sum, r) => sum + r.sets, 0);

export function listSingles(): SingleRun[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(raw) ? (raw as SingleRun[]) : [];
  } catch {
    return [];
  }
}

/** Newest first. Returns false when the browser refuses to store it. */
export function saveSingle(run: SingleRun): boolean {
  const old = listSingles();
  const at = old.findIndex((r) => r.id === run.id);
  let all = at < 0 ? [run, ...old].slice(0, KEEP) : old.with(at, run);
  while (all.length > 0) {
    try {
      localStorage.setItem(STORE, JSON.stringify(all));
      return all.some((r) => r.id === run.id);
    } catch {
      // Storage full: drop the oldest run and try again.
      all = all.slice(0, -1);
    }
  }
  return false;
}

/** The same shape as a plan option, for one ply, so one result page serves both. */
export function singleDetail(run: SingleRun): OptionDetail {
  const { marker, ratio, width } = run;
  const area = new Map<string, number>();
  for (const p of run.pieces) {
    area.set(p.size, (area.get(p.size) ?? 0) + polygonArea(p.vertices) * p.quantity);
  }
  const total = ratio.reduce((sum, r) => sum + r.sets * (area.get(r.size) ?? 0), 0);
  const length = marker.length_m;
  return {
    key: "A",
    name: "Một sơ đồ",
    mode: run.mode,
    width,
    edited: run.edited,
    proposed: { max_plies: 1, max_sets: setsOf(ratio), table_len: run.table_len },
    metrics: {
      markers: 1,
      spreads: 1,
      total_m: length,
      efficiency: (100 * total) / (width * length * 1000),
      avg_m: length / setsOf(ratio),
      per_size_m: ratio.map((r) => ({ size: r.size, m: (length * (area.get(r.size) ?? 0)) / total })),
      waste_m: length - total / width / 1000,
      minutes: run.elapsed_s / 60,
    },
    markers: [{ ...marker, marker_id: 1, ratio, spreads: [1] }],
  };
}

const ROUND_S = 15;

/** Short rounds, each starting from the best marker so far, so stopping early always keeps a result. */
export async function nestInRounds(
  job: { order_id: string; mode: Mode; ratio: Ratio; table_len: number | null; seconds: number },
  onBest: (marker: Marker) => void,
  signal: AbortSignal,
): Promise<void> {
  const owner = { order_id: job.order_id, mode: job.mode };
  const end = Date.now() + job.seconds * 1000;
  let best: Marker | null = null;
  for (;;) {
    const left = Math.round((end - Date.now()) / 1000);
    if (best && (left < 5 || signal.aborted)) return;
    const seconds = Math.max(5, Math.min(ROUND_S, left));
    try {
      // /renest with an order ignores the table length, so a longer marker is simply not taken below.
      const { nest_id } = best
        ? await startRenest(owner, job.ratio, best.placements, seconds, signal)
        : await startNest({ ...job, max_sets: null, seconds }, signal);
      const next = await waitNest(nest_id, signal);
      if (!best || next.length_m < best.length_m) {
        best = next;
        onBest(next);
      }
    } catch (err) {
      // 429: two nests already run. Once there is a result, a failed round is not a failed run.
      const busy = err instanceof ApiError && err.status === 429;
      if (signal.aborted || (!busy && !best) || left < 5) {
        if (best) return;
        throw err;
      }
      await new Promise((done) => setTimeout(done, 2000));
      signal.throwIfAborted();
    }
  }
}
