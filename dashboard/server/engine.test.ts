import { existsSync, readFileSync } from "node:fs";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { Order } from "../src/lib/order.ts";
import { runEngine } from "./engine.ts";

const tempDirs: string[] = [];
const originalEngine = process.env.HPFN_ENGINE;

afterEach(async () => {
  if (originalEngine === undefined) delete process.env.HPFN_ENGINE;
  else process.env.HPFN_ENGINE = originalEngine;
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) await rm(dir, { recursive: true, force: true });
  }
});

async function makeFakeEngineScript(code: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), "hpfn-engine-test-"));
  tempDirs.push(dir);
  const scriptPath = path.join(dir, "fake-engine.mjs");
  await writeFile(scriptPath, code, "utf8");
  return scriptPath;
}

const sampleOrder: Order = {
  W: 100,
  order: { 'XL;rm -rf /': 2, 'M "quoted"': 1, 'S_unused': 1 },
  pieces: [
    {
      id: 'body $(whoami)',
      size: 'XL;rm -rf /',
      quantity: 1,
      vertices: [
        [0, 0],
        [10, 0],
        [10, 20],
        [0, 20],
      ],
      angles: [0],
    },
    {
      id: 'sleeve/../../evil',
      size: 'M "quoted"',
      quantity: 2,
      vertices: [
        [0, 0],
        [12, 0],
        [12, 15],
        [0, 15],
      ],
    },
    {
      id: "ignored-piece",
      size: "S_unused",
      quantity: 1,
      vertices: [
        [0, 0],
        [5, 0],
        [5, 5],
        [0, 5],
      ],
    },
  ],
};

describe("runEngine", () => {
  it("renames sizes and piece ids, filters ratio sizes, and maps output back", async () => {
    const captureDir = await mkdtemp(path.join(tmpdir(), "hpfn-capture-"));
    tempDirs.push(captureDir);
    const captureFile = path.join(captureDir, "captured.json");

    const scriptPath = await makeFakeEngineScript(`
      import { readFileSync, writeFileSync } from "node:fs";
      const args = process.argv.slice(2);
      const inPath = args[1];
      const outPath = args[args.indexOf("-o") + 1];
      const input = JSON.parse(readFileSync(inPath, "utf8"));
      writeFileSync(${JSON.stringify(captureFile)}, JSON.stringify({ args, input, outPath }));
      const placements = [];
      let setId = 0;
      let x = 0;
      for (const [size, count] of Object.entries(input.order)) {
        for (let c = 0; c < count; c++) {
          for (const piece of input.pieces) {
            if (piece.size !== size) continue;
            for (let q = 0; q < piece.quantity; q++) {
              placements.push({
                marker_id: 0,
                set_id: setId,
                size,
                piece_id: piece.id,
                vertices: piece.vertices.map(([vx, vy]) => [vx + x, vy]),
              });
              x += 20;
            }
          }
          setId++;
        }
      }
      writeFileSync(outPath, JSON.stringify({ placements }));
    `);

    process.env.HPFN_ENGINE = scriptPath;
    const ac = new AbortController();
    const placements = await runEngine(
      {
        data: sampleOrder,
        ratio: { 'XL;rm -rf /': 2, 'M "quoted"': 1 },
        direction: "free",
        seconds: 5,
        seed: 7,
        threads: 4,
      },
      ac.signal,
    );

    const captured = JSON.parse(readFileSync(captureFile, "utf8")) as {
      args: string[];
      input: {
        W: number;
        order: Record<string, number>;
        pieces: Array<{
          id: string;
          size: string;
          quantity: number;
          angles?: number[];
        }>;
      };
      outPath: string;
    };

    const joinedArgs = captured.args.join(" ");
    expect(joinedArgs).not.toContain("XL");
    expect(joinedArgs).not.toContain("quoted");
    expect(joinedArgs).not.toContain("whoami");
    expect(joinedArgs).not.toContain("evil");
    expect(captured.args[0]).toBe("marker");
    expect(captured.args).toContain("--sets");
    expect(captured.args[captured.args.indexOf("--sets") + 1]).toBe("s0=2,s1=1");
    expect(captured.args[captured.args.indexOf("--direction") + 1]).toBe("free");
    expect(captured.args[captured.args.indexOf("--secs") + 1]).toBe("5");
    expect(captured.args[captured.args.indexOf("--threads") + 1]).toBe("4");
    expect(captured.args[captured.args.indexOf("--seed") + 1]).toBe("7");

    expect(captured.input.W).toBe(100);
    expect(captured.input.order).toEqual({ s0: 2, s1: 1 });
    expect(captured.input.pieces).toHaveLength(2);
    expect(captured.input.pieces[0].id).toBe("p0");
    expect(captured.input.pieces[0].size).toBe("s0");
    expect(captured.input.pieces[0].angles).toEqual([0]);
    expect(captured.input.pieces[1].id).toBe("p1");
    expect(captured.input.pieces[1].size).toBe("s1");
    expect("angles" in captured.input.pieces[1]).toBe(false);

    // Temp folder must be cleaned up.
    expect(existsSync(path.dirname(captured.outPath))).toBe(false);

    expect(placements).toHaveLength(4);
    expect(placements.filter((p) => p.size === 'XL;rm -rf /')).toHaveLength(2);
    expect(placements.every((p) => p.piece_id !== "p0" && p.piece_id !== "p1")).toBe(
      true,
    );
    expect(
      placements
        .filter((p) => p.size === 'M "quoted"')
        .every((p) => p.piece_id === "sleeve/../../evil"),
    ).toBe(true);
    expect(
      placements
        .filter((p) => p.size === 'XL;rm -rf /')
        .every((p) => p.piece_id === "body $(whoami)"),
    ).toBe(true);
  });

  it("rejects with the last stderr line on non-zero exit", async () => {
    const scriptPath = await makeFakeEngineScript(`
      process.stderr.write("first line\\nsecond fatal line\\n\\n");
      process.exit(2);
    `);
    process.env.HPFN_ENGINE = scriptPath;
    await expect(
      runEngine(
        {
          data: sampleOrder,
          ratio: { 'XL;rm -rf /': 1 },
          direction: "all",
          seconds: 2,
          seed: 1,
          threads: 1,
        },
        new AbortController().signal,
      ),
    ).rejects.toThrow("second fatal line");
  });

  it("kills the process and rejects when aborted", async () => {
    const scriptPath = await makeFakeEngineScript(`
      setTimeout(() => {}, 30000);
    `);
    process.env.HPFN_ENGINE = scriptPath;
    const ac = new AbortController();
    const promise = runEngine(
      {
        data: sampleOrder,
        ratio: { 'XL;rm -rf /': 1 },
        direction: "all",
        seconds: 10,
        seed: 1,
        threads: 1,
      },
      ac.signal,
    );
    setTimeout(() => ac.abort(), 100);
    await expect(promise).rejects.toThrow(/aborted/i);
  });
});
