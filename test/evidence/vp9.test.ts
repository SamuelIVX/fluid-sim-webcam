// Recompute Spec 17 release criteria from archived runs without timing CI.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { identified, verifyClip } from "../../src/evidence/perfHarness";

const digest = (path: string) =>
  createHash("sha256")
    .update(readFileSync(`docs/evidence/${path}`))
    .digest("hex");

test("decodedProductionPairs satisfy the timing, memory and quality gates", () => {
  const rows = readFileSync("docs/evidence/vp9/runs.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  expect(rows).toHaveLength(6);
  const sheet = digest("hardware/comparison.png");
  const motion = digest("motion.json");
  const baseline: number[] = [];
  const gains: number[] = [];
  const reductions: number[] = [];
  for (let i = 0; i < 6; i += 2) {
    const [a, b] = i === 2 ? [rows[i + 1], rows[i]] : [rows[i], rows[i + 1]];
    expect(a.variant).toBe("baseline");
    expect(b.variant).toBe("batch");
    for (const r of [a, b]) {
      expect(r.machine).toEqual(rows[0].machine);
      expect(identified(r.machine, r.source, motion)).toBe(true);
      expect(r).toMatchObject({
        pair: i / 2 + 1,
        frameLimit: r === a ? 1 : 3,
        size: 2048,
        bytes: 3325289,
        released: true,
        sheetSha256: sheet,
        cancellations: [
          { cancel: "encode", released: true },
          { cancel: "write", released: true },
        ],
      });
      verifyClip(768, r.size, 180, r.frames, r.duration);
      expect(r.peakKiB).toBeGreaterThan(0);
      expect(r.renderMs).toBeGreaterThan(0);
      expect(r.errors).toEqual(rows[0].errors);
      expect(r.errors.map((e: { tick: number }) => e.tick)).toEqual([
        39, 99, 159,
      ]);
    }
    expect(b.peakKiB - a.peakKiB).toBeLessThanOrEqual(32 * 1024);
    baseline.push(a.renderMs);
    gains.push(a.renderMs - b.renderMs);
    reductions.push(100 * (1 - b.renderMs / a.renderMs));
  }
  expect(Math.min(...gains)).toBeGreaterThan(
    Math.max(...baseline) - Math.min(...baseline),
  );
  expect(reductions.sort((a, b) => a - b)[1]).toBeGreaterThanOrEqual(20);
});
