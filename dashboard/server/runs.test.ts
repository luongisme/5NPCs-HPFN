import { afterEach, describe, expect, it } from "vitest";
import type { Placement } from "../src/lib/check.ts";
import type { Order } from "../src/lib/order.ts";
import { ratioKey } from "../src/lib/planner.ts";
import type { RunStatus } from "../src/lib/run.ts";
import type { Engine, EngineJob } from "./engine.ts";
import { createRuns } from "./runs.ts";

function sideBySide(job: EngineJob, gap = 0): Placement[] {
  const out: Placement[] = [];
  let x = 0;
  let setId = 0;
  for (const [size, count] of Object.entries(job.ratio)) {
    if (count <= 0) continue;
    for (let c = 0; c < count; c++) {
      for (const piece of job.data.pieces) {
        if (piece.size !== size) continue;
        let minX = Infinity;
        let maxX = -Infinity;
        let minY = Infinity;
        for (const [vx, vy] of piece.vertices) {
          if (vx < minX) minX = vx;
          if (vx > maxX) maxX = vx;
          if (vy < minY) minY = vy;
        }
        const width = maxX - minX;
        for (let q = 0; q < piece.quantity; q++) {
          out.push({
            marker_id: 0,
            set_id: setId,
            size,
            piece_id: piece.id,
            vertices: piece.vertices.map(([vx, vy]) => [vx - minX + x, vy - minY]),
          });
          x += width + gap;
        }
      }
      setId++;
    }
  }
  return out;
}

const simpleOrder: Order = {
  W: 100,
  order: { M: 4, L: 2 },
  pieces: [
    {
      id: "front",
      size: "M",
      quantity: 1,
      vertices: [
        [0, 0],
        [10, 0],
        [10, 20],
        [0, 20],
      ],
    },
    {
      id: "front",
      size: "L",
      quantity: 1,
      vertices: [
        [0, 0],
        [15, 0],
        [15, 25],
        [0, 25],
      ],
    },
  ],
};

async function waitFor(
  check: () => boolean,
  timeoutMs = 3000,
): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((r) => setTimeout(r, 5));
  }
}

const cleanups: Array<() => void> = [];
afterEach(() => {
  while (cleanups.length > 0) cleanups.pop()?.();
});

function makeRuns(opts: Parameters<typeof createRuns>[0]) {
  const r = createRuns(opts);
  cleanups.push(() => r.close());
  return r;
}

