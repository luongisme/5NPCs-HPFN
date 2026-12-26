import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  ApiError,
  type CheckResult,
  type Marker,
  type Mode,
  type Placed,
  type ServerPiece,
} from "../lib/api.ts";
import { num } from "../lib/format.ts";
import { arrowPath, bounds, pieceIndex, pieceKey, place } from "../lib/geometry.ts";
import {
  btnCls,
  btnPrimaryCls,
  Panel,
  PanelHeader,
  pointsToString,
  SizeSwatch,
  sizeFillVar,
  sizeStrokeVar,
} from "./Controls.tsx";

type DragState = {
  index: number;
  pointerId: number;
  el: SVGGElement;
  startClientX: number;
  startClientY: number;
  scale: number;
  minX: number;
  minY: number;
  maxY: number;
  dx: number;
  dy: number;
};

export type EditActions = {
  check: (placements: Placed[], signal: AbortSignal, markerId: number) => Promise<CheckResult>;
  /** Nests the unlocked pieces again; locked ones keep their exact place. */
  renest: (placements: Placed[], signal: AbortSignal, markerId: number) => Promise<Marker>;
  save: (marker: Marker, placements: Placed[], signal: AbortSignal) => Promise<void>;
};

const PROBLEMS: Record<string, string> = {
  overlap: "Mảnh chồng nhau",
  outside: "Mảnh vượt khổ vải",
  direction: "Sai hướng theo chế độ đang chọn",
  duplicate: "Trùng mảnh",
  set: "Mảnh nằm sai bộ",
  surplus: "Thừa mảnh",
  shape: "Mảnh sai hình",
  too_long: "Dài quá bàn",
  too_many_sets: "Quá số bộ mỗi sơ đồ",
};

function summarizeCheck(res: CheckResult): string {
  const msgs = new Set<string>();
  for (const p of res.problems) {
    msgs.add(PROBLEMS[p.kind] ?? "Sơ đồ có lỗi");
  }
  for (const inc of res.incomplete_sets) {
    const missing = inc.missing.length > 0 ? `: ${inc.missing.join(", ")}` : "";
    msgs.add(`Bộ ${inc.set_id} (${inc.size}) thiếu mảnh${missing}`);
  }
  if (msgs.size === 0) return "Sơ đồ chưa hợp lệ.";
  const text = [...msgs].join(" · ");
  return res.more_problems ? `${text} (và lỗi khác)` : text;
}

function clampDelta(
  minX: number,
  minY: number,
  maxY: number,
  width: number,
  rawDx: number,
  rawDy: number,
): [number, number] {
  let dx = Math.max(-minX, rawDx);
  let dy = Math.max(-minY, Math.min(width - maxY, rawDy));
  dx = Math.round(dx * 10) / 10;
  dy = Math.round(dy * 10) / 10;
  if (minX + dx < 0) dx = Math.ceil(-minX * 10) / 10;
  if (minY + dy < 0) dy = Math.ceil(-minY * 10) / 10;
  if (maxY + dy > width) dy = Math.floor((width - maxY) * 10) / 10;
  return [dx, dy];
}

