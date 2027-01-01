// Recalculate published rows from retained samples. Never time the CI machine.
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { identified, stats, verifyClip } from "../../src/evidence/perfHarness";

const dir = "docs/evidence/hardware";
const digest = (name: string) =>
  createHash("sha256")
    .update(readFileSync(`${dir}/${name}`))
    .digest("hex");
function rows(file: string) {
  const text = readFileSync(`${dir}/${file}.jsonl`, "utf8");
  expect(text).not.toMatch(/\/Users\/|\/private\/|landmarks|deviceId|groupId/);
  return text
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
}
function times(values: number[], length = 300) {
  expect(values).toHaveLength(length);
  const summary = stats(values.map((v) => v / 1000));
  if (!summary) throw new Error("Invalid samples");
  return [summary.median, summary.p95, summary.p99]
    .map((x) => x.toFixed(1))
    .join(" / ");
}
test("evidenceRecalculation reproduces completed frames and recovery", async () => {
  const [host, ...groups] = rows("frames");
  expect(host.machine.revision).toMatch(/^[a-f0-9]{40}$/);
  expect(host.machine.gpu).not.toMatch(/masked|software|swiftshader|llvmpipe/i);
  expect(host.swarm.count).toBe(1000000);
  const lines = [
    "# M4 samples",
    "",
    "Median / P95 / P99 in milliseconds, nearest rank. Each cell covers 300 completed frames. [Protocol and decisions](README.md).",
    "",
    `Fluid 512² with display **${times(host.fluid.samplesUs)}**. Physarum, one million agents **${times(host.swarm.samplesUs)}**.`,
    "",
    "| Gray–Scott | Run | Full | Flag read wait within full | Inspect only | Bare |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  expect(groups).toHaveLength(12);
  for (const [index, group] of groups.entries()) {
    const n = index < 6 ? 256 : 512,
      active = index % 6 >= 3,
      pair = index % 3;
    expect(group.presented).toEqual([0, 1, 2]);
    expect(group.failure).toMatch(/at tick 3$/);
    const order = ["full", "inspect", "bare"];
    if (pair === 1) order.reverse();
    expect(group.runs).toHaveLength(3);
    for (const [i, sample] of group.runs.entries())
      expect(sample).toMatchObject({ n, active, pair, variant: order[i] });
    const [full, inspect, bare] =
      pair === 1 ? [...group.runs].reverse() : group.runs;
    lines.push(
      `| ${n}² ${active ? "active" : "idle"} | ${pair + 1} | ${times(full.samplesUs)} | ${times(full.waitUs)} | ${times(inspect.samplesUs)} | ${times(bare.samplesUs)} |`,
    );
  }
  lines.push(
    "",
    "## Generated video",
    "",
    "| Scenario | Active ms | Results | Losses | Timeouts | Timeouts/min | Stale |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  expect(host.recoveryRevision).toMatch(/^[a-f0-9]{40}$/);
  expect(host.recovery.map((r: { scenario: string }) => r.scenario)).toEqual([
    "normal",
    "capture-gap",
    "constrained",
    "blocked",
    "manual-retry",
  ]);
  for (const r of host.recovery) {
    expect(r).toMatchObject({ released: true, terminated: 1, stale: 0 });
    if (r.scenario !== "blocked") expect(r.results).toBeGreaterThan(0);
    if (r.scenario === "capture-gap") {
      expect(r.losses.length).toBeGreaterThan(0);
      expect(r.results).toBeGreaterThan(r.beforeResume);
    }
    expect(r.errors).toEqual(
      r.scenario === "blocked" ? ["Hand tracking timed out."] : [],
    );
    lines.push(
      `| ${r.scenario} | ${r.elapsedMs} | ${r.results} | ${r.losses.length} | ${r.errors.length} | ${((60000 * r.errors.length) / r.elapsedMs).toFixed(2)} | ${r.stale} |`,
    );
  }
  const [meta, ...tracking] = rows("tracking");
  expect(meta.machine).toEqual(host.machine);
  expect(
    identified(
      meta.machine,
      meta.source,
      "4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f",
    ),
  ).toBe(true);
  expect(tracking.map((r) => r.mode)).toEqual(["off", "worker", "main"]);
  lines.push(
    "",
    "## Fixed two-hand image",
    "",
    "Software timings in ms, median / P95 / P99.",
    "",
    "| Path | Frame interval | Inference | Capture to result | Capture to submission | Two hands / results | Dropped ticks |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  for (const r of tracking) {
    const delays = ["inferenceMs", "resultMs", "submitMs"].map((key) =>
      r.mode === "off" ? "—" : times(r[key].samplesUs, r[key].samples),
    );
    lines.push(
      `| ${r.mode} | ${times(r.intervalMs.samplesUs)} | ${delays.join(" | ")} | ${r.two} / ${r.count} | ${r.dropped} |`,
    );
  }
  lines.push(
    "",
    "## VP9 trials in execution order",
    "",
    "| Pair | Path | Render ms | Peak MiB | File bytes | Frames | Seconds |",
    "| --- | --- | --- | --- | --- | --- | --- |",
  );
  const exports = rows("vp9");
  expect(exports).toHaveLength(9);
  for (const [i, r] of exports.entries()) {
    const order = ["baseline", "quality", "batch"];
    if (r.pair === 2) order.reverse();
    expect(r).toMatchObject({
      pair: Math.floor(i / 3) + 1,
      variant: order[i % 3],
      frameLimit: r.variant === "batch" ? 3 : 1,
      size: 2048,
      released: true,
      sheetSha256: digest("comparison.png"),
    });
    expect(identified(r.machine, r.source, digest("../motion.json"))).toBe(
      true,
    );
    expect(r.machine).toEqual({
      ...host.machine,
      revision: exports[0].machine.revision,
    });
    verifyClip(768, r.size, 180, r.frames, r.duration);
    expect(r.cancellations).toMatchObject([
      { cancel: "encode", released: true },
      { cancel: "write", released: true },
    ]);
    expect(r.errors).toEqual(exports[0].errors);
    lines.push(
      `| ${r.pair} | ${r.variant} | ${r.renderMs.toFixed(1)} | ${(r.peakKiB / 1024).toFixed(1)} | ${r.bytes} | ${r.frames.length} | ${r.duration.toFixed(3)} |`,
    );
  }
  lines.push(
    "",
    "Mean absolute error in 8-bit channel values, common to all nine runs.",
    "",
    "| Tick | Red | Green | Blue |",
    "| --- | --- | --- | --- |",
  );
  expect(exports[0].errors).toMatchObject([
    { tick: 39 },
    { tick: 99 },
    { tick: 159 },
  ]);
  for (const { tick, mae } of exports[0].errors)
    lines.push(
      `| ${tick} | ${mae.map((x: number) => x.toFixed(3)).join(" | ")} |`,
    );
  await expect(`${lines.join("\n")}\n`).toMatchFileSnapshot(
    "../../docs/evidence/hardware/results.md",
  );
});
