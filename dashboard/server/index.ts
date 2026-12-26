import type { Stats } from "node:fs";
import { readFile, stat } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import { availableParallelism } from "node:os";
import path from "node:path";
import { parseOrder } from "../src/lib/order.ts";
import type { Direction } from "../src/lib/order.ts";
import type { Limits, Ratio } from "../src/lib/planner.ts";
import type { RunRequest } from "../src/lib/run.ts";
import { runEngine } from "./engine.ts";
import { createRuns } from "./runs.ts";

const HOST = process.env.HOST || "127.0.0.1";
const PORT = Number(process.env.PORT) || 8090;
const MAX_BODY_BYTES = 10 * 1024 * 1024;
const DIST_DIR = path.resolve(import.meta.dirname, "../../web");
const DIRECTIONS: ReadonlySet<string> = new Set(["all", "set", "free"]);

const CONTENT_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".json": "application/json; charset=utf-8",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const lanes = Math.max(1, Math.min(4, Math.floor(availableParallelism() / 5)));
const runs = createRuns({ engine: runEngine, lanes, threads: 4 });

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function sendJson(
  res: ServerResponse,
  status: number,
  body: unknown,
): void {
  const payload = Buffer.from(JSON.stringify(body), "utf8");
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": payload.length,
    "Cache-Control": "no-cache",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(payload);
}

function sendBytes(
  res: ServerResponse,
  status: number,
  contentType: string,
  cacheControl: string,
  data: Buffer,
): void {
  res.writeHead(status, {
    "Content-Type": contentType,
    "Content-Length": data.length,
    "Cache-Control": cacheControl,
    "X-Content-Type-Options": "nosniff",
  });
  res.end(data);
}

async function readBody(
  req: IncomingMessage,
  maxBytes: number,
): Promise<{ ok: true; text: string } | { ok: false; tooLarge: true }> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > maxBytes) {
      return { ok: false, tooLarge: true };
    }
    chunks.push(buf);
  }
  return { ok: true, text: Buffer.concat(chunks).toString("utf8") };
}

function validateRunRequest(
  raw: unknown,
): { ok: true; value: RunRequest } | { ok: false; errors: string[] } {
  if (!isRecord(raw)) {
    return { ok: false, errors: ["Dữ liệu yêu cầu phải là một đối tượng JSON."] };
  }

  const errors: string[] = [];

  let parsedOrder: ReturnType<typeof parseOrder> | null = null;
  if (!isRecord(raw.input)) {
    errors.push("Trường input phải là một đối tượng dữ liệu đơn hàng.");
  } else {
    parsedOrder = parseOrder(JSON.stringify(raw.input));
    if (!parsedOrder.ok) {
      errors.push(...parsedOrder.errors);
    }
  }

  const kind = raw.kind;
  if (kind !== "order" && kind !== "single") {
    errors.push("Trường kind phải là \"order\" hoặc \"single\".");
  }

  const direction = raw.direction;
  if (typeof direction !== "string" || !DIRECTIONS.has(direction)) {
    errors.push("Hướng trải phải là \"all\", \"set\" hoặc \"free\".");
  }

  const seconds = raw.seconds;
  if (
    typeof seconds !== "number" ||
    !Number.isFinite(seconds) ||
    seconds < 10 ||
    seconds > 900
  ) {
    errors.push("Thời gian chạy (seconds) phải là số hữu hạn từ 10 đến 900.");
  }

  let limits: Limits = { maxPlies: null, maxSets: null, maxLength: null };
  if (!isRecord(raw.limits)) {
    errors.push("Trường limits phải là một đối tượng.");
  } else {
    const { maxPlies, maxSets, maxLength } = raw.limits;
    if (
      maxPlies !== null &&
      (typeof maxPlies !== "number" || !Number.isInteger(maxPlies) || maxPlies < 1)
    ) {
      errors.push("Giới hạn số lớp (maxPlies) phải là null hoặc số nguyên >= 1.");
    }
    if (
      maxSets !== null &&
      (typeof maxSets !== "number" ||
        !Number.isInteger(maxSets) ||
        maxSets < 1 ||
        maxSets > 12)
    ) {
      errors.push("Giới hạn số bộ (maxSets) phải là null hoặc số nguyên từ 1 đến 12.");
    }
    if (
      maxLength !== null &&
      (typeof maxLength !== "number" || !Number.isFinite(maxLength) || maxLength <= 0)
    ) {
      errors.push("Giới hạn chiều dài (maxLength) phải là null hoặc số dương.");
    }
    limits = {
      maxPlies: typeof maxPlies === "number" ? maxPlies : null,
      maxSets: typeof maxSets === "number" ? maxSets : null,
      maxLength: typeof maxLength === "number" ? maxLength : null,
    };
  }

  let ratio: Ratio | undefined;
  if (parsedOrder?.ok) {
    const data = parsedOrder.value.data;
    if (kind === "single") {
      if (!isRecord(raw.ratio)) {
        errors.push("Chế độ một sơ đồ cần tỷ lệ (ratio) hợp lệ.");
      } else {
        const knownSizes = new Set(data.pieces.map((p) => p.size));
        const clean: Ratio = {};
        let total = 0;
        for (const [size, count] of Object.entries(raw.ratio)) {
          if (!knownSizes.has(size)) {
            errors.push(`Size "${size}" trong tỷ lệ không tồn tại.`);
            continue;
          }
          if (typeof count !== "number" || !Number.isInteger(count) || count < 0) {
            errors.push(`Số bộ cho size "${size}" phải là số nguyên >= 0.`);
            continue;
          }
          if (count > 0) clean[size] = count;
          total += count;
        }
        if (total < 1 || total > 12) {
          errors.push("Tổng số bộ trong tỷ lệ phải từ 1 đến 12.");
        }
        ratio = clean;
      }
    } else if (kind === "order") {
      const hasAny = Object.values(data.order).some((qty) => qty > 0);
      if (!hasAny) {
        errors.push("Đơn hàng phải có ít nhất một size có số lượng > 0.");
      }
    }
  }

  if (errors.length > 0 || !parsedOrder?.ok) {
    return { ok: false, errors };
  }

  const value: RunRequest = {
    input: parsedOrder.value.data,
    kind: kind as "order" | "single",
    direction: direction as Direction,
    limits,
    seconds: seconds as number,
  };
  if (ratio !== undefined) value.ratio = ratio;
  return { ok: true, value };
}

