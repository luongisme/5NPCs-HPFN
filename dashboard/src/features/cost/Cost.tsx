import { useEffect, useMemo, useState } from "react";
import {
  ApiError,
  getOption,
  getPlanOrder,
  listPlans,
  type OptionDetail,
  type PlanRow,
  type ServerOrder,
} from "../../lib/api.ts";
import { money, num, parseBig } from "../../lib/format.ts";
import { sizesOf } from "../../lib/order.ts";
import { parseRunName } from "../../lib/runs.ts";
import {
  inputCls,
  labelCls,
  Panel,
  PanelHeader,
  selectCls,
  SizeSwatch,
} from "../../components/Controls.tsx";

const PRICE_KEY = "hpfn-price";
const NORM_KEY = "hpfn-norm";

function readStorage(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeStorage(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota or privacy-mode failures.
  }
}

function parsePositive(text: string): number | null {
  const clean = text.trim().replace(",", ".");
  if (clean === "") return null;
  const v = Number(clean);
  return Number.isFinite(v) && v > 0 ? v : null;
}

export function Cost() {
  const [rows, setRows] = useState<PlanRow[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [detail, setDetail] = useState<OptionDetail | null>(null);
  const [order, setOrder] = useState<ServerOrder | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);

  const [priceText, setPriceText] = useState(() => readStorage(PRICE_KEY));
  const [normText, setNormText] = useState(() => readStorage(NORM_KEY));

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;

    listPlans(signal)
      .then((list) => {
        if (!alive || signal.aborted) return;
        setRows(list);
        setListError(null);
      })
      .catch((err) => {
        if (!alive || signal.aborted) return;
        setListError(err instanceof ApiError ? err.message : "Không tải được danh sách đơn.");
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, []);

  const eligible = useMemo(() => {
    if (!rows) return [];
    return rows.filter((row) => {
      if (row.best === null) return false;
      if (row.state !== "done" && row.state !== "stopped") return false;
      return parseRunName(row.name)?.kind !== "single";
    });
  }, [rows]);

  const activeRow =
    eligible.find((r) => r.plan_id === selectedId) ?? eligible[0] ?? null;
  const activeKey = activeRow && activeRow.best ? `${activeRow.plan_id}|${activeRow.best}` : null;

  useEffect(() => {
    if (!activeRow || !activeRow.best || !activeKey) return;
    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;

    Promise.all([
      getOption(activeRow.plan_id, activeRow.best, signal),
      getPlanOrder(activeRow.plan_id, signal),
    ])
      .then(([nextDetail, nextOrder]) => {
        if (!alive || signal.aborted) return;
        setLoadedKey(activeKey);
        setDetail(nextDetail);
        setOrder(nextOrder);
        setDetailError(null);
      })
      .catch((err) => {
        if (!alive || signal.aborted) return;
        setLoadedKey(activeKey);
        setDetail(null);
        setOrder(null);
        setDetailError(err instanceof ApiError ? err.message : "Không tải được chi tiết đơn.");
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [activeRow, activeKey]);

  const handlePriceChange = (value: string) => {
    setPriceText(value);
    writeStorage(PRICE_KEY, value);
  };

  const handleNormChange = (value: string) => {
    setNormText(value);
    writeStorage(NORM_KEY, value);
  };

  const price = parseBig(priceText);
  const workshopNorm = parsePositive(normText);
  const priceInvalid = priceText.trim() !== "" && price === null;
  const normInvalid = normText.trim() !== "" && workshopNorm === null;

  const isCurrent = loadedKey === activeKey && detail !== null && order !== null;
  const sizes = useMemo(() => (isCurrent && order ? sizesOf(order.pieces) : []), [isCurrent, order]);

  const qtyBySize = useMemo(() => {
    const map = new Map<string, number>();
    if (isCurrent && order) {
      for (const item of order.order) {
        map.set(item.size, item.quantity);
      }
    }
    return map;
  }, [isCurrent, order]);

  const tableRows = useMemo(() => {
    if (!isCurrent || !detail) return [];
    return detail.metrics.per_size_m.map((item) => {
      const sets = qtyBySize.get(item.size) ?? 0;
      const metres = sets * item.m;
      return {
        size: item.size,
        sets,
        perSizeM: item.m,
        metres,
        cost: price !== null ? metres * price : null,
      };
    });
  }, [isCurrent, detail, qtyBySize, price]);

  const totalSets = tableRows.reduce((sum, r) => sum + r.sets, 0);
  const totalM = isCurrent && detail ? detail.metrics.total_m : 0;
  const avgM = isCurrent && detail ? detail.metrics.avg_m : 0;
  const totalCost = price !== null ? totalM * price : null;

  const diffM =
    isCurrent && detail && workshopNorm !== null && totalSets > 0
      ? (workshopNorm - avgM) * totalSets
      : null;

  return (
    <>
      <div className="flex items-center gap-3 mb-[18px] flex-wrap">
        <h1 className="text-[25px] leading-[1.25] tracking-[-0.025em] font-semibold mr-auto m-0">
          Đơn hàng & tiền vải
        </h1>
      </div>

      {listError && (
        <p role="alert" className="text-[13px] text-(--danger) mb-4 m-0">
          {listError}
        </p>
      )}

      {rows === null && !listError && (
        <p className="text-[13px] text-(--fg-muted) m-0">Đang tải…</p>
      )}

      {rows !== null && eligible.length === 0 && (
        <Panel className="p-6">
          <p className="text-[14px] text-(--fg-muted) m-0">Chưa có lần chạy nào.</p>
        </Panel>
      )}

      {rows !== null && activeRow && (
        <div className="grid grid-cols-[minmax(0,1fr)_348px] max-[940px]:grid-cols-1 gap-5 items-start">
          <Panel className="overflow-x-auto">
            <PanelHeader
              title={activeRow.order_name || activeRow.order_key}
              meta={isCurrent ? `${num(totalSets)} bộ` : undefined}
            />
            {detailError && (
              <p role="alert" className="p-4 text-[13px] text-(--danger) m-0">
                {detailError}
              </p>
            )}
            {!isCurrent && !detailError && (
              <p className="p-4 text-[13px] text-(--fg-muted) m-0">Đang tải…</p>
            )}
            {isCurrent && (
              <table className="w-full border-collapse whitespace-nowrap text-right text-[13px]">
                <thead>
                  <tr className="bg-(--surface-muted) text-(--fg-muted)">
                    <th className="py-3 px-3.5 text-left font-semibold border-b border-(--border)">
                      Cỡ
                    </th>
                    <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                      Số bộ
                    </th>
                    <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                      Định mức
                    </th>
                    <th className="py-3 px-3.5 font-semibold border-b border-(--border)">Vải</th>
                    <th className="py-3 px-3.5 font-semibold border-b border-(--border)">
                      Tiền vải
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {tableRows.map((r) => (
                    <tr
                      key={r.size}
                      className="hover:bg-(--bg) border-b border-(--border)"
                    >
                      <th className="py-3 px-3.5 text-left font-semibold">
                        <span className="inline-flex items-center">
                          <SizeSwatch size={r.size} sizes={sizes} />
                          {r.size}
                        </span>
                      </th>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {num(r.sets)}
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {num(r.perSizeM, 3)} m
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {num(r.metres, 1)} m
                      </td>
                      <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                        {r.cost !== null ? money(r.cost) : "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="font-semibold">
                    <th className="py-3 px-3.5 text-left">Tổng</th>
                    <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                      {num(totalSets)}
                    </td>
                    <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                      {num(avgM, 3)} m
                    </td>
                    <td className="py-3 px-3.5 font-(--mono) tabular-nums">
                      {num(totalM, 1)} m
                    </td>
                    <td className="py-3 px-3.5 font-(--mono) tabular-nums text-(--primary)">
                      {totalCost !== null ? money(totalCost) : "–"}
                    </td>
                  </tr>
                </tfoot>
              </table>
            )}
          </Panel>

          <Panel className="max-[940px]:order-[-1]">
            <PanelHeader title="Giá vải" />
            <div className="p-4 grid gap-3">
              <label className={labelCls}>
                Lần chạy
                <select
                  value={activeRow.plan_id}
                  onChange={(e) => setSelectedId(e.target.value)}
                  className={selectCls}
                >
                  {eligible.map((r) => (
                    <option key={r.plan_id} value={r.plan_id}>
                      {r.order_name || r.order_key} · {r.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className={labelCls}>
                Đơn giá (đ/m)
                <input
                  type="text"
                  inputMode="numeric"
                  required
                  placeholder="Nhập đơn giá"
                  aria-invalid={priceInvalid}
                  value={priceText}
                  onChange={(e) => handlePriceChange(e.target.value)}
                  className={inputCls}
                />
                {priceInvalid && (
                  <span role="alert" className="block text-[13px] text-(--danger) font-normal mt-1">
                    Đơn giá phải lớn hơn 0.
                  </span>
                )}
              </label>

              <label className={labelCls}>
                Định mức xưởng (m/bộ)
                <input
                  type="text"
                  inputMode="decimal"
                  placeholder="Không bắt buộc"
                  aria-invalid={normInvalid}
                  value={normText}
                  onChange={(e) => handleNormChange(e.target.value)}
                  className={inputCls}
                />
                {normInvalid && (
                  <span role="alert" className="block text-[13px] text-(--danger) font-normal mt-1">
                    Định mức phải lớn hơn 0.
                  </span>
                )}
              </label>

              {price !== null && diffM !== null && (
                <div className="pt-2 border-t border-(--border) flex justify-between gap-2.5 text-[14px]">
                  <span>{diffM >= 0 ? "Tiết kiệm" : "Tăng thêm"}</span>
                  <span
                    className={`font-(--mono) tabular-nums text-[13px] ${
                      diffM >= 0 ? "text-(--success)" : "text-(--danger)"
                    }`}
                  >
                    {num(Math.abs(diffM), 1)} m · {money(Math.abs(diffM) * price)}
                  </span>
                </div>
              )}
            </div>
          </Panel>
        </div>
      )}
    </>
  );
}
