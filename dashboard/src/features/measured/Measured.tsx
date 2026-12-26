import { useEffect, useState } from "react";
import { ApiError, getPlanOrder, listPlans, type PlanRow } from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { bestPerOrder } from "../../lib/runs.ts";
import { Panel } from "../../components/Controls.tsx";

export function Measured({
  onOpen,
}: {
  onOpen: (id: string) => void;
}) {
  const [rows, setRows] = useState<(PlanRow & { width: number })[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    listPlans(signal)
      .then((list) =>
        Promise.all(
          bestPerOrder(list).map(async (row) => ({
            ...row,
            width: (await getPlanOrder(row.plan_id, signal)).width,
          })),
        ),
      )
      .then(setRows)
      .catch((err) => {
        if (!signal.aborted) setError(err instanceof ApiError ? err.message : "Không tải được kết quả đo.");
      });
    return () => controller.abort();
  }, []);

  const bestRows = rows ?? [];
  // Pooled over all orders: total piece area over total fabric area. A mean of percentages would be wrong.
  const fabric = bestRows.reduce((sum, r) => sum + (r.total_m ?? 0) * r.width, 0);
  const pooledEff = fabric
    ? bestRows.reduce((sum, r) => sum + (r.efficiency ?? 0) * (r.total_m ?? 0) * r.width, 0) / fabric
    : 0;
  const totalFabric = bestRows.reduce((sum, r) => sum + (r.total_m ?? 0), 0);
  const avgMinutes =
    bestRows.length > 0
      ? bestRows.reduce((sum, r) => sum + r.elapsed_s / 60, 0) / bestRows.length
      : 0;

  return (
    <>
      <div className="flex items-center gap-3 mb-[18px] flex-wrap">
        <h1 className="text-[22px] leading-[1.25] tracking-[-0.025em] font-semibold mr-auto m-0">
          Kết quả đo
        </h1>
      </div>

      {error && (
        <p role="alert" className="text-[13px] text-(--danger) mb-4 m-0">
          {error}
        </p>
      )}

      {rows === null && !error && (
        <p className="text-[13px] text-(--fg-muted) m-0">Đang tải…</p>
      )}

      {rows !== null && bestRows.length === 0 && (
        <Panel className="p-6">
          <p className="text-[14px] text-(--fg-muted) m-0">Chưa có lần chạy nào.</p>
        </Panel>
      )}

      {rows !== null && bestRows.length > 0 && (
        <>
          <section className="bg-(--surface) border border-(--border) rounded-lg grid grid-cols-4 max-[600px]:grid-cols-2 justify-between gap-x-5 gap-y-3 px-[18px] py-3.5 mb-5">
            <dl className="m-0">
              <dt className="text-[13px] text-(--fg-muted)">Hiệu suất gộp</dt>
              <dd className="m-0 text-[17px] font-(--mono) tabular-nums text-(--primary) whitespace-nowrap">
                {num(pooledEff, 2)}%
              </dd>
            </dl>
            <dl className="m-0">
              <dt className="text-[13px] text-(--fg-muted)">Số đơn</dt>
              <dd className="m-0 text-[17px] font-(--mono) tabular-nums whitespace-nowrap">
                {num(bestRows.length)}
              </dd>
            </dl>
            <dl className="m-0">
              <dt className="text-[13px] text-(--fg-muted)">Tổng vải</dt>
              <dd className="m-0 text-[17px] font-(--mono) tabular-nums whitespace-nowrap">
                {num(totalFabric, 1)} m
              </dd>
            </dl>
            <dl className="m-0">
              <dt className="text-[13px] text-(--fg-muted)">Thời gian TB</dt>
              <dd className="m-0 text-[17px] font-(--mono) tabular-nums whitespace-nowrap">
                {num(avgMinutes, 1)} phút
              </dd>
            </dl>
          </section>

          <Panel className="overflow-x-auto">
            <table className="w-full border-collapse whitespace-nowrap text-right text-[13px]">
              <thead>
                <tr className="bg-(--surface-muted) text-(--fg-muted)">
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    Đơn
                  </th>
                  <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                    Tận dụng
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Tổng vải
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Sơ đồ
                  </th>
                  <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                    Thời gian
                  </th>
                </tr>
              </thead>
              <tbody>
                {bestRows.map((row) => {
                  const eff = row.efficiency ?? 0;
                  const label = row.order_name || row.order_key;
                  return (
                    <tr
                      key={row.plan_id}
                      className="hover:bg-(--bg) border-b border-(--border) last:border-b-0"
                    >
                      <th className="py-3 px-3.5 text-left font-semibold">
                        <button
                          type="button"
                          onClick={() => onOpen(row.plan_id)}
                          className="border-0 bg-transparent text-(--primary) p-0 font-semibold hover:underline cursor-pointer"
                        >
                          {label}
                        </button>
                      </th>
                      <td className="py-3 px-3.5 text-left font-(--mono) tabular-nums">
                        <span
                          aria-hidden="true"
                          className="inline-block h-2 rounded bg-(--primary) align-middle mr-2"
                          style={{ width: `${Math.max(0, Math.min(100, eff)) * 2.2}px` }}
                        />
                        {num(eff, 1)}%
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {row.total_m !== null ? `${num(row.total_m, 1)} m` : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {row.markers !== null ? num(row.markers) : "–"}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {num(row.elapsed_s / 60, 1)} phút
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </Panel>
        </>
      )}
    </>
  );
}
