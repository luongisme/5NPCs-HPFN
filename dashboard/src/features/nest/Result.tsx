import { useMemo, useState } from "react";
import { ArrowLeft, Pencil } from "lucide-react";
import type { Key, Limits, OptionDetail, PlanStatus, ServerOrder } from "../../lib/api.ts";
import { num } from "../../lib/format.ts";
import { sizesOf } from "../../lib/order.ts";
import { produced } from "../../lib/runs.ts";
import {
  btnCls,
  Panel,
  PanelHeader,
  SizeSwatch,
  StatusPill,
} from "../../components/Controls.tsx";
import { MarkerView } from "../../components/MarkerView.tsx";
import { MarkerEditor, type EditActions } from "../../components/MarkerEditor.tsx";
import { flattenSpreads, Spreads } from "./Spreads.tsx";
import { PlanTable } from "./PlanTable.tsx";
import { Downloads } from "./Downloads.tsx";

const LIMITS: { key: keyof Limits; label: string; show: (v: number) => string }[] = [
  { key: "max_plies", label: "Lớp / bàn", show: (v) => num(v) },
  { key: "max_sets", label: "Bộ / sơ đồ", show: (v) => num(v) },
  { key: "table_len", label: "Dài bàn tối đa", show: (v) => `${num(v / 1000, 2)} m` },
];

