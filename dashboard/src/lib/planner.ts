import type { Order, Piece } from "./order.ts";
import { setAreas, sizesOf } from "./order.ts";

export type Limits = {
  maxPlies: number | null;
  maxSets: number | null;
  maxLength: number | null;
};
export type Ratio = Record<string, number>;
export type PlanMarker = { ratio: Ratio; plies: number };
export type Plan = { markers: PlanMarker[] };

export const PROPOSED = { maxPlies: 80, maxSets: 6 };

const MAX_RATIOS = 3000;
const BEAM_WIDTH = 120;
const MAX_DEPTH = 12;
const LAMBDA_FACTORS = [0.001, 0.008, 0.03];
const MAX_FINISHED_KEEP = 500;

function compareKeys(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function ratioKey(ratio: Ratio): string {
  return JSON.stringify(
    Object.entries(ratio)
      .filter(([, count]) => count > 0)
      .sort(([a], [b]) => compareKeys(a, b)),
  );
}

export function splitPlies(plies: number, maxPlies: number): number[] {
  if (plies <= 0) return [];
  const spreads = Math.ceil(plies / maxPlies);
  const base = Math.floor(plies / spreads);
  const extra = plies % spreads;
  const out: number[] = new Array(spreads);
  for (let i = 0; i < spreads; i++) {
    out[i] = i < extra ? base + 1 : base;
  }
  return out;
}

function efficiencyForSets(n: number): number {
  if (n <= 1) return 0.7;
  if (n === 2) return 0.8;
  if (n === 3) return 0.82;
  if (n === 4) return 0.84;
  if (n === 5) return 0.845;
  if (n === 6) return 0.85;
  if (n === 7) return 0.855;
  return 0.86;
}

function pieceXExtent(p: Piece): number {
  let minX = Infinity;
  let maxX = -Infinity;
  for (const [x] of p.vertices) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
  }
  return maxX - minX;
}

function maxExtentsBySize(pieces: Piece[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const p of pieces) {
    const ext = pieceXExtent(p);
    if (out[p.size] === undefined || ext > out[p.size]) out[p.size] = ext;
  }
  return out;
}

export function estimateLength(
  ratio: Ratio,
  areas: Record<string, number>,
  W: number,
  pieces: Piece[],
): number {
  const extents = maxExtentsBySize(pieces);
  let totalSets = 0;
  let sumArea = 0;
  let minLen = 0;
  for (const [size, count] of Object.entries(ratio)) {
    if (count <= 0) continue;
    totalSets += count;
    sumArea += (areas[size] ?? 0) * count;
    const ext = extents[size] ?? 0;
    if (ext > minLen) minLen = ext;
  }
  if (totalSets === 0) return 0;
  return Math.max(sumArea / (W * efficiencyForSets(totalSets)), minLen);
}

// Counts non-zero integer vectors of length numSizes with sum <= maxTotal, capped at limit.
function countRatiosBounded(
  numSizes: number,
  maxTotal: number,
  limit: number,
): number {
  // C(numSizes + maxTotal, maxTotal) - 1
  const k = Math.min(numSizes, maxTotal);
  let res = 1;
  for (let i = 1; i <= k; i++) {
    res = (res * (numSizes + maxTotal - k + i)) / i;
    if (res >= limit + 1) return limit + 1;
  }
  return Math.round(res) - 1;
}

type Candidate = {
  idxs: number[];
  cnts: number[];
  ratio: Ratio;
  key: string;
  estLen: number;
};

type SearchNode = {
  rem: number[];
  nonZeroCount: number;
  fabric: number;
  cost: number;
  candIdx: number;
  plies: number;
  parent: SearchNode | null;
};

type FinishedPlan = {
  planKey: string;
  plan: Plan;
  fabric: number;
  cost: number;
};

