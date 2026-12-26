import { useEffect, useMemo, useRef, useState } from "react";
import { Download } from "lucide-react";
import {
  ApiError,
  exportUrl,
  getOption,
  getPlanOrder,
  listPlans,
  type OptionDetail,
  type PlanRow,
  type ServerPiece,
} from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { sizesOf } from "../../lib/order.ts";
import { toContest } from "../../lib/exportFile.ts";
import { parseRunName, runName } from "../../lib/runs.ts";
import { listSingles, setsOf, singleDetail, type SingleRun } from "../../lib/single.ts";
import { save } from "../../lib/save.ts";
import {
  btnCls,
  modeLabel,
  Panel,
  SegmentedControl,
  StatusPill,
} from "../../components/Controls.tsx";
import { MarkerThumb } from "../../components/MarkerView.tsx";

type FilterKind = "all" | "order" | "single";
type CachedEntry = { detail: OptionDetail; pieces: ServerPiece[] };

const PAGE_SIZE = 20;
const MAX_CONCURRENT = 4;
const POLL_MS = 5000;

const FILTER_OPTIONS: { value: FilterKind; label: string }[] = [
  { value: "all", label: "Tất cả" },
  { value: "order", label: "Đơn" },
  { value: "single", label: "Lẻ" },
];

