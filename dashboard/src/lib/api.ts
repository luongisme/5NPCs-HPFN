import type { Point } from "./order.ts";

export type Mode = "one" | "set" | "free";
export type Key = "A" | "B" | "C";
export type State = "queued" | "running" | "done" | "stopped" | "failed";
export type Limits = { max_plies: number | null; max_sets: number | null; table_len: number | null };
export type ServerPiece = { size: string; id: string; quantity: number; vertices: Point[] };
export type ServerOrder = {
  order_id: string;
  width: number;
  table_len: number | null;
  order: { size: string; quantity: number }[];
  pieces: ServerPiece[];
  warnings: string[];
};
export type OptionSummary = {
  key: Key;
  name: string;
  valid: boolean;
  edited: boolean;
  efficiency: number;
  total_m: number;
  markers: number;
  spreads: number;
  same_as?: Key;
  reference?: boolean;
};
export type PlanStatus = {
  state: State;
  queue_place: number;
  elapsed_s: number;
  step: string;
  best: Key | null;
  proposed: Limits;
  options: OptionSummary[];
  warning?: string;
};
export type Placed = {
  set_id: number;
  size: string;
  piece_id: string;
  copy: number;
  angle: 0 | 180;
  tx: number;
  ty: number;
  locked: boolean;
};
export type Ratio = { size: string; sets: number }[];
export type Marker = {
  marker_id: number;
  ratio: Ratio;
  spreads: number[];
  length_m: number;
  efficiency: number;
  placements: Placed[];
};
export type OptionDetail = {
  key: Key;
  name: string;
  mode: Mode;
  width: number;
  edited: boolean;
  proposed: Limits;
  metrics: {
    markers: number;
    spreads: number;
    total_m: number;
    efficiency: number;
    avg_m: number;
    per_size_m: { size: string; m: number }[];
    waste_m: number;
    minutes: number;
  };
  markers: Marker[];
};
export type PlanRow = {
  plan_id: string;
  name: string;
  order_name: string | null;
  order_key: string;
  created: string;
  parent_id: string | null;
  pinned: boolean;
  mode: Mode;
  limits: Limits;
  proposed: Limits;
  max_minutes: number;
  state: State;
  elapsed_s: number;
  best: Key | null;
  efficiency: number | null;
  total_m: number | null;
  markers: number | null;
  spreads: number | null;
  rank: number | null;
};
export type CheckResult = {
  ok: boolean;
  length_m: number;
  efficiency: number;
  problems: { kind: string; a?: number; b?: number }[];
  incomplete_sets: { set_id: number; size: string; missing: string[] }[];
  more_problems?: boolean;
};
export type NestView = { state: State; elapsed_s: number; marker: Marker | null; error?: string };
/** Which order, mode and limits a layout is judged by. */
export type LayoutOwner = { plan_id: string } | { order_id: string; mode: Mode };
export type PlanRequest = {
  order_id: string;
  order_name: string | null;
  mode: Mode;
  limits: Limits;
  angles: { size: string; id: string; angle: 0 | 180 }[];
  max_minutes: number;
};

const BASE = "/api/final";

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