function buildFinishedPlan(
  parent: SearchNode,
  lastCandIdx: number,
  lastPlies: number,
  candidates: Candidate[],
): FinishedPlan {
  const merged = new Map<string, { ratio: Ratio; plies: number; estLen: number }>();
  const add = (ci: number, plies: number) => {
    const c = candidates[ci];
    const prev = merged.get(c.key);
    if (prev) {
      prev.plies += plies;
    } else {
      merged.set(c.key, { ratio: c.ratio, plies, estLen: c.estLen });
    }
  };
  add(lastCandIdx, lastPlies);
  let cur: SearchNode | null = parent;
  while (cur && cur.candIdx >= 0) {
    add(cur.candIdx, cur.plies);
    cur = cur.parent;
  }

  const entries = [...merged.entries()];
  const planKey = JSON.stringify(
    entries
      .map(([k, v]) => [k, v.plies] as const)
      .sort(([a], [b]) => compareKeys(a, b)),
  );
  const markers: PlanMarker[] = entries
    .map(([, v]) => ({ ratio: v.ratio, plies: v.plies, score: v.plies * v.estLen }))
    .sort((a, b) => b.score - a.score)
    .map(({ ratio, plies }) => ({ ratio, plies }));

  return { planKey, plan: { markers }, fabric: 0, cost: 0 };
}

