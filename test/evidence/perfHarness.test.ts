// Reject invalid or unidentifiable runs before calculating a speedup.
import { expect, test, vi } from "vitest";
import { benchmarkInput, inputSource } from "../../src/evidence/benchmarkInput";
import {
  compare,
  csv,
  identified,
  measure,
  runPerfSweep,
  stats,
  table,
  verifyClip,
} from "../../src/evidence/perfHarness";

const machine = {
  revision: "abc123",
  cpu: "M4",
  gpu: "ANGLE, Metal",
  memory: "16 GiB",
  driver: "26C91",
  browser: "Chrome 159",
  os: "macOS",
};
const sample = (value: number) => ({
  times: Array(300).fill(value),
  precision: "F32",
});
test("timingBreakdown waits for completed work and never resets after warmup", async () => {
  let clock = 0;
  const dispose = vi.fn();
  const result = await measure(
    {
      precision: "F32",
      async step(e) {
        expect(e.tick).toBe(clock / 5);
        clock++;
        await Promise.resolve();
        clock += 4;
      },
      dispose,
    },
    benchmarkInput(64),
    () => clock,
  );
  expect(dispose).toHaveBeenCalledOnce();
  expect(clock).toBe(1800);
  expect(result).toEqual(sample(5));
  await expect(
    measure(
      {
        precision: "",
        step() {
          throw new Error("sync failed");
        },
        dispose,
      },
      benchmarkInput(64),
    ),
  ).rejects.toThrow("sync failed");
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(stats(Array.from({ length: 300 }, (_, i) => 300 - i))).toEqual({
    median: 150,
    p95: 285,
    p99: 297,
    fps: 1000 / 150,
  });
});
test("benchmarkRows, speedupRatio and belowFloor preserve every grid and CSV identity", async () => {
  const rows = await runPerfSweep(machine, () => ({
    precision: "F32",
    step() {},
    dispose() {},
  }));
  expect(rows.map((r) => r.n)).toEqual([64, 128, 256, 512, 1024]);
  const extra = await runPerfSweep(
    machine,
    () => ({ precision: "F32", step() {}, dispose() {} }),
    "circle",
  );
  expect(extra.map((r) => r.n)).toEqual([128]);
  expect(extra[0]?.source).toEqual({ ...inputSource, kind: "circle" });
  for (const row of rows) {
    row.cpu = sample(row.n === 1024 ? 1100 : 20);
    row.gpu = sample(5);
    row.summary = compare(row.cpu, row.gpu, true);
  }
  const values = table(rows);
  expect(values[0]).toEqual([64, 20, 50, 5, 200, 4, "measured"]);
  expect(values[4]).toEqual([1024, "n/a", "n/a", 5, 200, "n/a", "below 1 fps"]);
  expect(compare(sample(1000), sample(5), true).speedup).toBe(200);
  const lines = csv(rows, machine).trim().split("\n");
  expect(lines).toHaveLength(6);
  expect(lines[0]).toBe(
    '"grid","cpu_ms","cpu_fps","gpu_ms","gpu_fps","speedup","status","source","version","seed","cpu_samples","gpu_samples","cpu_precision","gpu_precision","revision","cpu","gpu","memory","os","driver","browser"',
  );
  expect(lines[1]).toBe(
    '64,20,50,5,200,4,"measured","seeded-impulse-stream",1,17,300,300,"F32","F32","abc123","M4","ANGLE, Metal","16 GiB","macOS","26C91","Chrome 159"',
  );
  expect(lines[5]).toContain('1024,"n/a","n/a",5,200,"n/a","below 1 fps"');
});
test("invalidMeasurement excludes zero, missing samples, unknown precision and unidentified hardware", () => {
  for (const times of [[], [0], [-1], [NaN], [Infinity], [1, 0]])
    expect(stats(times)).toBeNull();
  const valid = sample(20);
  for (const invalid of [
    sample(0),
    { ...valid, precision: "" },
    { ...valid, times: [1] },
  ]) {
    for (const [cpu, gpu] of [
      [invalid, valid],
      [valid, invalid],
    ] as const) {
      expect(compare(cpu, gpu, true)).toMatchObject({
        status: "incomplete",
        speedup: null,
      });
    }
  }
  expect(compare(valid, valid, false).speedup).toBeNull();
  expect(
    table([
      {
        n: 64,
        source: inputSource,
        cpu: valid,
        gpu: valid,
        summary: compare(sample(0), sample(0), true),
      },
    ]),
  ).toEqual([[64, "n/a", "n/a", "n/a", "n/a", "n/a", "incomplete"]]);
});
test("unidentifiedRun requires device details, seed or verified fixed digest", () => {
  expect(identified(machine, inputSource)).toBe(true);
  for (const key of Object.keys(machine))
    expect(identified({ ...machine, [key]: " " }, inputSource)).toBe(false);
  for (const gpu of [
    "masked",
    "Unknown",
    "SwiftShader",
    "llvmpipe",
    "ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11)",
    "Microsoft WARP",
    "unavailable",
    "WebGL Renderer",
  ])
    expect(identified({ ...machine, gpu }, inputSource)).toBe(false);
  for (const edit of [
    { version: 0 },
    { version: 1.5 },
    { kind: "" },
    { kind: "other" },
    { seed: undefined },
    { seed: 1.1 },
  ])
    expect(identified(machine, { ...inputSource, ...edit })).toBe(false);
  const fixed = {
    kind: "fixed",
    reference: "motion.json",
    version: 1,
    digest: "c".repeat(64),
  };
  expect(identified(machine, fixed, fixed.digest)).toBe(true);
  expect(identified({ ...machine, gpu: "masked" }, fixed, fixed.digest)).toBe(
    false,
  );
  expect(
    identified(machine, { ...fixed, reference: undefined }, fixed.digest),
  ).toBe(false);
  expect(identified(machine, fixed)).toBe(false);
  expect(identified(machine, fixed, "d".repeat(64))).toBe(false);
  for (const digest of [
    "",
    "abc",
    "g".repeat(64),
    `x${fixed.digest}`,
    `${fixed.digest}!`,
  ])
    expect(identified(machine, { ...fixed, digest }, digest)).toBe(false);
  expect(identified(machine, { ...fixed, digest: undefined })).toBe(false);
  expect(identified(machine, { ...fixed, reference: "  " }, fixed.digest)).toBe(
    false,
  );
});
test("offlineDemo and missingArtifact require every decoded frame and high resolution", () => {
  const frames = [0, 1 / 60, 2 / 60];
  verifyClip(768, 2048, 3, frames, 0.05);
  for (const args of [
    [768, 2048, 3, frames.slice(0, 2), 0.05],
    [768, 768, 3, frames, 0.05],
    [0, 2048, 3, frames, 0.05],
    [768, 2048, 0, [], 0],
    [768, 2048, 3, frames.slice(1), 0.05],
    [768, 2048, 3, [0.001, 1 / 60, 2 / 60], 0.05],
    [768, 2048, 3, frames, 0.06],
    [768, 2048, 3, frames, NaN],
  ] as const)
    expect(() =>
      verifyClip(args[0], args[1], args[2], [...args[3]], args[4]),
    ).toThrow("Incomplete");
});

test("invalid output rejects fast timings and still disposes the runner", async () => {
  const dispose = vi.fn();
  await expect(
    measure(
      {
        precision: "Float32",
        step() {},
        verify() {
          throw new Error("Nonfinite result");
        },
        dispose,
      },
      benchmarkInput(64),
    ),
  ).rejects.toThrow("Nonfinite result");
  expect(dispose).toHaveBeenCalledOnce();
});