export function Result({
  planId,
  fileName,
  isSingle,
  status,
  limits,
  order,
  detail,
  notes,
  loadError,
  onSelectKey,
  actions,
  onEditInput,
}: {
  /** Absent for a single marker, which the server does not store. */
  planId?: string;
  fileName: string;
  isSingle: boolean;
  status: PlanStatus;
  /** What the user typed; null = the software proposed it. */
  limits: Limits | null;
  order: ServerOrder | null;
  detail: OptionDetail | null;
  notes: string[];
  loadError: string | null;
  onSelectKey?: (key: Key) => void;
  actions?: EditActions;
  onEditInput: () => void;
}) {
  const [spreadIdx, setSpreadIdx] = useState(0);
  const [editing, setEditing] = useState(false);

  const sizes = useMemo(() => (order ? sizesOf(order.pieces) : []), [order]);
  const blocks = useMemo(() => (detail ? flattenSpreads(detail.markers) : []), [detail]);
  const safeIdx = blocks.length > 0 ? Math.min(spreadIdx, blocks.length - 1) : 0;
  const shownMarker = blocks[safeIdx]?.marker ?? detail?.markers[0] ?? null;
  const show = (idx: number) => {
    setSpreadIdx(idx);
    setEditing(false);
  };

  const topHeader = (
    <div className="flex items-center gap-3 mb-[18px] flex-wrap">
      <h1 className="text-[22px] leading-[1.25] tracking-[-0.025em] font-semibold mr-auto m-0">
        {fileName}
      </h1>
      <StatusPill state={status.state} />
      <button type="button" className={btnCls} onClick={onEditInput}>
        <ArrowLeft className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
        Sửa dữ liệu
      </button>
    </div>
  );

  if (!detail || !order) {
    const failed = status.state === "failed";
    const text = failed
      ? status.step || "Xếp sơ đồ thất bại."
      : loadError || (status.best === null ? "Chưa có kết quả trước khi dừng." : "Đang tải kết quả…");
    return (
      <>
        {topHeader}
        <Panel className="p-4">
          <p role={failed || loadError ? "alert" : "status"} className={`m-0 ${failed || loadError ? "text-(--danger)" : ""}`}>
            {text}
          </p>
        </Panel>
      </>
    );
  }

  const m = detail.metrics;
  const ordered = order.order.reduce((sum, o) => sum + o.quantity, 0);
  const made = [...produced(detail).values()].reduce((sum, n) => sum + n, 0);
  const wasteArea = m.total_m * (detail.width / 1000) * (1 - m.efficiency / 100);
  const stripItems: { label: string; value: string; hi?: boolean; extra?: string }[] = [
    { label: "Tận dụng", value: `${num(m.efficiency, 2)}%`, hi: true },
    { label: "Vải thừa (WA)", value: `${num(m.waste_m, isSingle ? 2 : 1)} m`, extra: `${num(wasteArea, isSingle ? 2 : 1)} m²` },
    { label: "Số bộ", value: `${num(made)}/${num(ordered)} bộ` },
    { label: "Thời gian", value: `${num(m.minutes, 2)} phút` },
    { label: "Tổng vải", value: `${num(m.total_m, isSingle ? 2 : 1)} m` },
    { label: "Số sơ đồ", value: num(m.markers) },
    ...(isSingle ? [] : [{ label: "Số bàn trải", value: num(m.spreads) }]),
    { label: "Định mức TB", value: `${num(m.avg_m, 3)} m` },
  ];

  return (
    <>
      {topHeader}

      {status.state === "failed" && (
        <p role="alert" className="text-(--danger) mb-4 m-0">
          {status.step}
        </p>
      )}
      {loadError && (
        <p role="alert" className="text-(--danger) mb-4 m-0">
          {loadError}
        </p>
      )}
      {(status.warning || notes.length > 0) && (
        <p role="status" className="text-[13px] text-(--accent) mb-4 m-0">
          {[status.warning, ...notes].filter(Boolean).join(" · ")}
        </p>
      )}

      <section
        className={`bg-(--surface) border border-(--border) rounded-lg grid justify-between gap-x-5 gap-y-3 px-[18px] py-3.5 max-[1180px]:grid-cols-4 max-[600px]:grid-cols-2 ${
          isSingle ? "grid-cols-7" : "grid-cols-8"
        }`}
      >
        {stripItems.map((item) => (
          <dl key={item.label} className="m-0">
            <dt className="text-[13px] text-(--fg-muted)">{item.label}</dt>
            <dd
              className={`m-0 text-[17px] font-(--mono) tabular-nums whitespace-nowrap ${
                item.hi ? "text-(--primary)" : ""
              }`}
            >
              {item.value}
              {item.extra && <span className="block text-[13px] text-(--fg-muted)">{item.extra}</span>}
            </dd>
          </dl>
        ))}
      </section>
      {!isSingle && (
        <p className="flex flex-wrap gap-x-5 gap-y-1 px-[18px] mt-2 mb-0 text-[13px] text-(--fg-muted)">
          {LIMITS.map(({ key, label, show: format }) => {
            const value = detail.proposed[key];
            return (
              <span key={key}>
                {label} <b className="font-(--mono) font-normal text-(--fg)">{value === null ? "–" : format(value)}</b>
                {limits && limits[key] === null && " (đề xuất)"}
              </span>
            );
          })}
        </p>
      )}

      <div className="mt-5 grid grid-cols-[minmax(0,1fr)_348px] max-[940px]:grid-cols-1 gap-5 items-start">
        <div className="grid gap-5 grid-cols-1">
          {shownMarker && editing && actions ? (
            <MarkerEditor
              key={`${detail.key}-${shownMarker.marker_id}`}
              actions={actions}
              mode={detail.mode}
              marker={shownMarker}
              pieces={order.pieces}
              width={detail.width}
              sizes={sizes}
              onCancel={() => setEditing(false)}
              onSaved={() => setEditing(false)}
            />
          ) : shownMarker ? (
            <MarkerView
              marker={shownMarker}
              pieces={order.pieces}
              width={detail.width}
              sizes={sizes}
              headerExtra={
                <button type="button" className={btnCls} onClick={() => setEditing(true)}>
                  <Pencil className="w-[16px] h-[16px] shrink-0" aria-hidden="true" />
                  Chỉnh
                </button>
              }
            />
          ) : null}

          {!isSingle && (
            <Spreads
              detail={detail}
              pieces={order.pieces}
              sizes={sizes}
              selectedIdx={safeIdx}
              onSelect={show}
            />
          )}
          {!isSingle && (
            <PlanTable
              detail={detail}
              order={order}
              sizes={sizes}
              shownId={shownMarker?.marker_id ?? null}
              onShow={(id) => show(blocks.findIndex((b) => b.marker.marker_id === id))}
            />
          )}
        </div>

        <div className="grid gap-5 grid-cols-1">
          {!isSingle && (
            <Panel>
              <PanelHeader title="Phương án" />
              <div className="p-4 grid gap-2">
                {status.options.map((opt) => {
                  const active = opt.key === detail.key;
                  return (
                    <button
                      key={opt.key}
                      type="button"
                      disabled={!opt.valid}
                      aria-pressed={active}
                      onClick={() => {
                        show(0);
                        onSelectKey?.(opt.key);
                      }}
                      className={`inline-flex items-center justify-between w-full min-h-[42px] px-3.5 py-2 rounded-md border text-[14px] font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-default ${
                        active
                          ? "bg-(--primary-soft) border-(--primary) text-(--primary)"
                          : "bg-(--surface) border-(--border-strong) text-(--fg) enabled:hover:bg-(--surface-muted)"
                      }`}
                    >
                      <span className="text-left">
                        {opt.key} · {num(opt.markers)} sơ đồ
                        <span className="block text-[13px] font-normal text-(--fg-muted)">
                          {opt.key === status.best ? "Tốt nhất" : opt.same_as ? `Giống ${opt.same_as}` : opt.name}
                          {opt.edited && " · đã chỉnh"}
                        </span>
                      </span>
                      <span className="text-right text-[13px] font-normal font-(--mono) tabular-nums">
                        {opt.valid ? `${num(opt.efficiency, 2)}%` : "Không hợp lệ"}
                        <span className="block text-(--fg-muted)">{num(opt.total_m, 1)} m</span>
                      </span>
                    </button>
                  );
                })}
              </div>
            </Panel>
          )}

          <Panel>
            <PanelHeader title="Định mức từng cỡ" />
            <div className="px-4 py-1.5 divide-y divide-(--border)">
              {m.per_size_m.map((item) => (
                <div key={item.size} className="flex justify-between gap-2.5 py-[9px]">
                  <span className="inline-flex items-center">
                    <SizeSwatch size={item.size} sizes={sizes} />
                    {item.size}
                  </span>
                  <span className="text-[13px] text-(--fg-muted) font-(--mono) tabular-nums">
                    {num(item.m, 3)} m
                  </span>
                </div>
              ))}
            </div>
          </Panel>

          <Downloads
            planId={planId}
            fileName={fileName}
            detail={detail}
            marker={shownMarker}
            pieces={order.pieces}
          />
        </div>
      </div>
    </>
  );
}