export function makePlans(
  data: Order,
  limits: Limits,
): { ok: true; plans: Plan[] } | { ok: false; error: string } {
  if (!(data.W > 0) || !Number.isFinite(data.W)) {
    return { ok: false, error: "Khổ vải (W) phải lớn hơn 0." };
  }
  const requestedMaxSets = limits.maxSets ?? PROPOSED.maxSets;
  if (!Number.isFinite(requestedMaxSets) || requestedMaxSets < 1) {
    return { ok: false, error: "Số bộ tối đa trên một sơ đồ phải >= 1." };
  }
  if (
    limits.maxLength !== null &&
    (!Number.isFinite(limits.maxLength) || limits.maxLength <= 0)
  ) {
    return { ok: false, error: "Chiều dài bàn cắt tối đa phải lớn hơn 0." };
  }
  if (
    limits.maxPlies !== null &&
    (!Number.isFinite(limits.maxPlies) || limits.maxPlies < 1)
  ) {
    return { ok: false, error: "Số lớp tối đa phải >= 1." };
  }

  const areas = setAreas(data.pieces);
  const extents = maxExtentsBySize(data.pieces);
  const pieceSizes = new Set(data.pieces.map((p) => p.size));
  const sizes = sizesOf(data.pieces).filter((s) => (data.order[s] ?? 0) > 0);

  for (const [s, qty] of Object.entries(data.order)) {
    if (qty > 0 && !pieceSizes.has(s)) {
      return {
        ok: false,
        error: `Size "${s}" có đơn hàng nhưng không có mảnh tương ứng.`,
      };
    }
  }
  if (sizes.length === 0) {
    return { ok: false, error: "Đơn hàng không có size nào có số lượng > 0." };
  }

  const initialRem = sizes.map((s) => data.order[s]);
  const sizeAreas = sizes.map((s) => areas[s] ?? 0);
  const sizeExtents = sizes.map((s) => extents[s] ?? 0);

  let totalArea = 0;
  for (let i = 0; i < sizes.length; i++) {
    totalArea += initialRem[i] * sizeAreas[i];
  }

  // Ensure every ordered single set fits the table length limit.
  if (limits.maxLength !== null) {
    for (let i = 0; i < sizes.length; i++) {
      const fitLen = Math.max(sizeAreas[i] / (data.W * 0.6), sizeExtents[i]);
      if (fitLen > limits.maxLength) {
        return {
          ok: false,
          error: `Không có bộ đơn lẻ nào vừa bàn cắt: size "${sizes[i]}" cần tối thiểu ${Math.ceil(fitLen)} mm (giới hạn ${limits.maxLength} mm).`,
        };
      }
    }
  }

  let effectiveMaxSets = Math.floor(requestedMaxSets);
  while (
    effectiveMaxSets > 1 &&
    countRatiosBounded(sizes.length, effectiveMaxSets, MAX_RATIOS) >= MAX_RATIOS
  ) {
    effectiveMaxSets--;
  }

  const candidates: Candidate[] = [];
  const counts = new Array<number>(sizes.length).fill(0);

  const enumerate = (
    idx: number,
    totalSets: number,
    sumArea: number,
    maxExt: number,
  ) => {
    if (idx === sizes.length) {
      if (totalSets === 0) return;
      if (limits.maxLength !== null) {
        const f = totalSets === 1 ? 0.6 : 0.76;
        const fitLen = Math.max(sumArea / (data.W * f), maxExt);
        if (fitLen > limits.maxLength) return;
      }
      const idxs: number[] = [];
      const cnts: number[] = [];
      const ratio: Ratio = {};
      for (let i = 0; i < sizes.length; i++) {
        if (counts[i] > 0) {
          idxs.push(i);
          cnts.push(counts[i]);
          ratio[sizes[i]] = counts[i];
        }
      }
      const estLen = Math.max(
        sumArea / (data.W * efficiencyForSets(totalSets)),
        maxExt,
      );
      candidates.push({
        idxs,
        cnts,
        ratio,
        key: ratioKey(ratio),
        estLen,
      });
      return;
    }

    const remSets = effectiveMaxSets - totalSets;
    const maxForSize = Math.min(remSets, initialRem[idx]);
    const areaI = sizeAreas[idx];
    const extI = sizeExtents[idx];

    for (let c = 0; c <= maxForSize; c++) {
      const nextArea = sumArea + c * areaI;
      const nextExt = c > 0 && extI > maxExt ? extI : maxExt;
      // Since f = 0.76 is the largest factor, exceeding maxLength here rules out adding more sets.
      if (
        limits.maxLength !== null &&
        totalSets + c > 0 &&
        Math.max(nextArea / (data.W * 0.76), nextExt) > limits.maxLength
      ) {
        break;
      }
      counts[idx] = c;
      enumerate(idx + 1, totalSets + c, nextArea, nextExt);
    }
    counts[idx] = 0;
  };

  enumerate(0, 0, 0, 0);

  if (candidates.length === 0) {
    return {
      ok: false,
      error: "Không tìm được tỷ lệ sơ đồ nào vừa với giới hạn bàn cắt.",
    };
  }

  const lambdaScale = totalArea / (data.W * 0.85);
  const finishedByFabric = new Map<string, FinishedPlan>();
  let worstFinishedKey = "";
  let worstFinishedFabric = -Infinity;

  const refreshWorstFinished = () => {
    worstFinishedFabric = -Infinity;
    worstFinishedKey = "";
    for (const [k, fp] of finishedByFabric) {
      if (fp.fabric > worstFinishedFabric) {
        worstFinishedFabric = fp.fabric;
        worstFinishedKey = k;
      }
    }
  };

  const bestSeeds: FinishedPlan[] = [];

  for (const factor of LAMBDA_FACTORS) {
    const lambda = factor * lambdaScale;
    let beam: SearchNode[] = [
      {
        rem: initialRem,
        nonZeroCount: sizes.length,
        fabric: 0,
        cost: 0,
        candIdx: -1,
        plies: 0,
        parent: null,
      },
    ];
    let bestForLambda: FinishedPlan | null = null;

    for (let depth = 0; depth < MAX_DEPTH && beam.length > 0; depth++) {
      const nextMap = new Map<string, SearchNode>();
      let worstKey = "";
      let worstCost = -Infinity;

      const refreshWorst = () => {
        worstCost = -Infinity;
        worstKey = "";
        for (const [k, n] of nextMap) {
          if (n.cost > worstCost) {
            worstCost = n.cost;
            worstKey = k;
          }
        }
      };

      for (let bi = 0; bi < beam.length; bi++) {
        const st = beam[bi];
        const stRem = st.rem;
        const stNZ = st.nonZeroCount;

        for (let ci = 0; ci < candidates.length; ci++) {
          const c = candidates[ci];
          const idxs = c.idxs;
          const cnts = c.cnts;

          let plies = Infinity;
          for (let j = 0; j < idxs.length; j++) {
            const p = Math.floor(stRem[idxs[j]] / cnts[j]);
            if (p === 0) {
              plies = 0;
              break;
            }
            if (p < plies) plies = p;
          }
          if (plies === 0) continue;

          const deltaFabric = plies * c.estLen;
          const nextFabric = st.fabric + deltaFabric;
          const nextCost = st.cost + deltaFabric + lambda;

          let remNZ = stNZ;
          for (let j = 0; j < idxs.length; j++) {
            if (stRem[idxs[j]] - plies * cnts[j] === 0) remNZ--;
          }

          if (remNZ === 0) {
            const beatsBest =
              bestForLambda === null ||
              nextCost < bestForLambda.cost ||
              (nextCost === bestForLambda.cost && nextFabric < bestForLambda.fabric);
            const mightEnterPool =
              finishedByFabric.size < MAX_FINISHED_KEEP ||
              nextFabric < worstFinishedFabric;

            if (beatsBest || mightEnterPool) {
              const fp = buildFinishedPlan(st, ci, plies, candidates);
              fp.fabric = nextFabric;
              fp.cost = nextCost;
              if (beatsBest) bestForLambda = fp;
              if (mightEnterPool) {
                const existing = finishedByFabric.get(fp.planKey);
                if (existing) {
                  if (fp.fabric < existing.fabric) {
                    const wasWorst = fp.planKey === worstFinishedKey;
                    finishedByFabric.set(fp.planKey, fp);
                    if (wasWorst) refreshWorstFinished();
                  }
                } else {
                  if (finishedByFabric.size >= MAX_FINISHED_KEEP) {
                    finishedByFabric.delete(worstFinishedKey);
                  }
                  finishedByFabric.set(fp.planKey, fp);
                  if (finishedByFabric.size >= MAX_FINISHED_KEEP) {
                    refreshWorstFinished();
                  }
                }
              }
            }
            continue;
          }

          if (nextMap.size >= BEAM_WIDTH && nextCost >= worstCost) continue;

          const nextRem = stRem.slice();
          for (let j = 0; j < idxs.length; j++) {
            nextRem[idxs[j]] -= plies * cnts[j];
          }
          const remKey = nextRem.join(",");
          const existing = nextMap.get(remKey);

          if (existing) {
            if (nextCost < existing.cost) {
              const wasWorst = remKey === worstKey;
              nextMap.set(remKey, {
                rem: nextRem,
                nonZeroCount: remNZ,
                fabric: nextFabric,
                cost: nextCost,
                candIdx: ci,
                plies,
                parent: st,
              });
              if (wasWorst) refreshWorst();
            }
          } else {
            if (nextMap.size >= BEAM_WIDTH) {
              nextMap.delete(worstKey);
            }
            nextMap.set(remKey, {
              rem: nextRem,
              nonZeroCount: remNZ,
              fabric: nextFabric,
              cost: nextCost,
              candIdx: ci,
              plies,
              parent: st,
            });
            if (nextMap.size >= BEAM_WIDTH) {
              refreshWorst();
            }
          }
        }
      }

      beam = [...nextMap.values()];
    }

    if (bestForLambda) {
      bestSeeds.push(bestForLambda);
    }
  }

  const chosen: Plan[] = [];
  const chosenKeys = new Set<string>();

  for (const seed of bestSeeds) {
    if (!chosenKeys.has(seed.planKey)) {
      chosenKeys.add(seed.planKey);
      chosen.push(seed.plan);
    }
  }

  if (chosen.length < 3) {
    const rest = [...finishedByFabric.values()].sort((a, b) => a.fabric - b.fabric);
    for (const fp of rest) {
      if (chosen.length >= 3) break;
      if (!chosenKeys.has(fp.planKey)) {
        chosenKeys.add(fp.planKey);
        chosen.push(fp.plan);
      }
    }
  }

  if (chosen.length === 0) {
    return {
      ok: false,
      error: "Không lập được phương án cắt hoàn chỉnh trong giới hạn tìm kiếm.",
    };
  }

  return { ok: true, plans: chosen };
}
