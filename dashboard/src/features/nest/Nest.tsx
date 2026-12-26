import { useEffect, useRef, useState } from "react";
import {
  checkMarker,
  saveMarker,
  startRenest,
  uploadOrder,
  waitNest,
  type LayoutOwner,
  type Placed,
  type PlanRow,
  type PlanStatus,
  type ServerOrder,
} from "../../lib/api.ts";
import { parseOrder, toServerOrder, type Order } from "../../lib/order.ts";
import { parseRunName } from "../../lib/runs.ts";
import {
  isSingleId,
  listSingles,
  nestInRounds,
  saveSingle,
  singleDetail,
  type SingleRun,
} from "../../lib/single.ts";
import { usePlan } from "../../lib/usePlan.ts";
import { btnCls, Panel } from "../../components/Controls.tsx";
import type { EditActions } from "../../components/MarkerEditor.tsx";
import { draftFrom, InputForm, type FormDraft, type SingleJob } from "./InputForm.tsx";
import { Pieces } from "./Pieces.tsx";
import { Running } from "./Running.tsx";
import { Result } from "./Result.tsx";

const RENEST_S = 15;
const NO_LIMITS = { max_plies: null, max_sets: null, table_len: null };

/** The form values that produced a run opened from history or after a reload. */
function draftOf(fileName: string, order: ServerOrder, row: PlanRow | null): FormDraft {
  const draft = draftFrom(fileName, {
    data: {
      W: order.width,
      order: Object.fromEntries(order.order.map((o) => [o.size, o.quantity])),
      pieces: order.pieces,
    },
    hasOrder: true,
    hasWidth: true,
    length: row?.limits.table_len ?? order.table_len,
  });
  if (!row) return draft;
  const minutes = row.max_minutes;
  return {
    ...draft,
    dir: row.mode,
    maxPlies: row.limits.max_plies?.toString() ?? "",
    maxSets: row.limits.max_sets?.toString() ?? "",
    timePreset: minutes === 1 ? "fast" : minutes === 5 ? "std" : "own",
    ownMinutes: String(minutes),
  };
}

const orderOf = (run: SingleRun): ServerOrder => ({
  order_id: "",
  width: run.width,
  table_len: run.table_len,
  order: run.ratio.map((r) => ({ size: r.size, quantity: r.sets })),
  pieces: run.pieces,
  warnings: [],
});

