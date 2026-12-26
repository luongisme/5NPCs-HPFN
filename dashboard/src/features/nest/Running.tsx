import { useEffect, useMemo, useRef, useState } from "react";
import { Square } from "lucide-react";
import type { OptionDetail, PlanStatus, ServerOrder } from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { sizesOf } from "../../lib/order.ts";
import { btnStopCls, Panel, PanelHeader } from "../../components/Controls.tsx";
import { MarkerView } from "../../components/MarkerView.tsx";
import { flattenSpreads, Spreads } from "./Spreads.tsx";

export function Running({
  fileName,
  isSingle,
  totalSeconds,
  status,
  order,
  detail,
  notes,
  disconnected,
  statusError,
  stopping,
  stopError,
  onStop,
}: {
  fileName: string;
  isSingle: boolean;
  totalSeconds: number;
  status: PlanStatus | null;
  order: ServerOrder | null;
  detail: OptionDetail | null;
  notes: string[];
  disconnected: boolean;
  statusError: string | null;
  stopping: boolean;
  stopError: string | null;
  onStop: () => void;
}) {
  const [spreadIdx, setSpreadIdx] = useState(0);
  const seenMarkerIdsRef = useRef<Set<number>>(new Set());

  const blocks = useMemo(
    () => (detail ? flattenSpreads(detail.markers) : []),
    [detail],
  );
  const safeIdx = blocks.length > 0 ? Math.min(spreadIdx, blocks.length - 1) : 0;
  const currentBlock = blocks[safeIdx] ?? null;
  const shownMarker = currentBlock?.marker ?? detail?.markers[0] ?? null;
  const currentMarkerId = shownMarker?.marker_id ?? null;

  const shouldAnimate =
    currentMarkerId !== null && !seenMarkerIdsRef.current.has(currentMarkerId);

  useEffect(() => {
    if (currentMarkerId !== null) {
      seenMarkerIdsRef.current.add(currentMarkerId);
    }
  }, [currentMarkerId]);

  const sizes = useMemo(
    () => (order ? sizesOf(order.pieces) : []),
    [order],
  );

  const isQueued = status?.state === "queued";
  const totalSec = Math.max(1, totalSeconds);
  const elapsedSec = status?.elapsed_s ?? 0;
  const pct = Math.min(100, Math.max(0, (elapsedSec / totalSec) * 100));
  const remainSec = Math.max(0, Math.ceil(totalSec - elapsedSec));

  const bestSummary =
    status?.best !== null && status?.best !== undefined
      ? status.options.find((o) => o.key === status.best) ?? null
      : null;

  return (
    <>
      <div className="flex items-center gap-3 mb-[18px] flex-wrap">
        <h1 className="text-[25px] leading-[1.25] tracking-[-0.025em] font-semibold mr-auto m-0">
          {fileName}
        </h1>
      </div>

      {notes.length > 0 && (
        <p role="status" className="text-[13px] text-(--accent) mb-4 m-0">
          {notes.join(" · ")}
        </p>
      )}

      <div className="grid grid-cols-[minmax(0,1fr)_348px] max-[940px]:grid-cols-1 gap-5 items-start">
        <div className="grid gap-5 grid-cols-1">
          {shownMarker && order && detail ? (
            <MarkerView
              marker={shownMarker}
              pieces={order.pieces}
              width={detail.width}
              sizes={sizes}
              running
              animateDrop={shouldAnimate}
            />
          ) : (
            <Panel>
              <PanelHeader title="Sơ đồ" />
              <div className="paper p-[22px] max-[600px]:p-3 min-h-[300px] flex items-center justify-center">
                <span className="text-[13px] text-(--fg-muted) relative z-10">
                  {isQueued ? `Chờ · thứ ${status?.queue_place ?? 1}` : "Đang tìm sơ đồ đầu tiên…"}
                </span>
                <div className="sweep" aria-hidden="true" />
              </div>
            </Panel>
          )}

          {!isSingle && detail && order && blocks.length > 0 && (
            <Spreads
              detail={detail}
              pieces={order.pieces}
              sizes={sizes}
              selectedIdx={safeIdx}
              onSelect={setSpreadIdx}
            />
          )}
        </div>

        <Panel className="max-[940px]:order-[-1]">
          <PanelHeader
            title={isQueued ? "Đang chờ" : "Đang xếp"}
            meta={isQueued ? `thứ ${status?.queue_place ?? 1}` : `${num(pct)}%`}
          />
          <div className="p-4 grid gap-3">
            {isQueued ? (
              <p className="text-[14px] font-semibold m-0">
                Chờ · thứ {status?.queue_place ?? 1}
              </p>
            ) : (
              <div
                className="h-2 bg-(--border-strong) rounded-full overflow-hidden"
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={Math.round(pct)}
                aria-label="Tiến độ thời gian"
              >
                <i
                  className="block h-full bg-(--primary) transition-[width] duration-200 ease-linear"
                  style={{ width: `${pct}%` }}
                />
              </div>
            )}

            <div className="divide-y divide-(--border)">
              <div className="flex justify-between gap-2.5 py-[9px]">
                <span>Còn lại</span>
                <span className="text-[13px] text-(--fg-muted) font-(--mono) tabular-nums">
                  {num(remainSec)} s
                </span>
              </div>
              <div className="flex justify-between gap-2.5 py-[9px]">
                <span>Tận dụng</span>
                <span className="text-[13px] text-(--primary) font-(--mono) tabular-nums">
                  {bestSummary ? `${num(bestSummary.efficiency, 2)}%` : "–"}
                </span>
              </div>
              <div className="flex justify-between gap-2.5 py-[9px]">
                <span>Tổng vải</span>
                <span className="text-[13px] text-(--fg-muted) font-(--mono) tabular-nums">
                  {bestSummary ? `${num(bestSummary.total_m, isSingle ? 2 : 1)} m` : "–"}
                </span>
              </div>
            </div>

            <button
              type="button"
              className={`${btnStopCls} w-full`}
              onClick={onStop}
              disabled={stopping}
            >
              <Square className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
              {stopping ? "Đang dừng…" : "Dừng sớm"}
            </button>

            {disconnected && (
              <p role="alert" className="text-[13px] text-(--danger) m-0">
                Mất kết nối máy chủ
              </p>
            )}
            {!disconnected && statusError && (
              <p role="alert" className="text-[13px] text-(--danger) m-0">
                {statusError}
              </p>
            )}
            {stopError && (
              <p role="alert" className="text-[13px] text-(--danger) m-0">
                {stopError}
              </p>
            )}
            {status?.warning && (
              <p role="status" className="text-[13px] text-(--accent) m-0">
                {status.warning}
              </p>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}
