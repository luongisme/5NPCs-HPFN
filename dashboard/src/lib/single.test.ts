import { afterEach, describe, expect, it, vi } from "vitest";
import type { Marker, OptionDetail, ServerPiece } from "./api.ts";
import { parseBig } from "./format.ts";
import { produced } from "./runs.ts";
import { nestInRounds, singleDetail } from "./single.ts";

const rect = (w: number, h: number): [number, number][] => [[0, 0], [w, 0], [w, h], [0, h]];
const pieces: ServerPiece[] = [
  { size: "S", id: "a", quantity: 2, vertices: rect(100, 500) },
  { size: "M", id: "a", quantity: 1, vertices: rect(200, 1000) },
];
const marker = (length_m: number): Marker => ({ marker_id: 7, ratio: [], spreads: [], length_m, efficiency: 0, placements: [] });

it("reads Vietnamese thousands, and leaves decimals alone", () => {
  expect(["45.000", "1.234.567", "1500", "1500,5", "0.950", "", "abc", "0"].map(parseBig)).toEqual(
    [45000, 1234567, 1500, 1500.5, 0.95, null, null, null],
  );
});

it("counts produced sets over every spread", () => {
  const detail = {
    markers: [
      { ratio: [{ size: "S", sets: 2 }, { size: "M", sets: 1 }], spreads: [20, 10] },
      { ratio: [{ size: "S", sets: 1 }], spreads: [5] },
    ],
  } as OptionDetail;
  expect([...produced(detail)]).toEqual([["S", 65], ["M", 30]]);
});

it("measures a single marker with the brief's formulas", () => {
  const { metrics, markers } = singleDetail({
    id: "le-1", order_name: "x", created: "", mode: "set", width: 1000, table_len: null, pieces,
    ratio: [{ size: "S", sets: 2 }, { size: "M", sets: 1 }], marker: marker(0.5), elapsed_s: 30, edited: false,
  });
  // Areas: S 100,000 mm² a set, M 200,000. One ply holds 400,000 of 500,000 mm².
  expect(metrics.efficiency).toBeCloseTo(80);
  expect(metrics.waste_m).toBeCloseTo(0.1);
  expect(metrics.avg_m).toBeCloseTo(0.5 / 3);
  expect(metrics.per_size_m.map((s) => s.m)).toEqual([expect.closeTo(0.125), expect.closeTo(0.25)]);
  expect(markers[0].spreads).toEqual([1]);
});

describe("nestInRounds", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("starts each round from the best marker, never takes a longer one, and stops on abort", async () => {
    const lengths = [2, 1.5, 1.8];
    const calls: string[] = [];
    const stop = new AbortController();
    vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
      if (init?.method === "POST") {
        calls.push(url.split("/").at(-1) ?? "");
        return new Response('{"nest_id":"n"}');
      }
      return new Response(JSON.stringify({ state: "done", elapsed_s: 1, marker: marker(lengths.shift() ?? 9) }));
    });
    const seen: number[] = [];
    await nestInRounds(
      { order_id: "o", mode: "set", ratio: [], table_len: null, seconds: 60 },
      (m) => {
        seen.push(m.length_m);
        if (seen.length === 2) stop.abort();
      },
      stop.signal,
    ).catch(() => {});
    expect(seen).toEqual([2, 1.5]);
    expect(calls.slice(0, 2)).toEqual(["nest", "renest"]);
  });

  it("reports the server's reason when no marker exists at all", async () => {
    vi.stubGlobal("fetch", async () => new Response('{"error":"Không khả thi."}', { status: 400 }));
    await expect(
      nestInRounds({ order_id: "o", mode: "one", ratio: [], table_len: 1, seconds: 60 }, () => {}, new AbortController().signal),
    ).rejects.toThrow("Không khả thi.");
  });
});
