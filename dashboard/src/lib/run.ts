import type { Placement } from "./check.ts";
import type { Direction, Order } from "./order.ts";
import type { Limits, PlanMarker, Ratio } from "./planner.ts";

export type RunRequest = {
  input: Order;
  kind: "order" | "single";
  ratio?: Ratio;
  direction: Direction;
  limits: Limits;
  seconds: number;
};

export type Layout = {
  length: number;
  placements: Placement[];
};

export type RunStatus = {
  id: string;
  state: "queued" | "running" | "stopping" | "done" | "failed";
  ahead: number;
  elapsedMs: number;
  budgetMs: number;
  version: number;
  plans: { markers: PlanMarker[] }[];
  best: number;
  layouts?: Record<string, Layout>;
  current: string[];
  error?: string;
};