async function serveStatic(pathname: string, res: ServerResponse): Promise<void> {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    sendJson(res, 404, { errors: ["Không tìm thấy tệp."] });
    return;
  }
  if (decoded.includes("\0")) {
    sendJson(res, 404, { errors: ["Không tìm thấy tệp."] });
    return;
  }
  const reqPath = decoded === "/" ? "/index.html" : decoded;
  const rel = reqPath.replace(/^\/+/, "");
  const resolved = path.resolve(DIST_DIR, rel);
  const relativeBack = path.relative(DIST_DIR, resolved);
  if (
    relativeBack.startsWith("..") ||
    path.isAbsolute(relativeBack) ||
    relativeBack.length === 0
  ) {
    sendJson(res, 404, { errors: ["Không tìm thấy tệp."] });
    return;
  }

  let info: Stats;
  try {
    info = await stat(resolved);
  } catch {
    sendJson(res, 404, { errors: ["Không tìm thấy tệp."] });
    return;
  }
  if (!info.isFile()) {
    sendJson(res, 404, { errors: ["Không tìm thấy tệp."] });
    return;
  }

  const data = await readFile(resolved);
  const ext = path.extname(resolved).toLowerCase();
  const contentType = CONTENT_TYPES[ext] ?? "application/octet-stream";
  const normalizedRel = relativeBack.replace(/\\/g, "/");
  const cacheControl = normalizedRel.startsWith("assets/")
    ? "public, max-age=31536000, immutable"
    : "no-cache";
  sendBytes(res, 200, contentType, cacheControl, data);
}

function decodeId(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
): Promise<void> {
  const method = req.method ?? "GET";
  const url = new URL(req.url ?? "/", `http://${req.headers.host || HOST}`);
  const pathname = url.pathname;

  if (method === "POST" && pathname === "/api/runs") {
    const body = await readBody(req, MAX_BODY_BYTES);
    if (!body.ok) {
      // The rest of the body is never read, so this connection cannot be reused.
      res.setHeader("Connection", "close");
      sendJson(res, 413, { errors: ["Dữ liệu gửi lên vượt quá giới hạn 10 MB."] });
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(body.text);
    } catch {
      sendJson(res, 400, { errors: ["Nội dung gửi lên không phải JSON hợp lệ."] });
      return;
    }
    const validated = validateRunRequest(parsed);
    if (!validated.ok) {
      sendJson(res, 400, { errors: validated.errors });
      return;
    }
    const added = runs.add(validated.value);
    if (!added.ok) {
      const code = added.error.startsWith("Hàng đợi đã đầy") ? 429 : 400;
      sendJson(res, code, { errors: [added.error] });
      return;
    }
    sendJson(res, 202, { id: added.id });
    return;
  }

  const stopMatch = /^\/api\/runs\/([^/]+)\/stop$/.exec(pathname);
  if (method === "POST" && stopMatch) {
    const id = decodeId(stopMatch[1]);
    if (!id || !runs.stop(id)) {
      sendJson(res, 404, { errors: ["Không tìm thấy lượt chạy."] });
      return;
    }
    sendJson(res, 200, runs.get(id));
    return;
  }

  const getMatch = /^\/api\/runs\/([^/]+)$/.exec(pathname);
  if (method === "GET" && getMatch) {
    const id = decodeId(getMatch[1]);
    const status = id ? runs.get(id) : undefined;
    if (!status) {
      sendJson(res, 404, { errors: ["Không tìm thấy lượt chạy."] });
      return;
    }
    const rawSince = url.searchParams.get("since");
    const parsedSince = rawSince !== null ? Number(rawSince) : -1;
    const since = Number.isFinite(parsedSince) ? parsedSince : -1;
    if (status.version <= since) {
      const { layouts: _layouts, ...rest } = status;
      void _layouts;
      sendJson(res, 200, rest);
      return;
    }
    sendJson(res, 200, status);
    return;
  }

  if (pathname.startsWith("/api/")) {
    sendJson(res, 404, { errors: ["Không tìm thấy đường dẫn."] });
    return;
  }

  if (method !== "GET") {
    sendJson(res, 405, { errors: ["Phương thức không được hỗ trợ."] });
    return;
  }

  await serveStatic(pathname, res);
}

const server = createServer((req, res) => {
  handleRequest(req, res).catch(() => {
    if (!res.headersSent) {
      sendJson(res, 500, { errors: ["Lỗi máy chủ nội bộ."] });
    } else {
      res.end();
    }
  });
});

let shuttingDown = false;
function shutdown(): void {
  if (shuttingDown) return;
  shuttingDown = true;
  runs.close();
  server.close(() => {
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);

server.listen(PORT, HOST, () => {
  process.stdout.write(`Cut planner server listening on http://${HOST}:${PORT}\n`);
});