export function Nest({
  openId,
  onOpen,
  onEditInput,
}: {
  openId: string | null;
  onOpen: (id: string) => void;
  onEditInput: () => void;
}) {
  const [draft, setDraft] = useState<FormDraft | null>(null);
  const [sampleError, setSampleError] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  /** The run whose values are in the form now. */
  const [draftId, setDraftId] = useState<string | null>(null);
  const [live, setLive] = useState<{ id: string; job: SingleJob; run: SingleRun | null; elapsed: number; error: string | null; stopping: boolean } | null>(null);
  const [single, setSingle] = useState<SingleRun | null>(null);
  const [notStored, setNotStored] = useState(false);
  const stopSingle = useRef<AbortController | null>(null);

  const plan = usePlan(openId && !isSingleId(openId) ? openId : null);

  useEffect(() => {
    import("../../../../data/sample/228.json?raw").then(
      (mod) => {
        const parsed = parseOrder(mod.default);
        if (parsed.ok) setDraft((prev) => prev ?? draftFrom("228.json", parsed.value));
        else setSampleError(parsed.errors.join(" "));
      },
      () => setSampleError("Không tải được tệp mẫu 228.json."),
    );
  }, []);

  const runSingle = async (job: SingleJob) => {
    stopSingle.current?.abort();
    const controller = new AbortController();
    stopSingle.current = controller;
    const id = `le-${Date.now().toString(36)}`;
    const created = new Date().toISOString();
    const t0 = Date.now();
    const elapsed = () => (Date.now() - t0) / 1000;
    let run: SingleRun | null = null;
    const show = (error: string | null = null) =>
      setLive((prev) => (stopSingle.current === controller ? { id, job, run, elapsed: elapsed(), error, stopping: controller.signal.aborted } : prev));
    show();
    setDraftId(id);
    onOpen(id);
    const clock = setInterval(show, 1000);
    try {
      await nestInRounds(
        job,
        (marker) => {
          run = {
            id,
            order_name: job.fileName,
            created,
            mode: job.mode,
            width: job.order.width,
            table_len: job.table_len,
            pieces: job.order.pieces,
            ratio: job.ratio,
            marker,
            elapsed_s: elapsed(),
            edited: false,
          };
          show();
        },
        controller.signal,
      );
    } catch (err) {
      if (!controller.signal.aborted) {
        clearInterval(clock);
        show(err instanceof Error ? err.message : "Xếp sơ đồ thất bại.");
        return;
      }
    }
    clearInterval(clock);
    if (stopSingle.current !== controller) return;
    setLive(null);
    if (run) {
      const done: SingleRun = { ...(run as SingleRun), elapsed_s: elapsed() };
      setNotStored(!saveSingle(done));
      setSingle(done);
    } else onEditInput();
  };

  if (!openId) {
    return (
      <>
        <h1 className="text-[25px] leading-[1.25] tracking-[-0.025em] font-semibold m-0 mb-[18px]">Xếp sơ đồ</h1>
        {sampleError && !draft && (
          <p role="alert" className="text-[13px] text-(--danger) m-0">
            {sampleError}
          </p>
        )}
        {!draft && !sampleError && <p className="text-[13px] text-(--fg-muted) m-0">Đang tải…</p>}
        {draft && (
          <div className="grid grid-cols-[minmax(0,1fr)_348px] max-[940px]:grid-cols-1 gap-5 items-start">
            <Pieces
              pieces={draft.parsed.data.pieces}
              // The server's single nest takes no preset angles; turn and lock pieces in the editor instead.
              canTurn={draft.dir === "free" && draft.kind === "order"}
              angles={draft.angles}
              onAngles={(angles) => setDraft({ ...draft, angles })}
            />
            <InputForm
              draft={draft}
              onChange={setDraft}
              onPlan={(id, notes) => {
                setWarnings(notes);
                setDraftId(id);
                onOpen(id);
              }}
              onSingle={(job) => void runSingle(job)}
            />
          </div>
        )}
      </>
    );
  }

  const missing = (text: string) => (
    <Panel className="p-4 grid gap-3 justify-items-start">
      <p role="alert" className="m-0">
        {text}
      </p>
      <button type="button" className={btnCls} onClick={onEditInput}>
        Xếp đơn mới
      </button>
    </Panel>
  );

  if (isSingleId(openId)) {
    if (live?.id === openId) {
      const m = live.run?.marker;
      const status: PlanStatus = {
        state: live.error ? "failed" : "running",
        queue_place: 0,
        elapsed_s: live.elapsed,
        step: live.error ?? "",
        best: m ? "A" : null,
        proposed: NO_LIMITS,
        options: m
          ? [{ key: "A", name: "", valid: true, edited: false, efficiency: m.efficiency, total_m: m.length_m, markers: 1, spreads: 1 }]
          : [],
      };
      if (live.error)
        return (
          <Result
            fileName={live.job.fileName}
            isSingle
            status={status}
            limits={null}
            order={null}
            detail={null}
            notes={[]}
            loadError={null}
            onEditInput={onEditInput}
          />
        );
      return (
        <Running
          fileName={live.job.fileName}
          isSingle
          totalSeconds={live.job.seconds}
          status={status}
          order={live.job.order}
          detail={live.run ? singleDetail(live.run) : null}
          notes={[]}
          disconnected={false}
          statusError={null}
          stopping={live.stopping}
          stopError={null}
          onStop={() => {
            setLive({ ...live, stopping: true });
            stopSingle.current?.abort();
          }}
        />
      );
    }
    const run = single?.id === openId ? single : (listSingles().find((r) => r.id === openId) ?? null);
    if (!run) return missing("Không tìm thấy lần chạy này trên trình duyệt đang dùng.");
    const order = orderOf(run);
    const data: Order = {
      W: run.width,
      order: Object.fromEntries(run.ratio.map((r) => [r.size, r.sets])),
      pieces: run.pieces,
    };
    // The server forgets orders without a plan when it restarts, so each call sends the order again.
    const owner = async (signal: AbortSignal): Promise<LayoutOwner> => ({
      order_id: (await uploadOrder(toServerOrder(data, data.order, run.width), signal)).order_id,
      mode: run.mode,
    });
    const actions: EditActions = {
      check: async (placements, signal) => {
        const res = await checkMarker(await owner(signal), run.ratio, placements, signal);
        const long = run.table_len !== null && res.length_m * 1000 > run.table_len + 0.01;
        return long ? { ...res, ok: false, problems: [...res.problems, { kind: "too_long" }] } : res;
      },
      renest: async (placements, signal) => {
        const { nest_id } = await startRenest(await owner(signal), run.ratio, placements, RENEST_S, signal);
        return waitNest(nest_id, signal);
      },
      save: async (_marker, placements, signal) => {
        const res = await actions.check(placements, signal, 1);
        if (!res.ok) throw new Error("Sơ đồ còn lỗi, chưa lưu.");
        const next: SingleRun = {
          ...run,
          edited: true,
          marker: { ...run.marker, placements, length_m: res.length_m, efficiency: res.efficiency },
        };
        if (!saveSingle(next)) throw new Error("Trình duyệt không còn chỗ lưu.");
        setSingle(next);
      },
    };
    return (
      <Result
        key={openId}
        fileName={run.order_name}
        isSingle
        status={{
          state: "done",
          queue_place: 0,
          elapsed_s: run.elapsed_s,
          step: "",
          best: "A",
          proposed: NO_LIMITS,
          options: [],
        }}
        limits={null}
        order={order}
        detail={singleDetail(run)}
        notes={notStored ? ["Trình duyệt không lưu được lần chạy này. Hãy tải về trước khi đóng."] : []}
        loadError={null}
        actions={actions}
        onEditInput={() => {
          if (draftId !== openId) {
            const base = draftOf(run.order_name, order, null);
            // Sizes that were 0 are missing from the ratio; the form's default would put 1 in the first.
            const singleQty = Object.fromEntries(
              Object.keys(base.singleQty).map((s) => [s, String(run.ratio.find((r) => r.size === s)?.sets ?? 0)]),
            );
            setDraft({ ...base, kind: "single", dir: run.mode, singleQty });
            setDraftId(openId);
          }
          onEditInput();
        }}
      />
    );
  }

  if (plan.missing) return missing("Máy chủ không còn lần chạy này.");

  const fileName = plan.planRow?.order_name || (draftId === openId && draft?.fileName) || "Đơn hàng";
  const isSingle = plan.planRow ? parseRunName(plan.planRow.name)?.kind === "single" : false;
  const notes = draftId === openId ? warnings : [];
  const state = plan.status?.state;

  if (plan.status && (state === "done" || state === "stopped" || state === "failed")) {
    const { detail } = plan;
    const owner = { plan_id: openId };
    const ratioOf = (id: number) => detail?.markers.find((m) => m.marker_id === id)?.ratio ?? [];
    return (
      <Result
        key={openId}
        planId={openId}
        fileName={fileName}
        isSingle={isSingle}
        status={plan.status}
        limits={plan.planRow?.limits ?? null}
        order={plan.order}
        detail={detail}
        notes={notes}
        loadError={plan.detailError || plan.orderError}
        onSelectKey={plan.selectKey}
        actions={{
          check: (placements: Placed[], signal, markerId) => checkMarker(owner, ratioOf(markerId), placements, signal),
          renest: async (placements, signal, markerId) => {
            const { nest_id } = await startRenest(owner, ratioOf(markerId), placements, RENEST_S, signal);
            return waitNest(nest_id, signal);
          },
          save: async (marker, placements, signal) => {
            if (!detail) return;
            plan.replaceDetail(
              await saveMarker(openId, detail.key, marker.marker_id, marker.ratio, placements, signal),
            );
          },
        }}
        onEditInput={() => {
          if (draftId !== openId && plan.order) {
            setDraft(draftOf(fileName, plan.order, plan.planRow));
            setDraftId(openId);
          }
          onEditInput();
        }}
      />
    );
  }

  return (
    <Running
      key={openId}
      fileName={fileName}
      isSingle={isSingle}
      totalSeconds={(plan.planRow?.max_minutes ?? 5) * 60}
      status={plan.status}
      order={plan.order}
      detail={plan.detail}
      notes={notes}
      disconnected={plan.disconnected}
      statusError={plan.statusError}
      stopping={plan.stopping}
      stopError={plan.stopError}
      onStop={() => void plan.stop()}
    />
  );
}
