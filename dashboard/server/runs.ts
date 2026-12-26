import { randomUUID } from "node:crypto";
import { checkLayout } from "../src/lib/check.ts";
import type { Placement } from "../src/lib/check.ts";
import { setAreas } from "../src/lib/order.ts";
import { estimateLength, makePlans, ratioKey } from "../src/lib/planner.ts";
import type { Plan, Ratio } from "../src/lib/planner.ts";
import type { Layout, RunRequest, RunStatus } from "../src/lib/run.ts";
import type { Engine } from "./engine.ts";

const MAX_QUEUE = 20;
const MAX_FINISHED = 50;
const MAX_FINISHED_AGE_MS = 60 * 60 * 1000;
// Browsers slow a hidden tab down to about one request a minute.
const STALE_MS = 90 * 1000;
const SWEEP_INTERVAL_MS = 1000;

type ActiveTask = {
  startedAt: number;
  controller: AbortController;
  isFirstPass: boolean;
};

type JobState = {
  key: string;
  ratio: Ratio;
  estLen: number;
  hasFixedAngle: boolean;
  nextSeed: number;
  spentSec: number;
  maxPassSec: number;
  running: ActiveTask[];
  firstPassDone: boolean;
  firstPassFailedOnce: boolean;
  dropped: boolean;
};

type FirstPassItem = {
  job: JobState;
  forceUserDirection: boolean;
};

type RunEntry = {
  id: string;
  request: RunRequest;
  state: RunStatus["state"];
  createdAt: number;
  startedAt: number | null;
  endedAt: number | null;
  lastSeen: number;
  budgetMs: number;
  version: number;
  plans: Plan[];
  jobs: Map<string, JobState>;
  layouts: Map<string, Layout>;
  firstPassQueue: FirstPassItem[];
  firstPassComplete: boolean;
  cancelled: boolean;
  error?: string;
  activePromises: Set<Promise<void>>;
};

export type RunsOptions = {
  engine: Engine;
  lanes: number;
  threads: number;
  now?: () => number;
};

function cleanRatio(ratio: Ratio): Ratio {
  const out: Ratio = {};
  for (const [size, count] of Object.entries(ratio)) {
    if (count > 0) out[size] = count;
  }
  return out;
}

function roundTenth(n: number): number {
  return Math.round(n * 10) / 10;
}

function usedKeysOf(plans: Plan[]): Set<string> {
  const keys = new Set<string>();
  for (const plan of plans) {
    for (const marker of plan.markers) {
      keys.add(ratioKey(marker.ratio));
    }
  }
  return keys;
}

function pickBestPlanIndex(
  plans: Plan[],
  layouts: Map<string, Layout>,
): number {
  let bestIdx = -1;
  let bestFabric = Infinity;
  for (let i = 0; i < plans.length; i++) {
    let complete = true;
    let fabric = 0;
    for (const marker of plans[i].markers) {
      const layout = layouts.get(ratioKey(marker.ratio));
      if (!layout) {
        complete = false;
        break;
      }
      fabric += marker.plies * layout.length;
    }
    if (complete && fabric < bestFabric) {
      bestFabric = fabric;
      bestIdx = i;
    }
  }
  return bestIdx >= 0 ? bestIdx : 0;
}

function pickDirection(
  request: RunRequest,
  job: JobState,
  seed: number,
  forceUserDirection: boolean,
): RunRequest["direction"] {
  if (forceUserDirection) return request.direction;
  if (request.direction === "free" && !job.hasFixedAngle) {
    return seed % 2 === 1 ? "free" : "set";
  }
  return request.direction;
}

