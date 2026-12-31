// Cross-check the published artifacts without timing the CI runner.
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { expect, test } from "vitest";
import {
  compare,
  csv,
  identified,
  stats,
  verifyClip,
} from "../../src/evidence/perfHarness";

const dir = "docs/evidence";
const read = (file: string) => readFileSync(resolve(dir, file));
test("evidenceLinks resolve and published measurements agree with the artifacts", () => {
  const report = read("README.md").toString();
  for (const [, path] of report.matchAll(/\]\(([^)#]+)/g)) {
    if (path) expect(statSync(resolve(dir, path)).size).toBeGreaterThan(0);
  }
  for (const file of [
    "art.json",
    "motion.json",
    "fields.png",
    "replay.webm",
    "sweep.json",
    "sweep.csv",
    "tracking.json",
  ])
    expect(report).toContain(`(./${file})`);
  const art = JSON.parse(read("art.json").toString());
  const motion = read("motion.json");
  expect(
    identified(
      art.machine,
      art.source,
      createHash("sha256").update(motion).digest("hex"),
    ),
  ).toBe(true);
  expect(art.fields.map((f: { tick: number }) => f.tick)).toEqual([
    130, 130, 130, 130,
  ]);
  expect(art.residuals).toHaveLength(2);
  for (const [i, limit] of [0.001, 0.01].entries()) {
    expect(art.residuals[i].after).toBeLessThan(art.residuals[i].before);
    expect(art.residuals[i].after).toBeLessThanOrEqual(limit);
  }
  verifyClip(
    art.live.canvasW,
    art.grid.canvasW,
    JSON.parse(motion.toString()).totalTicks,
    art.frames,
    art.duration,
  );
  const sweep = JSON.parse(read("sweep.json").toString());
  expect(sweep.rows).toHaveLength(5);
  const rows = [...sweep.rows, ...sweep.extra];
  for (const row of rows) {
    expect(row.summary.status).toBe("measured");
    expect(row.summary).toEqual(
      compare(row.cpu, row.gpu, identified(sweep.machine, row.source)),
    );
  }
  expect(sweep.displayStats).toEqual(stats(sweep.display.times));
  expect(report).toContain(`**${triplet(sweep.displayStats, 2)} ms**`);
  expect(csv(rows, sweep.machine)).toEqual(read("sweep.csv").toString());
  for (const {
    n,
    summary: { cpu, gpu, speedup },
  } of sweep.rows)
    expect(report).toContain(
      `| ${n}² | ${cpu.median.toFixed(1)} | ${cpu.fps.toFixed(2)} | ${gpu.median.toFixed(1)} | ${gpu.fps.toFixed(2)} | ${speedup.toFixed(2)}× |`,
    );
});

function triplet(
  values: { median: number; p95: number; p99: number },
  digits = 1,
) {
  return [values.median, values.p95, values.p99]
    .map((value) => value.toFixed(digits))
    .join(" / ");
}

test("tracking tables match the recorded cadence and delays for every path", () => {
  const report = read("README.md").toString();
  const { runs } = JSON.parse(read("tracking.json").toString());
  expect(runs).toHaveLength(3);
  for (const [mode, label] of Object.entries({
    off: "Off",
    worker: "Worker",
    main: "Main thread",
  })) {
    const run = runs.find((row: { mode: string }) => row.mode === mode);
    expect(report).toContain(
      `| ${label} | ${triplet(run.intervalMs)} | ${run.renderHz.toFixed(2)} | ${run.tickHz.toFixed(2)} | ${run.dropped} |`,
    );
    if (mode !== "off")
      expect(report).toContain(
        `| ${label} | ${triplet(run.inferenceMs)} | ${triplet(run.resultMs)} | ${triplet(run.submitMs)} |`,
      );
  }
});
