import { describe, expect, it } from "vitest";
import type { Limits, PlanRow } from "./api.ts";
import { bestPerOrder, parseRunName, runName } from "./runs.ts";

describe("run names", () => {
  it("formats with vi-VN grouping", () => {
    expect(runName("order", 810)).toBe("Đơn · 810 bộ");
    expect(runName("single", 1)).toBe("Lẻ · 1 bộ");
    expect(runName("order", 12345)).toBe("Đơn · 12.345 bộ");
  });

  it("parses back exactly", () => {
    expect(parseRunName("Đơn · 810 bộ")).toEqual({ kind: "order", sets: 810 });
    expect(parseRunName("Lẻ · 1 bộ")).toEqual({ kind: "single", sets: 1 });
    expect(parseRunName("Đơn · 12.345 bộ")).toEqual({ kind: "order", sets: 12345 });
    for (const sets of [0, 7, 810, 12345, 1000000]) {
      for (const kind of ["order", "single"] as const) {
        expect(parseRunName(runName(kind, sets))).toEqual({ kind, sets });
      }
    }
  });

  it("rejects other names", () => {
    for (const name of ["Đơn · 810", "Lẻ · 01 bộ", "Đơn · 1.2.3 bộ", "Đơn 810 bộ", "Bản sửa", ""]) {
      expect(parseRunName(name)).toBeNull();
    }
  });
});

describe("bestPerOrder", () => {
  const limits: Limits = { max_plies: null, max_sets: null, table_len: null };
  const row = (over: Partial<PlanRow>): PlanRow => ({
    plan_id: "p",
    name: "Đơn · 810 bộ",
    order_name: "228.json",
    order_key: "k1",
    created: "2026-12-26T10:00:00Z",
    parent_id: null,
    pinned: false,
    mode: "free",
    limits,
    proposed: limits,
    max_minutes: 5,
    state: "done",
    elapsed_s: 300,
    best: "A",
    efficiency: 84,
    total_m: 715,
    markers: 6,
    spreads: 7,
    rank: 1,
    ...over,
  });

  it("keeps the rank 1 row of each order, with a best option, skipping single runs", () => {
    const rows = [
      row({ plan_id: "a" }),
      row({ plan_id: "b", rank: 2 }),
      row({ plan_id: "c", order_key: "k2", best: null, rank: null, state: "failed" }),
      row({ plan_id: "d", order_key: "k2", name: "Lẻ · 1 bộ" }),
      row({ plan_id: "e", order_key: "k3", name: "Bản sửa" }),
      row({ plan_id: "f" }),
    ];
    expect(bestPerOrder(rows).map((r) => r.plan_id)).toEqual(["a", "e"]);
  });
});