async function request<T>(
  method: string,
  path: string,
  body: string | undefined,
  signal: AbortSignal | undefined,
): Promise<T> {
  let res: Response;
  let text: string;
  try {
    res = await fetch(BASE + path, {
      method,
      body,
      headers: body === undefined ? undefined : { "Content-Type": "application/json" },
      signal,
    });
    text = await res.text();
  } catch (err) {
    if (signal?.aborted) throw err;
    throw new ApiError(0, "Không kết nối được máy chủ.");
  }
  const data = parseJson(text);
  if (!res.ok || (text !== "" && data === undefined)) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Máy chủ lỗi (${res.status})`;
    throw new ApiError(res.status, message);
  }
  return data as T;
}

const planPath = (id: string) => `/plans/${encodeURIComponent(id)}`;
const optionPath = (id: string, key: Key) => `${planPath(id)}/options/${encodeURIComponent(key)}`;

/** `json` is the body built by `toServerOrder`. */
export function uploadOrder(json: string, signal?: AbortSignal): Promise<ServerOrder> {
  return request("POST", "/orders", json, signal);
}

export function variantOrder(id: string, width: number, order: ServerOrder["order"]): Promise<ServerOrder> {
  return request("POST", `/orders/${encodeURIComponent(id)}/variant`, JSON.stringify({ width, order }), undefined)
}

export function createPlan(plan: PlanRequest, signal?: AbortSignal): Promise<{ plan_id: string }> {
  return request("POST", "/plans", JSON.stringify(plan), signal);
}

export function renamePlan(id: string, name: string, signal?: AbortSignal): Promise<void> {
  return request("PATCH", planPath(id), JSON.stringify({ name }), signal);
}

export function pinPlan(id: string, pinned: boolean): Promise<Pick<PlanRow, "plan_id" | "name" | "pinned">> {
  return request("PATCH", planPath(id), JSON.stringify({ pinned }), undefined)
}

export function continuePlan(id: string, max_minutes: number): Promise<{ plan_id: string }> {
  return request("POST", `${planPath(id)}/continue`, JSON.stringify({ max_minutes }), undefined)
}

export function rerunPlan(id: string, settings: Pick<PlanRequest, "mode" | "limits" | "angles" | "max_minutes">): Promise<{ plan_id: string }> {
  return request("POST", `${planPath(id)}/rerun`, JSON.stringify(settings), undefined)
}

export function getPlan(id: string, signal?: AbortSignal): Promise<PlanStatus> {
  return request("GET", planPath(id), undefined, signal);
}

export function listPlans(signal?: AbortSignal): Promise<PlanRow[]> {
  return request("GET", "/plans?sort=new", undefined, signal);
}

export function getPlanOrder(id: string, signal?: AbortSignal): Promise<ServerOrder> {
  return request("GET", `${planPath(id)}/order`, undefined, signal);
}

export function getOption(id: string, key: Key, signal?: AbortSignal): Promise<OptionDetail> {
  return request("GET", optionPath(id, key), undefined, signal);
}

export function stopPlan(id: string, signal?: AbortSignal): Promise<void> {
  return request("POST", `${planPath(id)}/stop`, undefined, signal);
}

export function startNest(
  body: { order_id: string; mode: Mode; ratio: Ratio | null; max_sets: number | null; table_len: number | null; seconds: number },
  signal?: AbortSignal,
): Promise<{ nest_id: string }> {
  return request("POST", "/nest", JSON.stringify(body), signal);
}

export function startRenest(
  owner: LayoutOwner,
  ratio: Ratio,
  placements: Placed[],
  seconds: number,
  signal?: AbortSignal,
): Promise<{ nest_id: string }> {
  return request("POST", "/renest", JSON.stringify({ ...owner, ratio, placements, seconds }), signal);
}

/** Polls until the nest ends; the server has no way to stop one early. */
export async function waitNest(id: string, signal?: AbortSignal, onElapsed?: (seconds: number) => void): Promise<Marker> {
  for (;;) {
    const view = await request<NestView>("GET", `/nest/${encodeURIComponent(id)}`, undefined, signal);
    onElapsed?.(view.elapsed_s)
    if (view.marker) return view.marker;
    if (view.state === "failed") throw new ApiError(422, view.error ?? "Không tìm thấy sơ đồ hợp lệ.");
    await new Promise((done) => setTimeout(done, 500));
    signal?.throwIfAborted();
  }
}

export function checkMarker(
  owner: LayoutOwner,
  ratio: Ratio,
  placements: Placed[],
  signal?: AbortSignal,
): Promise<CheckResult> {
  return request("POST", "/check", JSON.stringify({ ...owner, ratio, placements }), signal);
}

export function saveMarker(
  id: string,
  key: Key,
  marker_id: number,
  ratio: Ratio,
  placements: Placed[],
  signal?: AbortSignal,
): Promise<OptionDetail> {
  const path = `${optionPath(id, key)}/markers/${encodeURIComponent(marker_id)}`;
  return request("PUT", path, JSON.stringify({ ratio, placements }), signal);
}

export function exportUrl(id: string, key: Key): string {
  return `${BASE}${optionPath(id, key)}/export`;
}

export function reportUrl(id: string, key: Key): string {
  return `${BASE}${optionPath(id, key)}/report`;
}
