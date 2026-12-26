import { useCallback, useEffect, useRef, useState } from "react";
import {
  ApiError,
  getOption,
  getPlan,
  getPlanOrder,
  listPlans,
  stopPlan,
  type Key,
  type OptionDetail,
  type PlanRow,
  type PlanStatus,
  type ServerOrder,
} from "./api.ts";

export type PlanHookResult = {
  status: PlanStatus | null;
  order: ServerOrder | null;
  detail: OptionDetail | null;
  planRow: PlanRow | null;
  selectedKey: Key | null;
  selectKey: (key: Key) => void;
  replaceDetail: (detail: OptionDetail) => void;
  stop: () => Promise<void>;
  stopping: boolean;
  stopError: string | null;
  disconnected: boolean;
  /** The server does not know this plan. */
  missing: boolean;
  statusError: string | null;
  detailError: string | null;
  orderError: string | null;
  loading: boolean;
};

const POLL_MS = 1000;
const TERMINAL_STATES = new Set(["done", "stopped", "failed"]);

function isAbort(err: unknown, signal: AbortSignal): boolean {
  return signal.aborted || (err instanceof DOMException && err.name === "AbortError");
}

function errorText(err: unknown): string {
  if (err instanceof ApiError) return err.message;
  if (err instanceof Error && err.message) return err.message;
  return "Có lỗi xảy ra.";
}

