import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, exportUrl, getPlan, listPlans, renamePlan } from "./api.ts";

function stubFetch(impl: (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>) {
  const fake = vi.fn(impl);
  vi.stubGlobal("fetch", fake);
  return fake;
}

async function failure(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (err) {
    return err;
  }
  throw new Error("expected the call to fail");
}

async function apiError(promise: Promise<unknown>): Promise<ApiError> {
  const err = await failure(promise);
  expect(err).toBeInstanceOf(ApiError);
  return err as ApiError;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ApiError", () => {
  it("uses the server's own Vietnamese text from a JSON body", async () => {
    stubFetch(async () =>
      new Response(JSON.stringify({ error: "Không tìm thấy kế hoạch." }), { status: 404 }),
    );
    const err = await apiError(getPlan("p1"));
    expect(err.status).toBe(404);
    expect(err.message).toBe("Không tìm thấy kế hoạch.");
  });

  it("falls back to the status for a body that is not JSON", async () => {
    stubFetch(async () => new Response("<html>Bad gateway</html>", { status: 502 }));
    const err = await apiError(getPlan("p1"));
    expect(err.status).toBe(502);
    expect(err.message).toBe("Máy chủ lỗi (502)");
  });

  it("turns a network failure into status 0", async () => {
    stubFetch(async () => {
      throw new TypeError("fetch failed");
    });
    const err = await apiError(listPlans());
    expect(err.status).toBe(0);
    expect(err.message).toBe("Không kết nối được máy chủ.");
  });

  it("lets an abort pass through unchanged", async () => {
    const controller = new AbortController();
    const reason = new DOMException("stopped", "AbortError");
    controller.abort(reason);
    stubFetch(async (_input, init) => {
      throw init?.signal?.reason;
    });
    expect(await failure(getPlan("p1", controller.signal))).toBe(reason);
  });
});

describe("requests", () => {
  it("encodes ids and sends JSON", async () => {
    const fake = stubFetch(async () => new Response(null, { status: 204 }));
    await renamePlan("a/b", "Mới");
    expect(fake).toHaveBeenCalledWith(
      "/api/final/plans/a%2Fb",
      expect.objectContaining({
        method: "PATCH",
        body: JSON.stringify({ name: "Mới" }),
        headers: { "Content-Type": "application/json" },
      }),
    );
  });

  it("lists plans newest first and returns the parsed body", async () => {
    const fake = stubFetch(async () => new Response("[]", { status: 200 }));
    expect(await listPlans()).toEqual([]);
    expect(fake.mock.calls[0][0]).toBe("/api/final/plans?sort=new");
  });

  it("builds download links", () => {
    expect(exportUrl("a b", "A")).toBe("/api/final/plans/a%20b/options/A/export");
  });
});
