import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Placement } from "../src/lib/check.ts";
import type { Direction, Order, Piece, Point } from "../src/lib/order.ts";
import type { Ratio } from "../src/lib/planner.ts";

export type EngineJob = {
  data: Order;
  ratio: Ratio;
  direction: Direction;
  seconds: number;
  seed: number;
  threads: number;
};

export type Engine = (job: EngineJob, signal: AbortSignal) => Promise<Placement[]>;

const DEFAULT_ENGINE = path.resolve(
  import.meta.dirname,
  "../../run_final/hpfn_conmeo.exe",
);
const MAX_STDERR_BYTES = 64 * 1024;

type RawPiece = {
  id: string;
  size: string;
  quantity: number;
  vertices: Point[];
  angles?: number[];
};

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

function isPoint(v: unknown): v is Point {
  return (
    Array.isArray(v) &&
    v.length === 2 &&
    typeof v[0] === "number" &&
    Number.isFinite(v[0]) &&
    typeof v[1] === "number" &&
    Number.isFinite(v[1])
  );
}

function isPointArray(v: unknown): v is Point[] {
  return Array.isArray(v) && v.every(isPoint);
}

function lastStderrLine(text: string): string {
  const lines = text.split(/\r?\n/);
  for (let i = lines.length - 1; i >= 0; i--) {
    const trimmed = lines[i].trim();
    if (trimmed.length > 0) return trimmed;
  }
  return "";
}

function buildEngineInput(job: EngineJob): {
  payload: { W: number; pieces: RawPiece[]; order: Record<string, number> };
  setsArg: string;
  sizeBack: Map<string, string>;
  pieceBack: Map<string, string>;
} {
  const activeEntries = Object.entries(job.ratio).filter(([, count]) => count > 0);
  const sizeToAlias = new Map<string, string>();
  const sizeBack = new Map<string, string>();
  const order: Record<string, number> = {};
  const setsParts: string[] = [];

  for (let i = 0; i < activeEntries.length; i++) {
    const [origSize, count] = activeEntries[i];
    const alias = `s${i}`;
    sizeToAlias.set(origSize, alias);
    sizeBack.set(alias, origSize);
    order[alias] = count;
    setsParts.push(`${alias}=${count}`);
  }

  const pieces: RawPiece[] = [];
  const pieceBack = new Map<string, string>();
  for (const p of job.data.pieces as Piece[]) {
    const sizeAlias = sizeToAlias.get(p.size);
    if (sizeAlias === undefined) continue;
    const pieceAlias = `p${pieces.length}`;
    pieceBack.set(pieceAlias, p.id);
    const rawPiece: RawPiece = {
      id: pieceAlias,
      size: sizeAlias,
      quantity: p.quantity,
      vertices: p.vertices,
    };
    if (p.angles !== undefined) rawPiece.angles = [...p.angles];
    pieces.push(rawPiece);
  }

  return {
    payload: { W: job.data.W, pieces, order },
    setsArg: setsParts.join(","),
    sizeBack,
    pieceBack,
  };
}

function parsePlacements(
  text: string,
  sizeBack: Map<string, string>,
  pieceBack: Map<string, string>,
): Placement[] {
  const parsed: unknown = JSON.parse(text);
  if (!isRecord(parsed) || !Array.isArray(parsed.placements)) {
    throw new Error("Engine output missing placements array");
  }
  const out: Placement[] = [];
  for (const item of parsed.placements) {
    if (!isRecord(item)) throw new Error("Invalid placement entry");
    if (
      typeof item.marker_id !== "number" ||
      typeof item.set_id !== "number" ||
      typeof item.size !== "string" ||
      typeof item.piece_id !== "string" ||
      !isPointArray(item.vertices)
    ) {
      throw new Error("Malformed placement fields");
    }
    const origSize = sizeBack.get(item.size);
    const origPieceId = pieceBack.get(item.piece_id);
    if (origSize === undefined || origPieceId === undefined) {
      throw new Error("Engine output references unknown size or piece alias");
    }
    out.push({
      marker_id: item.marker_id,
      set_id: item.set_id,
      size: origSize,
      piece_id: origPieceId,
      vertices: item.vertices,
    });
  }
  return out;
}

export const runEngine: Engine = async (job, signal) => {
  if (signal.aborted) {
    throw new Error("Engine aborted");
  }

  const enginePath = process.env.HPFN_ENGINE || DEFAULT_ENGINE;
  const { payload, setsArg, sizeBack, pieceBack } = buildEngineInput(job);
  const dir = await mkdtemp(path.join(tmpdir(), "hpfn-run-"));

  try {
    const inPath = path.join(dir, "in.json");
    const outPath = path.join(dir, "out.json");
    await writeFile(inPath, JSON.stringify(payload), "utf8");

    const engineArgs = [
      "marker",
      inPath,
      "--sets",
      setsArg,
      "--direction",
      job.direction,
      "--secs",
      String(job.seconds),
      "--threads",
      String(job.threads),
      "--seed",
      String(job.seed),
      "-o",
      outPath,
    ];
    const cmd = enginePath.endsWith(".mjs") ? process.execPath : enginePath;
    const args = enginePath.endsWith(".mjs")
      ? [enginePath, ...engineArgs]
      : engineArgs;

    await new Promise<void>((resolve, reject) => {
      if (signal.aborted) {
        reject(new Error("Engine aborted"));
        return;
      }

      const child = spawn(cmd, args, {
        shell: false,
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
      });

      let stderr = "";
      let killReason: Error | null = null;
      let done = false;

      const finish = (err: Error | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        if (err) reject(err);
        else resolve();
      };

      const killWith = (err: Error) => {
        if (killReason === null) killReason = err;
        try {
          child.kill();
        } catch {
          // Process may have already exited.
        }
      };

      const onAbort = () => killWith(new Error("Engine aborted"));
      signal.addEventListener("abort", onAbort, { once: true });

      const timer = setTimeout(
        () => killWith(new Error(`Engine timed out after ${job.seconds + 15}s`)),
        (job.seconds + 15) * 1000,
      );

      child.stderr?.on("data", (chunk: Buffer) => {
        stderr += chunk.toString("utf8");
        if (stderr.length > MAX_STDERR_BYTES) {
          stderr = stderr.slice(-MAX_STDERR_BYTES);
        }
      });

      child.on("error", (err) => {
        finish(killReason ?? err);
      });

      child.on("close", (code) => {
        if (killReason !== null) {
          finish(killReason);
        } else if (code !== 0) {
          const line = lastStderrLine(stderr);
          finish(new Error(line || `Engine exited with code ${code ?? "unknown"}`));
        } else {
          finish(null);
        }
      });
    });

    const outText = await readFile(outPath, "utf8");
    return parsePlacements(outText, sizeBack, pieceBack);
  } finally {
    // Wait until after the child closes before removing temp files on Windows.
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
};