export function usePlan(planId: string | null): PlanHookResult {
  const [loadedId, setLoadedId] = useState<string | null>(null);
  const [status, setStatus] = useState<PlanStatus | null>(null);
  const [order, setOrder] = useState<ServerOrder | null>(null);
  const [detail, setDetail] = useState<OptionDetail | null>(null);
  const [planRow, setPlanRow] = useState<PlanRow | null>(null);
  const [userKey, setUserKey] = useState<Key | null>(null);
  const [disconnected, setDisconnected] = useState(false);
  const [missing, setMissing] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [orderError, setOrderError] = useState<string | null>(null);
  const [stopping, setStopping] = useState(false);
  const [stopError, setStopError] = useState<string | null>(null);

  const lastSigRef = useRef<string | null>(null);
  const failedSigRef = useRef<string | null>(null);

  // Reset visible state when switching to a different plan id.
  const current = loadedId === planId;
  const activeStatus = current ? status : null;
  const activeOrder = current ? order : null;
  const activeDetail = current ? detail : null;
  const activeRow = current ? planRow : null;
  const activeUserKey = current ? userKey : null;

  const selectedKey: Key | null = activeUserKey ?? activeStatus?.best ?? null;

  // Fetch plan status (polling every 1s until terminal), order once, and plan row metadata once.
  useEffect(() => {
    if (!planId) {
      setLoadedId(null);
      setStatus(null);
      setOrder(null);
      setDetail(null);
      setPlanRow(null);
      setUserKey(null);
      setDisconnected(false);
      setMissing(false);
      setStatusError(null);
      setDetailError(null);
      setOrderError(null);
      setStopping(false);
      setStopError(null);
      lastSigRef.current = null;
      failedSigRef.current = null;
      return;
    }

    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let failCount = 0;

    setLoadedId(planId);
    setStatus(null);
    setOrder(null);
    setDetail(null);
    setPlanRow(null);
    setUserKey(null);
    setDisconnected(false);
    setMissing(false);
    setStatusError(null);
    setDetailError(null);
    setOrderError(null);
    setStopping(false);
    setStopError(null);
    lastSigRef.current = null;
    failedSigRef.current = null;

    getPlanOrder(planId, signal)
      .then((ord) => {
        if (!alive || signal.aborted) return;
        setOrder(ord);
        setOrderError(null);
      })
      .catch((err) => {
        if (!alive || isAbort(err, signal)) return;
        setOrderError(errorText(err));
      });

    listPlans(signal)
      .then((rows) => {
        if (!alive || signal.aborted) return;
        const found = rows.find((r) => r.plan_id === planId) ?? null;
        setPlanRow(found);
      })
      .catch(() => {
        // Metadata fallback is optional; status polling reports connectivity.
      });

    const poll = async () => {
      if (!alive || signal.aborted) return;
      try {
        const next = await getPlan(planId, signal);
        if (!alive || signal.aborted) return;
        failCount = 0;
        setDisconnected(false);
        setStatusError(null);
        setStatus(next);
        if (TERMINAL_STATES.has(next.state)) {
          setStopping(false);
          return;
        }
      } catch (err) {
        if (!alive || isAbort(err, signal)) return;
        if (err instanceof ApiError && err.status === 404) {
          setMissing(true);
          return;
        }
        failCount += 1;
        if (failCount >= 3) {
          setDisconnected(true);
        }
        setStatusError(errorText(err));
      }
      if (!alive || signal.aborted) return;
      timer = setTimeout(poll, POLL_MS);
    };

    void poll();

    return () => {
      alive = false;
      if (timer !== undefined) clearTimeout(timer);
      controller.abort();
    };
  }, [planId]);

  // Fetch selected option detail when total_m, edited, or key changes.
  const targetSummary =
    activeStatus && selectedKey
      ? activeStatus.options.find((o) => o.key === selectedKey) ?? null
      : null;
  const targetSig =
    planId && selectedKey && targetSummary
      ? // The state is part of it: the final time and limits come only once the run has ended.
        `${planId}|${selectedKey}|${targetSummary.total_m}|${targetSummary.edited}|${activeStatus?.state}`
      : null;
  const canFetchOption =
    targetSig !== null &&
    targetSummary !== null &&
    (targetSummary.valid || targetSummary.total_m > 0 || activeStatus?.best === selectedKey);

  useEffect(() => {
    if (!planId || !selectedKey || !targetSig || !canFetchOption) return;
    if (lastSigRef.current === targetSig || failedSigRef.current === targetSig) return;

    const controller = new AbortController();
    const { signal } = controller;
    let alive = true;

    getOption(planId, selectedKey, signal)
      .then((nextDetail) => {
        if (!alive || signal.aborted) return;
        lastSigRef.current = targetSig;
        failedSigRef.current = null;
        setDetail(nextDetail);
        setDetailError(null);
      })
      .catch((err) => {
        if (!alive || isAbort(err, signal)) return;
        failedSigRef.current = targetSig;
        setDetailError(errorText(err));
      });

    return () => {
      alive = false;
      controller.abort();
    };
  }, [planId, selectedKey, targetSig, canFetchOption]);

  const selectKey = useCallback((key: Key) => {
    failedSigRef.current = null;
    setUserKey(key);
  }, []);

  const replaceDetail = useCallback(
    (nextDetail: OptionDetail) => {
      setDetail(nextDetail);
      setDetailError(null);
      // Stay on the plan just saved, even if another one is now shorter.
      setUserKey(nextDetail.key);
      if (planId) {
        lastSigRef.current = `${planId}|${nextDetail.key}|${nextDetail.metrics.total_m}|${nextDetail.edited}|${status?.state}`;
        failedSigRef.current = null;
      }
      setStatus((prev) => {
        if (!prev) return prev;
        const options = prev.options.map((o) =>
            o.key === nextDetail.key
              ? {
                  ...o,
                  edited: nextDetail.edited,
                  efficiency: nextDetail.metrics.efficiency,
                  total_m: nextDetail.metrics.total_m,
                  markers: nextDetail.metrics.markers,
                  spreads: nextDetail.metrics.spreads,
                  valid: true,
                  same_as: undefined,
                }
              : o,
        );
        const best = options.filter((o) => o.valid).reduce((a, b) => (b.total_m < a.total_m ? b : a));
        return { ...prev, options, best: best.key };
      });
    },
    [planId, status?.state],
  );

  const stop = useCallback(async () => {
    if (!planId || stopping) return;
    setStopping(true);
    setStopError(null);
    try {
      await stopPlan(planId);
    } catch (err) {
      setStopping(false);
      setStopError(errorText(err));
    }
  }, [planId, stopping]);

  return {
    status: activeStatus,
    order: activeOrder,
    detail: activeDetail,
    planRow: activeRow,
    selectedKey,
    selectKey,
    replaceDetail,
    stop,
    stopping: current ? stopping : false,
    stopError: current ? stopError : null,
    disconnected: current ? disconnected : false,
    missing: current && missing,
    statusError: current ? statusError : null,
    detailError: current ? detailError : null,
    orderError: current ? orderError : null,
    loading: planId !== null && !activeStatus && !(current && statusError),
  };
}
