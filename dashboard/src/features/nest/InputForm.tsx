import { useState, type ChangeEvent, type Dispatch, type DragEvent, type FormEvent, type SetStateAction } from "react";
import { Play, Upload } from "lucide-react";
import {
  ApiError,
  createPlan,
  renamePlan,
  startNest,
  uploadOrder,
  waitNest,
  type Limits,
  type Mode,
  type Ratio,
  type ServerOrder,
} from "../../lib/api.ts";
import { parseBig } from "../../lib/format.ts";
import { pieceKey } from "../../lib/geometry.ts";
import { parseOrder, sizesOf, toServerOrder, type Parsed } from "../../lib/order.ts";
import { runName, type RunKind } from "../../lib/runs.ts";
import {
  btnCls,
  btnPrimaryCls,
  inputCls,
  labelCls,
  Panel,
  PanelHeader,
  SegmentedControl,
  SizeSwatch,
} from "../../components/Controls.tsx";
import type { AngleChoice } from "./Pieces.tsx";
import { lengthLimit, pliesLimit } from "../marker/layout";

export type TimePreset = "fast" | "std" | "own";

export type FormDraft = {
  fileName: string;
  parsed: Parsed;
  kind: RunKind;
  orderQty: Record<string, string>;
  singleQty: Record<string, string>;
  width: string;
  length: string;
  dir: Mode;
  maxPlies: string;
  maxSets: string;
  timePreset: TimePreset;
  ownMinutes: string;
  angles: Record<string, AngleChoice>;
};

export type SingleJob = {
  fileName: string;
  order_id: string;
  order: ServerOrder;
  mode: Mode;
  ratio: Ratio;
  table_len: number | null;
  seconds: number;
};

const MAX_SINGLE = 12;
const SUGGEST_S = 10;
const MAX_BYTES = 10 * 1024 * 1024;

export function draftFrom(fileName: string, parsed: Parsed): FormDraft {
  const sizes = sizesOf(parsed.data.pieces);
  const orderQty: Record<string, string> = {};
  const singleQty: Record<string, string> = {};
  sizes.forEach((s, i) => {
    const qty = parsed.data.order[s] ?? 0;
    orderQty[s] = String(qty);
    singleQty[s] = i === 0 ? "1" : "0";
  });
  return {
    fileName,
    parsed,
    kind: parsed.hasOrder ? "order" : "single",
    orderQty,
    singleQty,
    width: parsed.hasWidth ? String(parsed.data.W) : "1500",
    length: String(Math.min(parsed.length ?? lengthLimit, lengthLimit)),
    dir: "set",
    maxPlies: String(pliesLimit),
    maxSets: "",
    timePreset: "std",
    ownMinutes: "10",
    angles: {},
  };
}

function parseOptionalPosInt(text: string): { ok: true; value: number | null } | { ok: false } {
  const trimmed = text.trim();
  if (trimmed === "") return { ok: true, value: null };
  if (!/^\d+$/.test(trimmed)) return { ok: false };
  const v = Number(trimmed);
  if (!Number.isSafeInteger(v) || v <= 0) return { ok: false };
  return { ok: true, value: v };
}

function parseWholeQty(text: string): number | null {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  if (!/^\d+$/.test(trimmed)) return null;
  const v = Number(trimmed);
  return Number.isSafeInteger(v) && v >= 0 ? v : null;
}

const KIND_OPTIONS: { value: RunKind; label: string }[] = [
  { value: "order", label: "Cả đơn" },
  { value: "single", label: "Một sơ đồ" },
];

const DIR_OPTIONS: { value: Mode; label: string }[] = [
  { value: "one", label: "1 chiều" },
  { value: "set", label: "Mỗi bộ" },
  { value: "free", label: "Tự do" },
];

const TIME_OPTIONS: { value: TimePreset; label: string }[] = [
  { value: "fast", label: "Nhanh 1p" },
  { value: "std", label: "Tiêu chuẩn 5p" },
  { value: "own", label: "Tùy chỉnh" },
];