export function MarkerEditor({
  actions,
  mode,
  marker,
  pieces,
  width,
  sizes,
  onCancel,
  onSaved,
}: {
  actions: EditActions;
  mode: Mode;
  marker: Marker;
  pieces: ServerPiece[];
  width: number;
  sizes: string[];
  onCancel: () => void;
  onSaved: () => void;
}) {
  const [placements, setPlacements] = useState<Placed[]>(() =>
    marker.placements.map((p) => ({ ...p })),
  );
  const [dirty, setDirty] = useState(false);
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [checkResult, setCheckResult] = useState<CheckResult | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [renesting, setRenesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const checkAbortRef = useRef<AbortController | null>(null);
  const saveAbortRef = useRef<AbortController | null>(null);

  const idx = useMemo(() => pieceIndex(pieces), [pieces]);

  useEffect(() => {
    return () => {
      checkAbortRef.current?.abort();
      saveAbortRef.current?.abort();
    };
  }, []);

  const shapes = useMemo(() => {
    let maxX = marker.length_m * 1000;
    const list = placements.map((p, i) => {
      const def = idx.get(pieceKey(p.size, p.piece_id));
      if (!def) {
        return {
          key: `${p.set_id}-${p.size}-${p.piece_id}-${p.copy}`,
          index: i,
          placement: p,
          points: "",
          arrow: "",
          box: { x: 0, y: 0, w: 0, h: 0 },
        };
      }
      const world = place(def.vertices, p);
      const box = bounds(world);
      if (box.x + box.w > maxX) maxX = box.x + box.w;
      return {
        key: `${p.set_id}-${p.size}-${p.piece_id}-${p.copy}`,
        index: i,
        placement: p,
        points: pointsToString(world),
        arrow: arrowPath(world, p.angle),
        box,
      };
    });
    return { list, maxX };
  }, [placements, idx, marker.length_m]);

  const problemIndices = useMemo(() => {
    const set = new Set<number>();
    if (!checkResult) return set;
    for (const prob of checkResult.problems) {
      if (prob.a !== undefined) set.add(prob.a);
      if (prob.b !== undefined) set.add(prob.b);
    }
    return set;
  }, [checkResult]);

  const runCheck = useCallback(
    (next: Placed[]) => {
      checkAbortRef.current?.abort();
      const controller = new AbortController();
      checkAbortRef.current = controller;
      setChecking(true);
      setCheckError(null);
      setSaveError(null);

      actions
        .check(next, controller.signal, marker.marker_id)
        .then((res) => {
          if (controller.signal.aborted) return;
          setCheckResult(res);
          setChecking(false);
        })
        .catch((err) => {
          if (controller.signal.aborted) return;
          setChecking(false);
          setCheckError(
            err instanceof ApiError ? err.message : "Không kiểm tra được sơ đồ.",
          );
        });
    },
    [actions, marker.marker_id],
  );

  const busy = saving || renesting;
  const apply = (next: Placed[]) => {
    setPlacements(next);
    setDirty(true);
    runCheck(next);
  };
  const toggleLock = (index: number) => {
    setDirty(true);
    setPlacements(placements.map((p, i) => (i === index ? { ...p, locked: !p.locked } : p)));
  };
  /** Half a turn around the middle of the piece, so it stays in place. */
  const turn = (index: number) => {
    const { box } = shapes.list[index];
    apply(
      placements.map((p, i) =>
        i === index
          ? { ...p, angle: p.angle === 0 ? 180 : 0, tx: 2 * box.x + box.w - p.tx, ty: 2 * box.y + box.h - p.ty }
          : p,
      ),
    );
  };
  const renest = async () => {
    const controller = new AbortController();
    saveAbortRef.current = controller;
    setRenesting(true);
    setSaveError(null);
    try {
      const next = await actions.renest(placements, controller.signal, marker.marker_id);
      setPicked(null);
      apply(next.placements);
    } catch (err) {
      if (!controller.signal.aborted) setSaveError(err instanceof Error ? err.message : "Không giác lại được.");
    } finally {
      setRenesting(false);
    }
  };

  const commitDelta = useCallback(
    (index: number, rawDx: number, rawDy: number) => {
      const target = shapes.list[index];
      if (!target) return;
      const [dx, dy] = clampDelta(
        target.box.x,
        target.box.y,
        target.box.y + target.box.h,
        width,
        rawDx,
        rawDy,
      );
      if (dx === 0 && dy === 0) return;
      const next = placements.map((p, i) =>
        i === index
          ? {
              ...p,
              tx: Math.round((p.tx + dx) * 1000) / 1000,
              ty: Math.round((p.ty + dy) * 1000) / 1000,
            }
          : p,
      );
      setPlacements(next);
      setDirty(true);
      runCheck(next);
    },
    [placements, runCheck, shapes.list, width],
  );

  const onPointerDown = (index: number) => (e: ReactPointerEvent<SVGGElement>) => {
    if (e.button !== 0 || busy) return;
    setPicked(index);
    if (placements[index].locked) return;
    const svg = svgRef.current;
    const target = shapes.list[index];
    if (!svg || !target) return;
    const ctm = svg.getScreenCTM();
    if (!ctm || ctm.a === 0) return;

    e.preventDefault();
    e.currentTarget.focus({ preventScroll: true });
    e.currentTarget.setPointerCapture(e.pointerId);
    dragRef.current = {
      index,
      pointerId: e.pointerId,
      el: e.currentTarget,
      startClientX: e.clientX,
      startClientY: e.clientY,
      scale: 1 / ctm.a,
      minX: target.box.x,
      minY: target.box.y,
      maxY: target.box.y + target.box.h,
      dx: 0,
      dy: 0,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<SVGGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rawDx = (e.clientX - drag.startClientX) * drag.scale;
    const rawDy = -(e.clientY - drag.startClientY) * drag.scale;
    const [dx, dy] = clampDelta(drag.minX, drag.minY, drag.maxY, width, rawDx, rawDy);
    drag.dx = dx;
    drag.dy = dy;
    drag.el.setAttribute("transform", `translate(${dx} ${dy})`);
  };

  const finishDrag = (e: ReactPointerEvent<SVGGElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    dragRef.current = null;
    drag.el.removeAttribute("transform");
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (drag.dx !== 0 || drag.dy !== 0) {
      commitDelta(drag.index, drag.dx, drag.dy);
    }
  };

  const onPieceKeyDown = (index: number) => (e: ReactKeyboardEvent<SVGGElement>) => {
    if (busy) return;
    if (e.key.toLowerCase() === "k") return toggleLock(index);
    if (e.key.toLowerCase() === "x" && mode === "free" && !placements[index].locked) return turn(index);
    if (placements[index].locked) return;
    const step = e.shiftKey ? 10 : 1;
    if (e.key === "ArrowLeft") {
      e.preventDefault();
      commitDelta(index, -step, 0);
    } else if (e.key === "ArrowRight") {
      e.preventDefault();
      commitDelta(index, step, 0);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      commitDelta(index, 0, step);
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      commitDelta(index, 0, -step);
    }
  };

  const hasProblem =
    checkResult !== null &&
    (!checkResult.ok ||
      checkResult.problems.length > 0 ||
      checkResult.incomplete_sets.length > 0);
  const canSave = !busy && !checking && !checkError && !hasProblem;

  const handleSave = async () => {
    if (!canSave) return;
    if (!dirty) {
      onCancel();
      return;
    }
    saveAbortRef.current?.abort();
    const controller = new AbortController();
    saveAbortRef.current = controller;
    setSaving(true);
    setSaveError(null);
    try {
      await actions.save(marker, placements, controller.signal);
      if (controller.signal.aborted) return;
      onSaved();
    } catch (err) {
      if (controller.signal.aborted) return;
      setSaving(false);
      setSaveError(err instanceof Error ? err.message : "Không lưu được sơ đồ.");
    }
  };

  const shownLengthM = checkResult ? checkResult.length_m : marker.length_m;
  const shownEff = checkResult ? checkResult.efficiency : marker.efficiency;
  const safeWidth = Math.max(1, width);
  const viewLengthMm = Math.max(1, shownLengthM * 1000, shapes.maxX);
  const wide = viewLengthMm > safeWidth;

  const lockedCount = placements.filter((p) => p.locked).length;
  let statusText = "Kéo mảnh để dời, chọn mảnh để khóa.";
  let isErrorMsg = false;
  if (saveError) {
    statusText = saveError;
    isErrorMsg = true;
  } else if (renesting) {
    statusText = "Đang giác lại phần chưa khóa…";
  } else if (checking) {
    statusText = "Đang kiểm tra…";
  } else if (checkError) {
    statusText = checkError;
    isErrorMsg = true;
  } else if (checkResult && hasProblem) {
    statusText = summarizeCheck(checkResult);
    isErrorMsg = true;
  } else if (checkResult && checkResult.ok) {
    statusText = "Sơ đồ hợp lệ, có thể lưu.";
  }

  return (
    <Panel>
      <PanelHeader
        title={`Sơ đồ ${marker.marker_id}`}
        meta={`${num(shownLengthM, 2)} m · ${num(shownEff, 1)}%`}
      >
        {picked !== null && (
          <>
            {mode === "free" && (
              <button
                type="button"
                className={btnCls}
                disabled={busy || placements[picked].locked}
                onClick={() => turn(picked)}
              >
                Xoay 180°
              </button>
            )}
            <button type="button" className={btnCls} disabled={busy} onClick={() => toggleLock(picked)}>
              {placements[picked].locked ? "Mở khóa" : "Khóa"}
            </button>
          </>
        )}
        <button
          type="button"
          className={btnCls}
          disabled={busy || lockedCount === placements.length}
          onClick={() => void renest()}
        >
          {renesting ? "Đang giác…" : "Giác lại"}
        </button>
        <button type="button" className={btnCls} onClick={onCancel} disabled={saving}>
          Hủy
        </button>
        <button
          type="button"
          className={btnPrimaryCls}
          onClick={() => void handleSave()}
          disabled={!canSave}
        >
          {saving ? "Đang lưu…" : "Lưu"}
        </button>
      </PanelHeader>
      <div className="paper p-[22px] max-[600px]:p-3 max-[600px]:overflow-x-auto">
        <div
          className="mx-auto"
          style={{ width: `min(100%, calc(56vh * ${viewLengthMm / safeWidth}))` }}
        >
          <div className="dim-line text-[13px] text-(--fg-muted) font-(--mono) tabular-nums mb-2">
            {num(Math.round(shownLengthM * 1000))} × {num(Math.round(safeWidth))} mm
          </div>
          <svg
            ref={svgRef}
            viewBox={`0 0 ${viewLengthMm} ${safeWidth}`}
            role="application"
            aria-label={`Chỉnh sửa sơ đồ ${marker.marker_id}`}
            className={`marker-svg block w-full bg-(--sheet-bg) outline outline-1 outline-(--border-strong) touch-none ${
              wide ? "max-[600px]:min-w-[640px]" : ""
            }`}
          >
            <g transform={`translate(0 ${safeWidth}) scale(1 -1)`}>
              {shapes.list.map((s) => {
                if (!s.points) return null;
                const bad = problemIndices.has(s.index);
                const { locked } = s.placement;
                const fill = bad
                  ? "var(--danger-soft)"
                  : locked
                    ? "var(--surface-muted)"
                    : sizeFillVar(s.placement.size, sizes);
                const stroke = bad ? "var(--danger)" : sizeStrokeVar(s.placement.size, sizes);
                return (
                  <g
                    key={s.key}
                    tabIndex={0}
                    role="button"
                    aria-pressed={s.index === picked}
                    aria-label={`Mảnh ${s.placement.piece_id} cỡ ${s.placement.size}, bộ ${s.placement.set_id}${locked ? ", đã khóa" : ""}`}
                    className={`edit-piece ${locked ? "cursor-pointer" : "cursor-grab active:cursor-grabbing"}`}
                    onFocus={() => setPicked(s.index)}
                    onPointerDown={onPointerDown(s.index)}
                    onPointerMove={onPointerMove}
                    onPointerUp={finishDrag}
                    onPointerCancel={finishDrag}
                    onKeyDown={onPieceKeyDown(s.index)}
                  >
                    <polygon
                      points={s.points}
                      style={{
                        fill,
                        stroke,
                        strokeWidth: s.index === picked ? 3 : bad || locked ? 2 : 1,
                        strokeDasharray: locked ? "5 3" : undefined,
                      }}
                    />
                    {s.arrow && (
                      <path
                        d={s.arrow}
                        fill="none"
                        style={{ stroke }}
                        strokeWidth={7}
                        strokeLinecap="round"
                      />
                    )}
                  </g>
                );
              })}
            </g>
          </svg>
        </div>
      </div>
      <div className="flex flex-wrap gap-x-[18px] gap-y-2 px-4 py-3 border-t border-(--border) text-[13px] items-center">
        <span
          role={isErrorMsg ? "alert" : "status"}
          className={isErrorMsg ? "text-(--danger)" : "text-(--fg)"}
        >
          {statusText}
        </span>
        {lockedCount > 0 && <span>Đã khóa {lockedCount}</span>}
        {marker.ratio
          .filter((r) => r.sets > 0)
          .map((r) => (
            <span key={r.size} className="inline-flex items-center">
              <SizeSwatch size={r.size} sizes={sizes} />
              {r.size} ×{r.sets}
            </span>
          ))}
        <span className="ml-auto max-[600px]:ml-0 font-(--mono) text-[13px] text-(--fg-muted) tabular-nums">
          → 0° &nbsp; ← 180°
        </span>
      </div>
    </Panel>
  );
}