export function createRuns(options: RunsOptions): {
  add(request: RunRequest): { ok: true; id: string } | { ok: false; error: string };
  get(id: string): RunStatus | undefined;
  stop(id: string): boolean;
  close(): void;
} {
  const now = options.now ?? Date.now;
  const lanes = Math.max(1, options.lanes);
  const threads = options.threads;
  const engine = options.engine;

  const queue: RunEntry[] = [];
  const finished: RunEntry[] = [];
  const byId = new Map<string, RunEntry>();
  let activeRun: RunEntry | null = null;
  let closed = false;

  const sweepTimer = setInterval(() => {
    sweep();
  }, SWEEP_INTERVAL_MS);
  sweepTimer.unref();

  function pruneFinished(): void {
    const t = now();
    while (finished.length > 0) {
      const oldest = finished[0];
      const tooMany = finished.length > MAX_FINISHED;
      const tooOld =
        oldest.endedAt !== null && t - oldest.endedAt >= MAX_FINISHED_AGE_MS;
      if (!tooMany && !tooOld) break;
      finished.shift();
      byId.delete(oldest.id);
    }
  }

  function recordFinished(run: RunEntry): void {
    if (!finished.includes(run)) {
      finished.push(run);
    }
    pruneFinished();
  }

  function abortRunTasks(run: RunEntry): void {
    for (const job of run.jobs.values()) {
      for (const task of job.running) {
        task.controller.abort();
      }
    }
  }

  function currentKeys(run: RunEntry): string[] {
    const out: string[] = [];
    for (const job of run.jobs.values()) {
      if (job.running.length > 0) out.push(job.key);
    }
    return out;
  }

  function runningCount(run: RunEntry): number {
    let count = 0;
    for (const job of run.jobs.values()) {
      count += job.running.length;
    }
    return count;
  }

  function isFinished(run: RunEntry): boolean {
    return run.state === "done" || run.state === "failed";
  }

  function finishRun(
    run: RunEntry,
    state: "done" | "failed",
    error?: string,
  ): void {
    if (isFinished(run)) return;
    run.state = state;
    run.endedAt = now();
    if (error !== undefined) run.error = error;
    recordFinished(run);
    if (activeRun === run && run.activePromises.size === 0) {
      activeRun = null;
      startNext();
    }
  }

  function cancelRun(run: RunEntry, error: string): void {
    if (isFinished(run)) return;
    run.cancelled = true;
    const qIdx = queue.indexOf(run);
    if (qIdx >= 0) {
      queue.splice(qIdx, 1);
      finishRun(run, "failed", error);
      return;
    }
    abortRunTasks(run);
    finishRun(run, "failed", error);
  }

  function sweep(): void {
    const t = now();
    for (let i = queue.length - 1; i >= 0; i--) {
      if (t - queue[i].lastSeen >= STALE_MS) {
        cancelRun(queue[i], "Đã hủy");
      }
    }
    if (activeRun && !isFinished(activeRun) && t - activeRun.lastSeen >= STALE_MS) {
      cancelRun(activeRun, "Đã hủy");
    }
    pruneFinished();
  }

  function dropRatioPlans(run: RunEntry, key: string): boolean {
    const job = run.jobs.get(key);
    if (job) {
      job.dropped = true;
      job.firstPassDone = true;
    }
    run.plans = run.plans.filter(
      (plan) => !plan.markers.some((m) => ratioKey(m.ratio) === key),
    );
    const keep = usedKeysOf(run.plans);
    run.firstPassQueue = run.firstPassQueue.filter((item) => keep.has(item.job.key));
    for (const [k, j] of run.jobs) {
      if (!keep.has(k)) {
        j.dropped = true;
        j.firstPassDone = true;
      }
    }
    if (run.plans.length === 0) {
      abortRunTasks(run);
      finishRun(run, "failed", "Không tạo được sơ đồ hợp lệ cho đơn hàng.");
      return false;
    }
    return true;
  }

  function selectImproveJob(run: RunEntry): JobState | null {
    const keep = usedKeysOf(run.plans);
    const activeJobs: JobState[] = [];
    for (const job of run.jobs.values()) {
      if (!job.dropped && keep.has(job.key)) activeJobs.push(job);
    }
    if (activeJobs.length === 0) return null;
    if (activeJobs.length === 1) return activeJobs[0];

    const ranked = run.plans
      .map((plan) => {
        let fabric = 0;
        let complete = true;
        for (const m of plan.markers) {
          const layout = run.layouts.get(ratioKey(m.ratio));
          if (!layout) {
            complete = false;
            break;
          }
          fabric += m.plies * layout.length;
        }
        return { plan, fabric, complete };
      })
      .filter((p) => p.complete)
      .sort((a, b) => a.fabric - b.fabric);

    const numerator = new Map<string, number>();
    for (let i = 0; i < ranked.length; i++) {
      const w = i === 0 ? 1 : i === 1 ? 0.5 : 0.25;
      for (const m of ranked[i].plan.markers) {
        const key = ratioKey(m.ratio);
        const layout = run.layouts.get(key);
        if (!layout) continue;
        numerator.set(key, (numerator.get(key) ?? 0) + m.plies * layout.length * w);
      }
    }

    const t = now();
    let bestJob: JobState = activeJobs[0];
    let bestScore = -1;
    for (const job of activeJobs) {
      let runningSec = 0;
      for (const task of job.running) {
        runningSec += Math.max(0, (t - task.startedAt) / 1000);
      }
      const denom = Math.max(job.spentSec + runningSec, 0.001);
      const score = (numerator.get(job.key) ?? 0) / denom;
      if (score > bestScore) {
        bestScore = score;
        bestJob = job;
      }
    }
    return bestJob;
  }

  function firstPassSecs(run: RunEntry): number {
    const budgetSec = run.budgetMs / 1000;
    const raw = (budgetSec * lanes * 0.15) / Math.max(1, run.jobs.size);
    return roundTenth(Math.max(1, Math.min(10, raw)));
  }

  function launchTask(
    run: RunEntry,
    job: JobState,
    seconds: number,
    isFirstPass: boolean,
    forceUserDirection: boolean,
  ): void {
    const seed = job.nextSeed++;
    const direction = pickDirection(run.request, job, seed, forceUserDirection);
    const controller = new AbortController();
    const task: ActiveTask = { startedAt: now(), controller, isFirstPass };
    job.running.push(task);

    const p = (async () => {
      let placements: Placement[] | undefined;
      let err: unknown = null;
      let hadError = false;
      try {
        placements = await engine(
          {
            data: run.request.input,
            ratio: job.ratio,
            direction,
            seconds,
            seed,
            threads,
          },
          controller.signal,
        );
      } catch (caught) {
        err = caught;
        hadError = true;
      }

      const elapsedSec = Math.max(0, (now() - task.startedAt) / 1000);
      job.spentSec += elapsedSec;
      if (seconds > job.maxPassSec) job.maxPassSec = seconds;

      const idx = job.running.indexOf(task);
      if (idx >= 0) job.running.splice(idx, 1);

      if (run.cancelled || isFinished(run)) return;

      if (hadError || placements === undefined) {
        void err;
        if (isFirstPass && !job.dropped) {
          if (run.state === "stopping" && controller.signal.aborted) {
            return;
          }
          if (!job.firstPassFailedOnce) {
            job.firstPassFailedOnce = true;
            run.firstPassQueue.unshift({ job, forceUserDirection: true });
          } else {
            dropRatioPlans(run, job.key);
          }
        }
        return;
      }

      // Check against the user's direction even when the engine ran in set mode.
      const checked = checkLayout(
        run.request.input,
        job.ratio,
        run.request.direction,
        placements,
        run.request.limits.maxLength,
      );

      if (!checked.ok) {
        if (isFirstPass && !job.dropped) {
          const maxLenOnly =
            run.request.limits.maxLength !== null &&
            checkLayout(
              run.request.input,
              job.ratio,
              run.request.direction,
              placements,
              null,
            ).ok;
          if (maxLenOnly || job.firstPassFailedOnce) {
            dropRatioPlans(run, job.key);
          } else {
            job.firstPassFailedOnce = true;
            run.firstPassQueue.unshift({ job, forceUserDirection: true });
          }
        }
        return;
      }

      const prev = run.layouts.get(job.key);
      if (!prev || checked.length < prev.length) {
        run.layouts.set(job.key, { length: checked.length, placements });
        run.version += 1;
      }
      if (isFirstPass) {
        job.firstPassDone = true;
      }
    })();

    run.activePromises.add(p);
    void p.finally(() => {
      run.activePromises.delete(p);
      if (activeRun !== run) return;
      if (isFinished(run)) {
        if (run.activePromises.size === 0) {
          activeRun = null;
          startNext();
        }
        return;
      }
      pump(run);
    });
  }

  function pump(run: RunEntry): void {
    if (activeRun !== run || isFinished(run) || run.cancelled) return;

    if (!run.firstPassComplete) {
      const secs = firstPassSecs(run);
      while (runningCount(run) < lanes && run.firstPassQueue.length > 0) {
        const next = run.firstPassQueue.shift();
        if (!next || next.job.dropped) continue;
        launchTask(run, next.job, secs, true, next.forceUserDirection);
      }
      if (run.firstPassQueue.length === 0 && runningCount(run) === 0) {
        if (run.plans.length === 0) {
          finishRun(run, "failed", "Không tạo được sơ đồ hợp lệ cho đơn hàng.");
          return;
        }
        run.firstPassComplete = true;
        if (run.state === "stopping") {
          finishRun(run, "done");
          return;
        }
      } else {
        return;
      }
    }

    if (run.state === "stopping") {
      if (runningCount(run) === 0) {
        finishRun(run, "done");
      }
      return;
    }

    const timeLeftSec =
      run.startedAt === null
        ? run.budgetMs / 1000
        : (run.budgetMs - (now() - run.startedAt)) / 1000;
    if (timeLeftSec < 1.5) {
      if (runningCount(run) === 0) {
        finishRun(run, "done");
      }
      return;
    }

    while (runningCount(run) < lanes) {
      const remainingSec =
        run.startedAt === null
          ? run.budgetMs / 1000
          : (run.budgetMs - (now() - run.startedAt)) / 1000;
      if (remainingSec < 1.5) break;
      const job = selectImproveJob(run);
      if (!job) break;
      const cap = job.maxPassSec > 0 ? 2 * job.maxPassSec : 10;
      const secs = roundTenth(
        Math.max(1, Math.min(remainingSec - 0.5, cap, 60)),
      );
      launchTask(run, job, secs, false, false);
    }

    if (runningCount(run) === 0) {
      finishRun(run, "done");
    }
  }

  function startNext(): void {
    if (closed || activeRun !== null) return;
    sweep();
    const next = queue.shift();
    if (!next) return;
    activeRun = next;
    next.state = "running";
    next.startedAt = now();
    pump(next);
  }

  function toStatus(run: RunEntry): RunStatus {
    const qIdx = queue.indexOf(run);
    const ahead = qIdx >= 0 ? (activeRun ? 1 : 0) + qIdx : 0;
    const elapsedMs =
      run.startedAt === null
        ? 0
        : Math.max(0, (run.endedAt ?? now()) - run.startedAt);
    const layouts: Record<string, Layout> = {};
    for (const [k, v] of run.layouts) {
      layouts[k] = v;
    }
    const status: RunStatus = {
      id: run.id,
      state: run.state,
      ahead,
      elapsedMs,
      budgetMs: run.budgetMs,
      version: run.version,
      plans: run.plans.map((p) => ({
        markers: p.markers.map((m) => ({ ratio: { ...m.ratio }, plies: m.plies })),
      })),
      best: pickBestPlanIndex(run.plans, run.layouts),
      layouts,
      current: isFinished(run) ? [] : currentKeys(run),
    };
    if (run.error !== undefined) status.error = run.error;
    return status;
  }

  return {
    add(request) {
      sweep();
      if (closed) {
        return { ok: false, error: "Máy chủ đang tắt." };
      }
      if (queue.length >= MAX_QUEUE) {
        return {
          ok: false,
          error: "Hàng đợi đã đầy (tối đa 20 yêu cầu). Vui lòng thử lại sau.",
        };
      }

      let plans: Plan[];
      if (request.kind === "order") {
        const made = makePlans(request.input, request.limits);
        if (!made.ok) return { ok: false, error: made.error };
        plans = made.plans;
      } else {
        if (!request.ratio) {
          return { ok: false, error: "Thiếu tỷ lệ (ratio) cho chế độ một sơ đồ." };
        }
        const cleaned = cleanRatio(request.ratio);
        if (Object.keys(cleaned).length === 0) {
          return { ok: false, error: "Tỷ lệ sơ đồ phải có ít nhất một bộ." };
        }
        plans = [{ markers: [{ ratio: cleaned, plies: 1 }] }];
      }

      const areas = setAreas(request.input.pieces);
      const jobs = new Map<string, JobState>();
      for (const plan of plans) {
        for (const marker of plan.markers) {
          const cleaned = cleanRatio(marker.ratio);
          const key = ratioKey(cleaned);
          if (jobs.has(key)) continue;
          const activeSizes = new Set(Object.keys(cleaned));
          const hasFixedAngle = request.input.pieces.some(
            (p) => activeSizes.has(p.size) && p.angles?.length === 1,
          );
          const estLen = estimateLength(
            cleaned,
            areas,
            request.input.W,
            request.input.pieces,
          );
          jobs.set(key, {
            key,
            ratio: cleaned,
            estLen,
            hasFixedAngle,
            nextSeed: 1,
            spentSec: 0,
            maxPassSec: 0,
            running: [],
            firstPassDone: false,
            firstPassFailedOnce: false,
            dropped: false,
          });
        }
      }

      const firstPassQueue: FirstPassItem[] = [...jobs.values()]
        .sort((a, b) => b.estLen - a.estLen)
        .map((job) => ({ job, forceUserDirection: false }));

      const t = now();
      const id = randomUUID();
      const run: RunEntry = {
        id,
        request,
        state: "queued",
        createdAt: t,
        startedAt: null,
        endedAt: null,
        lastSeen: t,
        budgetMs: request.seconds * 1000,
        version: 0,
        plans,
        jobs,
        layouts: new Map(),
        firstPassQueue,
        firstPassComplete: false,
        cancelled: false,
        activePromises: new Set(),
      };

      byId.set(id, run);
      queue.push(run);
      startNext();
      return { ok: true, id };
    },

    get(id) {
      sweep();
      const run = byId.get(id);
      if (!run) return undefined;
      run.lastSeen = now();
      return toStatus(run);
    },

    stop(id) {
      sweep();
      const run = byId.get(id);
      if (!run) return false;
      run.lastSeen = now();
      if (isFinished(run)) return true;
      const qIdx = queue.indexOf(run);
      if (qIdx >= 0) {
        cancelRun(run, "Đã hủy");
        return true;
      }
      run.state = "stopping";
      if (run.firstPassComplete) {
        abortRunTasks(run);
        if (runningCount(run) === 0) {
          finishRun(run, "done");
        }
      }
      return true;
    },

    close() {
      closed = true;
      clearInterval(sweepTimer);
      while (queue.length > 0) {
        cancelRun(queue[0], "Đã hủy");
      }
      if (activeRun && !isFinished(activeRun)) {
        cancelRun(activeRun, "Đã hủy");
      }
    },
  };
}