describe("createRuns", () => {
  it("gives a full first result quickly then improves until budget runs out", async () => {
    let clock = 0;
    const calls: EngineJob[] = [];
    const engine: Engine = async (job) => {
      calls.push(job);
      // Shorter layout on later seeds; advance fake clock by allocated seconds.
      const gap = Math.max(0, 10 - job.seed * 2);
      clock += Math.min(job.seconds, 2) * 1000;
      return sideBySide(job, gap);
    };

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "order",
      direction: "free",
      limits: { maxPlies: 10, maxSets: 4, maxLength: null },
      seconds: 20,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => runs.get(added.id)?.state === "done");
    const status = runs.get(added.id) as RunStatus;
    expect(status.state).toBe("done");
    expect(status.version).toBeGreaterThan(0);
    expect(status.plans.length).toBeGreaterThan(0);
    expect(status.current).toEqual([]);
    const elapsedFrozen = status.elapsedMs;
    clock += 5000;
    expect(runs.get(added.id)?.elapsedMs).toBe(elapsedFrozen);

    // Every marker in the best plan must have a layout.
    const bestPlan = status.plans[status.best];
    for (const marker of bestPlan.markers) {
      expect(status.layouts?.[ratioKey(marker.ratio)]).toBeDefined();
    }
    // Improve passes ran with seeds > 1 and alternated free/set directions.
    expect(calls.some((c) => c.seed > 1)).toBe(true);
    expect(calls.some((c) => c.direction === "free")).toBe(true);
    expect(calls.some((c) => c.direction === "set")).toBe(true);
  });

  it("drops invalid layouts that fail checkLayout", async () => {
    let clock = 0;
    const engine: Engine = async (job) => {
      clock += 1000;
      // Seed 1 returns overlapping pieces; seed 2 returns a valid layout.
      if (job.seed === 1) {
        return sideBySide(job).map((p) => ({
          ...p,
          vertices: p.vertices.map(([x, y]) => [x * 0.01, y]),
        }));
      }
      return sideBySide(job);
    };

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 2 },
      direction: "all",
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 10,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => runs.get(added.id)?.state === "done");
    const status = runs.get(added.id) as RunStatus;
    expect(status.state).toBe("done");
    // Expected side-by-side length for 2 M pieces of width 10 is 20.
    expect(status.layouts?.[ratioKey({ M: 2 })]?.length).toBeCloseTo(20, 5);
  });

  it("stops cleanly during first pass after finishing it, and aborts immediately after", async () => {
    let clock = 0;
    const resolvers: Array<() => void> = [];
    const abortedSignals: number[] = [];

    const engine: Engine = (job, signal) =>
      new Promise<Placement[]>((resolve, reject) => {
        signal.addEventListener("abort", () => {
          abortedSignals.push(job.seed);
          reject(new Error("aborted"));
        });
        resolvers.push(() => {
          clock += 500;
          resolve(sideBySide(job, Math.max(0, 5 - job.seed)));
        });
      });

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 1 },
      direction: "free",
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 30,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    // Wait until first pass starts.
    await waitFor(() => resolvers.length === 1);
    expect(runs.stop(added.id)).toBe(true);
    expect(runs.get(added.id)?.state).toBe("stopping");
    expect(abortedSignals).toHaveLength(0);

    // Finish first pass: run must end done with a complete result.
    resolvers.shift()?.();
    await waitFor(() => runs.get(added.id)?.state === "done");
    const afterFirst = runs.get(added.id) as RunStatus;
    expect(afterFirst.layouts?.[ratioKey({ M: 1 })]).toBeDefined();

    // Second run: let first pass finish, then stop during improve pass -> aborts immediately.
    const added2 = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 1 },
      direction: "free",
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 30,
    });
    expect(added2.ok).toBe(true);
    if (!added2.ok) return;

    await waitFor(() => resolvers.length === 1);
    resolvers.shift()?.();
    await waitFor(() => resolvers.length === 1);
    expect(runs.stop(added2.id)).toBe(true);
    await waitFor(() => runs.get(added2.id)?.state === "done");
    expect(abortedSignals.length).toBeGreaterThan(0);
    expect(runs.get(added2.id)?.layouts?.[ratioKey({ M: 1 })]).toBeDefined();
  });

  it("runs one at a time, enforces queue limit, stops queued runs, and cancels stale runs after 90 s", async () => {
    let clock = 0;
    let releaseCurrent: (() => void) | null = null;
    const engine: Engine = (job, signal) =>
      new Promise<Placement[]>((resolve, reject) => {
        signal.addEventListener("abort", () => reject(new Error("aborted")));
        releaseCurrent = () => {
          clock += 1000;
          resolve(sideBySide(job));
        };
      });

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const req = {
      input: simpleOrder,
      kind: "single" as const,
      ratio: { M: 1 },
      direction: "all" as const,
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 10,
    };

    const first = runs.add(req);
    expect(first.ok).toBe(true);
    if (!first.ok) return;

    const queuedIds: string[] = [];
    for (let i = 0; i < 20; i++) {
      const res = runs.add(req);
      expect(res.ok).toBe(true);
      if (res.ok) queuedIds.push(res.id);
    }
    const overflow = runs.add(req);
    expect(overflow.ok).toBe(false);

    expect(runs.get(first.id)?.ahead).toBe(0);
    expect(runs.get(queuedIds[0])?.state).toBe("queued");
    expect(runs.get(queuedIds[0])?.ahead).toBe(1);
    expect(runs.get(queuedIds[1])?.ahead).toBe(2);

    // Stop a queued run.
    expect(runs.stop(queuedIds[0])).toBe(true);
    const stopped = runs.get(queuedIds[0]);
    expect(stopped?.state).toBe("failed");
    expect(stopped?.error).toBe("Đã hủy");

    // Advance clock past 90 s without polling: stale runs get cancelled.
    clock += 91_000;
    const staleFirst = runs.get(first.id);
    expect(staleFirst?.state).toBe("failed");
    expect(staleFirst?.error).toBe("Đã hủy");
    expect(releaseCurrent).not.toBeNull();
  });

  it("drops plans using a ratio that fails twice in first pass", async () => {
    let clock = 0;
    const engine: Engine = async (job) => {
      clock += 1000;
      if (ratioKey(job.ratio) === ratioKey({ L: 1, M: 1 })) {
        throw new Error("boom");
      }
      return sideBySide(job);
    };

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "order",
      direction: "all",
      limits: { maxPlies: null, maxSets: 2, maxLength: null },
      seconds: 15,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => {
      const s = runs.get(added.id)?.state;
      return s === "done" || s === "failed";
    });
    const status = runs.get(added.id) as RunStatus;
    expect(status.state).toBe("done");
    for (const plan of status.plans) {
      expect(
        plan.markers.some((m) => ratioKey(m.ratio) === ratioKey({ L: 1, M: 1 })),
      ).toBe(false);
    }
  });

  it("fails with a Vietnamese error when all plans fail in first pass", async () => {
    let clock = 0;
    const engine: Engine = async () => {
      clock += 1000;
      throw new Error("engine crashed");
    };

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 1 },
      direction: "all",
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 10,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => runs.get(added.id)?.state === "failed");
    const status = runs.get(added.id) as RunStatus;
    expect(status.error).toBeTruthy();
  });

  it("uses multiple lanes with different seeds for a single ratio", async () => {
    let clock = 0;
    let activeNow = 0;
    let maxActive = 0;
    const seenSeeds: number[] = [];

    const engine: Engine = async (job) => {
      activeNow++;
      if (activeNow > maxActive) maxActive = activeNow;
      seenSeeds.push(job.seed);
      await new Promise((r) => setTimeout(r, 15));
      activeNow--;
      clock += 4000;
      return sideBySide(job);
    };

    const runs = makeRuns({ engine, lanes: 2, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 2 },
      direction: "all",
      limits: { maxPlies: null, maxSets: null, maxLength: null },
      seconds: 15,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => runs.get(added.id)?.state === "done");
    expect(maxActive).toBe(2);
    expect(new Set(seenSeeds).size).toBe(seenSeeds.length);
  });

  it("drops a ratio whose layout exceeds limits.maxLength", async () => {
    let clock = 0;
    const engine: Engine = async (job) => {
      clock += 1000;
      return sideBySide(job);
    };

    const runs = makeRuns({ engine, lanes: 1, threads: 1, now: () => clock });
    const added = runs.add({
      input: simpleOrder,
      kind: "single",
      ratio: { M: 2 },
      direction: "all",
      limits: { maxPlies: null, maxSets: null, maxLength: 15 },
      seconds: 10,
    });
    expect(added.ok).toBe(true);
    if (!added.ok) return;

    await waitFor(() => runs.get(added.id)?.state === "failed");
    expect(runs.get(added.id)?.error).toBeTruthy();
  });
});