export function InputForm({
  draft,
  onChange,
  onPlan,
  onSingle,
}: {
  draft: FormDraft;
  onChange: Dispatch<SetStateAction<FormDraft | null>>;
  onPlan: (planId: string, warnings: string[]) => void;
  onSingle: (job: SingleJob) => void;
}) {
  const [fileErrors, setFileErrors] = useState<string[]>([]);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [suggesting, setSuggesting] = useState(false);

  const sizes = sizesOf(draft.parsed.data.pieces);
  const qtyMap = draft.kind === "single" ? draft.singleQty : draft.orderQty;
  const isSingle = draft.kind === "single";

  // Validate quantities.
  const parsedQty: Record<string, number> = {};
  let qtyError: string | null = null;
  let totalSets = 0;
  for (const s of sizes) {
    const v = parseWholeQty(qtyMap[s] ?? "");
    if (v === null) {
      qtyError = `Cỡ ${s} phải là số nguyên không âm.`;
      break;
    }
    parsedQty[s] = v;
    totalSets += v;
  }
  if (!qtyError) {
    if (totalSets < 1) {
      qtyError = "Cần ít nhất 1 bộ.";
    } else if (isSingle && totalSets > MAX_SINGLE) {
      qtyError = `Một sơ đồ tối đa ${MAX_SINGLE} bộ.`;
    }
  }

  // Validate fabric width and optional length.
  const widthVal = parseBig(draft.width);
  const widthError = widthVal === null ? "Rộng phải là số lớn hơn 0." : null;
  const lenTrimmed = draft.length.trim();
  const lenVal = lenTrimmed === "" ? lengthLimit : parseBig(draft.length);
  const lenError = lenTrimmed !== "" && lenVal === null ? "Dài phải là số lớn hơn 0."
    : lenVal !== null && lenVal > lengthLimit ? `Bàn dài nhiều nhất ${lengthLimit} mm.` : null;

  // Validate order-only limits.
  const pliesRes = isSingle ? { ok: true as const, value: 1 } : parseOptionalPosInt(draft.maxPlies.trim() || String(pliesLimit));
  const setsRes = isSingle
    ? { ok: true as const, value: totalSets }
    : parseOptionalPosInt(draft.maxSets);
  const pliesError = !pliesRes.ok ? "Số lớp phải là số nguyên dương."
    : pliesRes.value !== null && pliesRes.value > pliesLimit ? `Nhiều nhất ${pliesLimit} lớp mỗi bàn.` : null;
  const setsError = setsRes.ok ? null : "Số bộ / sơ đồ phải là số nguyên dương.";

  // Validate run time.
  let maxMinutes = draft.timePreset === "fast" ? 1 : 5;
  let timeError: string | null = null;
  if (draft.timePreset === "own") {
    const trimmed = draft.ownMinutes.trim();
    if (!/^\d+$/.test(trimmed)) {
      timeError = "Số phút phải là số nguyên từ 1 đến 60.";
    } else {
      const m = Number(trimmed);
      if (!Number.isSafeInteger(m) || m < 1 || m > 60) {
        timeError = "Số phút phải từ 1 đến 60.";
      } else {
        maxMinutes = m;
      }
    }
  }

  const hasError = Boolean(
    qtyError || widthError || lenError || pliesError || setsError || timeError,
  );

  const loadFile = async (file: File) => {
    setSubmitError(null);
    if (!file.name.toLowerCase().endsWith(".json") && file.type !== "application/json") {
      setFileErrors(["Chỉ nhận tệp .json."]);
      return;
    }
    if (file.size > MAX_BYTES) {
      setFileErrors(["Tệp vượt quá 10 MB."]);
      return;
    }
    let text: string;
    try {
      text = await file.text();
    } catch {
      setFileErrors(["Không đọc được tệp."]);
      return;
    }
    const res = parseOrder(text);
    if (!res.ok) {
      setFileErrors(res.errors);
      return;
    }
    setFileErrors([]);
    onChange(draftFrom(file.name, res.value));
  };

  const onFileInput = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) void loadFile(file);
  };

  const onDrop = (e: DragEvent<HTMLElement>) => {
    e.preventDefault();
    setDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) void loadFile(file);
  };

  const updateQty = (size: string, val: string) => {
    if (isSingle) {
      onChange({ ...draft, singleQty: { ...draft.singleQty, [size]: val } });
    } else {
      onChange({ ...draft, orderQty: { ...draft.orderQty, [size]: val } });
    }
  };

  /** The server tries its starting mixes and returns the most efficient one. */
  const suggest = async () => {
    if (widthVal === null || lenError) return;
    setSuggesting(true);
    setSubmitError(null);
    try {
      const wanted = Object.fromEntries(sizes.map((s) => [s, parseWholeQty(draft.orderQty[s] ?? "") || 0]));
      const any = Object.values(wanted).some((n) => n > 0);
      const qty = any ? wanted : Object.fromEntries(sizes.map((s) => [s, 1]));
      const { order_id } = await uploadOrder(toServerOrder(draft.parsed.data, qty, widthVal));
      const { nest_id } = await startNest({
        order_id,
        mode: draft.dir,
        ratio: null,
        max_sets: MAX_SINGLE,
        table_len: lenVal,
        seconds: SUGGEST_S,
      });
      const { ratio } = await waitNest(nest_id);
      const singleQty = Object.fromEntries(
        sizes.map((s) => [s, String(ratio.find((r) => r.size === s)?.sets ?? 0)]),
      );
      // The form may have changed while the server worked.
      onChange((prev) => (prev?.parsed === draft.parsed ? { ...prev, singleQty } : prev));
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Không gợi ý được số bộ.");
    } finally {
      setSuggesting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (hasError || submitting || widthVal === null) return;
    setSubmitting(true);
    setSubmitError(null);

    try {
      const serverOrder = await uploadOrder(
        toServerOrder(draft.parsed.data, parsedQty, widthVal),
      );
      const limits: Limits = {
        max_plies: pliesRes.ok ? pliesRes.value : null,
        max_sets: setsRes.ok ? setsRes.value : null,
        table_len: lenVal,
      };
      if (isSingle) {
        onSingle({
          fileName: draft.fileName,
          order_id: serverOrder.order_id,
          // The server drops the pieces of sizes set to 0; keep them so the run can be edited again.
          order: { ...serverOrder, pieces: draft.parsed.data.pieces },
          mode: draft.dir,
          ratio: serverOrder.order.map((o) => ({ size: o.size, sets: o.quantity })),
          table_len: lenVal,
          seconds: maxMinutes * 60,
        });
        return;
      }

      const angles =
        draft.dir === "free"
          ? draft.parsed.data.pieces.flatMap((p) => {
              const choice = draft.angles[pieceKey(p.size, p.id)];
              return choice === 0 || choice === 180
                ? [{ size: p.size, id: p.id, angle: choice }]
                : [];
            })
          : [];

      const { plan_id } = await createPlan({
        order_id: serverOrder.order_id,
        order_name: draft.fileName,
        mode: draft.dir,
        limits,
        angles,
        max_minutes: maxMinutes,
      });

      // A failed rename must not stop the run.
      await renamePlan(plan_id, runName("order", totalSets)).catch(() => {});

      onPlan(plan_id, serverOrder.warnings);
    } catch (err) {
      setSubmitError(err instanceof ApiError ? err.message : "Không bắt đầu được lần chạy.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Panel className={`max-[940px]:order-[-1] ${dragging ? "ring-2 ring-(--primary)" : ""}`}>
      <PanelHeader title="Dữ liệu đầu vào" />
      <form
        className="p-4 grid gap-4"
        onSubmit={(e) => void handleSubmit(e)}
        onDragOver={(e) => {
          e.preventDefault();
          if (!dragging) setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        noValidate
      >
        <div>
          <label htmlFor="hpfn-file" className={labelCls}>
            Tệp
          </label>
          <div className="grid grid-cols-[1fr_auto] gap-2 items-end">
            <input
              id="hpfn-file"
              type="text"
              value={draft.fileName}
              readOnly
              className={inputCls}
            />
            <label className={`upload-label ${btnCls}`}>
              <Upload className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
              Tải lên
              <input
                type="file"
                accept=".json,application/json"
                onChange={onFileInput}
                className="sr-only"
              />
            </label>
          </div>
          {fileErrors.length > 0 && (
            <div role="alert" className="text-[13px] text-(--danger) mt-1.5">
              {fileErrors.join(" ")}
            </div>
          )}
        </div>

        <SegmentedControl
          legend="Chạy"
          value={draft.kind}
          options={KIND_OPTIONS}
          onChange={(kind) => onChange({ ...draft, kind })}
        />

        <div>
          <span className="block font-semibold text-[13px]">
            Số bộ từng cỡ
            {isSingle && (
              <button
                type="button"
                className="float-right border-0 bg-transparent p-0 text-(--primary) font-semibold cursor-pointer hover:underline disabled:opacity-60 disabled:cursor-default"
                disabled={suggesting || submitting || widthVal === null || lenError !== null}
                onClick={() => void suggest()}
              >
                {suggesting ? `Đang thử… ${SUGGEST_S} s` : "Gợi ý"}
              </button>
            )}
            {!isSingle && draft.parsed.hasOrder && (
              <span className="float-right text-(--success) font-normal">Từ tệp</span>
            )}
          </span>
          <div
            className={`grid gap-2 mt-1.5 ${
              sizes.length <= 4 ? "grid-cols-4" : "grid-cols-[repeat(auto-fit,minmax(64px,1fr))]"
            }`}
          >
            {sizes.map((s) => (
              <label key={s} className="block text-[13px] font-semibold">
                <span className="inline-flex items-center">
                  <SizeSwatch size={s} sizes={sizes} />
                  {s}
                </span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={qtyMap[s] ?? "0"}
                  aria-label={`Số bộ cỡ ${s}`}
                  aria-invalid={parseWholeQty(qtyMap[s] ?? "") === null}
                  onChange={(e) => updateQty(s, e.target.value)}
                  className={inputCls}
                />
              </label>
            ))}
          </div>
          {qtyError && (
            <p role="alert" className="text-[13px] text-(--danger) mt-1.5 m-0">
              {qtyError}
            </p>
          )}
        </div>

        <div>
          <span className="block font-semibold text-[13px]">
            Khổ vải (mm)
            {(draft.parsed.hasWidth || draft.parsed.length !== null) && (
              <span className="float-right text-(--success) font-normal">Từ tệp</span>
            )}
          </span>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block text-[13px] text-(--fg-muted) mt-1.5">
                Dài bàn tối đa
                <input
                type="text"
                inputMode="decimal"
                aria-invalid={lenError !== null}
                placeholder={"Tối đa " + lengthLimit}
                value={draft.length}
                onChange={(e) => onChange({ ...draft, length: e.target.value })}
                className={inputCls}
              />
              </label>
              {lenError && (
                <p role="alert" className="text-[13px] text-(--danger) mt-1 m-0">
                  {lenError}
                </p>
              )}
            </div>
            <div>
              <label className="block text-[13px] text-(--fg-muted) mt-1.5">
                Rộng
                <input
                type="text"
                inputMode="decimal"
                aria-invalid={widthError !== null}
                readOnly={draft.parsed.hasWidth}
                value={draft.width}
                onChange={(e) => onChange({ ...draft, width: e.target.value })}
                className={inputCls}
              />
              </label>
              {widthError && (
                <p role="alert" className="text-[13px] text-(--danger) mt-1 m-0">
                  {widthError}
                </p>
              )}
            </div>
          </div>
        </div>

        <SegmentedControl
          legend="Chiều"
          value={draft.dir}
          options={DIR_OPTIONS}
          onChange={(dir) => onChange({ ...draft, dir })}
        />

        {!isSingle && (
          <div>
            <span className="block font-semibold text-[13px]">Giới hạn</span>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[13px] text-(--fg-muted) mt-1.5">
                Lớp / bàn
                <input
                  type="text"
                  inputMode="numeric"
                  aria-invalid={pliesError !== null}
                  placeholder={"Tối đa " + pliesLimit}
                  value={draft.maxPlies}
                  onChange={(e) => onChange({ ...draft, maxPlies: e.target.value })}
                  className={inputCls}
                />
              </label>
                {pliesError && (
                  <p role="alert" className="text-[13px] text-(--danger) mt-1 m-0">
                    {pliesError}
                  </p>
                )}
              </div>
              <div>
                <label className="block text-[13px] text-(--fg-muted) mt-1.5">
                Bộ / sơ đồ
                <input
                  type="text"
                  inputMode="numeric"
                  aria-invalid={setsError !== null}
                  placeholder="Tự đề xuất"
                  value={draft.maxSets}
                  onChange={(e) => onChange({ ...draft, maxSets: e.target.value })}
                  className={inputCls}
                />
              </label>
                {setsError && (
                  <p role="alert" className="text-[13px] text-(--danger) mt-1 m-0">
                    {setsError}
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        <div>
          <SegmentedControl
            legend="Thời gian"
            value={draft.timePreset}
            options={TIME_OPTIONS}
            onChange={(timePreset) => onChange({ ...draft, timePreset })}
          />
          {draft.timePreset === "own" && (
            <>
              <input
                type="text"
                inputMode="numeric"
                aria-label="Số phút"
                aria-invalid={timeError !== null}
                value={draft.ownMinutes}
                onChange={(e) => onChange({ ...draft, ownMinutes: e.target.value })}
                className={inputCls}
              />
              {timeError && (
                <p role="alert" className="text-[13px] text-(--danger) mt-1 m-0">
                  {timeError}
                </p>
              )}
            </>
          )}
        </div>

        <button type="submit" className={btnPrimaryCls} disabled={hasError || submitting || suggesting}>
          <Play className="w-[18px] h-[18px] shrink-0" aria-hidden="true" />
          {submitting ? "Đang gửi…" : "Chạy xếp"}
        </button>

        {submitError && (
          <p role="alert" className="text-[13px] text-(--danger) m-0">
            {submitError}
          </p>
        )}
      </form>
    </Panel>
  );
}