function formatCreated(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "–";
  const now = new Date();
  const sameDay =
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate();
  if (sameDay) {
    return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
  }
  return date.toLocaleDateString("vi-VN", { day: "2-digit", month: "2-digit" }) +
    " " +
    date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

function rowCacheKey(row: PlanRow): string {
  return `${row.plan_id}|${row.total_m ?? "none"}`;
}

const NO_LIMITS = { max_plies: null, max_sets: null, table_len: null };

function singleRow(run: SingleRun): PlanRow {
  return {
    plan_id: run.id,
    name: runName("single", setsOf(run.ratio)),
    order_name: run.order_name,
    order_key: run.id,
    created: run.created,
    parent_id: null,
    pinned: false,
    mode: run.mode,
    limits: NO_LIMITS,
    proposed: NO_LIMITS,
    max_minutes: 0,
    state: "done",
    elapsed_s: run.elapsed_s,
    best: "A",
    efficiency: run.marker.efficiency,
    total_m: run.marker.length_m,
    markers: 1,
    spreads: 1,
    rank: null,
  };
}

function isAbort(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (err instanceof DOMException && err.name === "AbortError");
}

export function History({
  onOpen,
}: {
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [filter, setFilter] = useState<FilterKind>("all");
  const [limit, setLimit] = useState(PAGE_SIZE);
  const [, setCacheVersion] = useState(0);

  const [singles] = useState(listSingles);

  const cacheRef = useRef<Map<string, CachedEntry>>(
    new Map(singles.map((run) => [rowCacheKey(singleRow(run)), { detail: singleDetail(run), pieces: run.pieces }])),
  );
  const failedRef = useRef<Set<string>>(new Set());

  // Poll listPlans every 5s while something is running/queued, else once.
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const load = async () => {
      if (!alive || signal.aborted) return;
      try {
        const list = await listPlans(signal);
        if (!alive || signal.aborted) return;
        setRows(list);
        setError(null);
        const hasActive = list.some((r) => r.state === "queued" || r.state === "running");
        if (hasActive) {
          timer = setTimeout(load, POLL_MS);
        }
      } catch (err) {
        if (!alive || isAbort(err, signal)) return;
        setError(err instanceof ApiError ? err.message : "Không tải được lịch sử.");
        timer = setTimeout(load, POLL_MS);
      }
    };

    void load();

    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
      controller.abort();
    };
  }, []);

  const filtered = useMemo(() => {
    const all = [...singles.map(singleRow), ...(rows ?? [])].sort((a, b) => Date.parse(b.created) - Date.parse(a.created));
    return all.filter((row) => {
      if (filter === "all") return true;
      const parsed = parseRunName(row.name);
      const kind = parsed?.kind ?? "order";
      return kind === filter;
    });
  }, [rows, singles, filter]);

  const visibleRows = useMemo(() => filtered.slice(0, limit), [filtered, limit]);

  // Fetch missing OptionDetail + Order pieces for visible rows (max 4 concurrent).
  useEffect(() => {
    const missing = visibleRows.filter((row) => {
      if (row.best === null) return false;
      const key = rowCacheKey(row);
      return !cacheRef.current.has(key) && !failedRef.current.has(key);
    });
    if (missing.length === 0) return;

    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;
    let cursor = 0;

    const worker = async () => {
      while (alive && !signal.aborted) {
        const idx = cursor++;
        if (idx >= missing.length) return;
        const row = missing[idx];
        const key = rowCacheKey(row);
        if (!row.best || cacheRef.current.has(key) || failedRef.current.has(key)) continue;
        try {
          const detail = await getOption(row.plan_id, row.best, signal);
          const order = await getPlanOrder(row.plan_id, signal);
          if (!alive || signal.aborted) return;
          cacheRef.current.set(key, { detail, pieces: order.pieces });
          setCacheVersion((v) => v + 1);
        } catch (err) {
          if (!alive || isAbort(err, signal)) return;
          failedRef.current.add(key);
        }
      }
    };

    const workers = Array.from(
      { length: Math.min(MAX_CONCURRENT, missing.length) },
      () => worker(),
    );
    void Promise.all(workers);

    return () => {
      alive = false;
      controller.abort();
    };
  }, [visibleRows]);

  const handleDownload = (row: PlanRow) => {
    if (!row.best) return;
    const single = singles.find((run) => run.id === row.plan_id);
    const base = (row.order_name || row.order_key).replace(/\.json$/i, "").trim() || "hpfn";
    if (single) {
      save(toContest(singleDetail(single), single.pieces), "application/json", `${base}-le.json`);
      return;
    }
    const a = document.createElement("a");
    a.href = exportUrl(row.plan_id, row.best);
    a.download = `${base}-${row.best}.json`;
    document.body.append(a);
    a.click();
    a.remove();
  };

  const cache = cacheRef.current;

  return (
    <>
      <div className="flex items-center gap-3 mb-[18px] flex-wrap">
        <h1 className="text-[22px] leading-[1.25] tracking-[-0.025em] font-semibold mr-auto m-0">
          Lịch sử
        </h1>
        <div className="w-[260px] max-[600px]:w-full">
          <SegmentedControl
            ariaLabel="Lọc"
            value={filter}
            options={FILTER_OPTIONS}
            onChange={(next) => {
              setFilter(next);
              setLimit(PAGE_SIZE);
            }}
          />
        </div>
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-(--danger) mb-4 m-0">
          {error}
        </p>
      )}

      {rows === null && !error && filtered.length === 0 && (
        <p className="text-[13px] text-(--fg-muted) m-0">Đang tải…</p>
      )}

      {rows !== null && filtered.length === 0 && (
        <Panel className="p-6">
          <p className="text-[14px] text-(--fg-muted) m-0">Chưa có lần chạy nào.</p>
        </Panel>
      )}

      {filtered.length > 0 && (
        <>
          <Panel className="relative overflow-x-auto">
            <table className="w-full border-collapse whitespace-nowrap text-right text-[13px]">
              <thead>
                <tr className="bg-(--surface-muted) text-(--fg-muted)">
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    <span className="sr-only">Hình</span>
                  </th>
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    Tệp
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">Lúc</th>
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    Lần chạy
                  </th>
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    Chiều
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Tận dụng
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">WA</th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">Vải</th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">Sơ đồ</th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">Bàn</th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Định mức
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Thời gian
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    <span className="sr-only">Tải về</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visibleRows.map((row) => {
                  const parsed = parseRunName(row.name);
                  const isSingle = parsed?.kind === "single";
                  const entry = cache.get(rowCacheKey(row));
                  const firstMarker = entry?.detail.markers[0] ?? null;
                  const sizes = entry ? sizesOf(entry.pieces) : [];
                  const eff = entry?.detail.metrics.efficiency ?? row.efficiency;
                  const totalM = entry?.detail.metrics.total_m ?? row.total_m;
                  const wa =
                    entry && totalM !== null && eff !== null
                      ? totalM * (entry.detail.width / 1000) * (1 - eff / 100)
                      : null;
                  const avgM = entry?.detail.metrics.avg_m ?? null;
                  const fileLabel = row.order_name || row.order_key;
                  const isRunning = row.state === "running" || row.state === "queued";

                  return (
                    <tr
                      key={row.plan_id}
                      className="hover:bg-(--bg) border-b border-(--border) last:border-b-0"
                    >
                      <td className="py-3 px-3.5 text-left">
                        {firstMarker && entry ? (
                          <MarkerThumb
                            marker={firstMarker}
                            pieces={entry.pieces}
                            width={entry.detail.width}
                            sizes={sizes}
                          />
                        ) : (
                          <span className="inline-block w-[78px] h-[34px] rounded bg-(--surface-muted)" aria-hidden="true" />
                        )}
                      </td>
                      <td className="py-3 px-3.5 text-left">
                        <button
                          type="button"
                          onClick={() => onOpen(row.plan_id)}
                          className="border-0 bg-transparent text-(--primary) p-0 font-semibold hover:underline cursor-pointer"
                        >
                          {fileLabel}
                        </button>
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {formatCreated(row.created)}
                      </td>
                      <td className="py-3 px-3.5 text-left">{row.name}</td>
                      <td className="py-3 px-3.5 text-left">{modeLabel[row.mode]}</td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums text-(--primary)">
                        {eff !== null ? `${num(eff, 2)}%` : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {wa !== null ? `${num(wa, isSingle ? 2 : 1)} m²` : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {totalM !== null ? `${num(totalM, isSingle ? 2 : 1)} m` : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {row.markers !== null ? num(row.markers) : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {isSingle ? "–" : row.spreads !== null ? num(row.spreads) : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {avgM !== null ? num(avgM, 3) : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {isRunning || row.state === "failed" ? (
                          <StatusPill state={row.state} />
                        ) : (
                          `${num(row.elapsed_s / 60, 1)} phút`
                        )}
                      </td>
                      <td className="py-3 px-3.5">
                        <button
                          type="button"
                          className="inline-flex items-center justify-center w-9 h-9 p-0 rounded-md border border-(--border-strong) bg-(--surface) text-(--fg) cursor-pointer enabled:hover:bg-(--surface-muted) disabled:opacity-50 disabled:cursor-default shrink-0"
                          disabled={row.best === null}
                          aria-label={`Tải JSON ${fileLabel}`}
                          onClick={() => handleDownload(row)}
                        >
                          <Download className="w-[16px] h-[16px]" aria-hidden="true" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>

          {filtered.length > limit && (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                className={btnCls}
                onClick={() => setLimit((n) => n + PAGE_SIZE)}
              >
                Xem thêm ({num(filtered.length - limit)})
              </button>
            </div>
          )}
        </>
      )}
    </>
  );
}
