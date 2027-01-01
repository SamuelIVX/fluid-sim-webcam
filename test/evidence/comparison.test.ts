// Fixed observations exercise the offline comparison contract without hardware.
import { expect, test } from "vitest";
import {
  compareEvidence,
  scalar,
  series,
  validate,
} from "../../scripts/comparison";

function run(pair: number, candidate = false, median = 100, p95 = 200) {
  return {
    version: 1,
    protocol: "profile-1",
    machine: {
      revision: (candidate ? "b" : "a").repeat(40),
      cpu: "M4",
      gpu: "Metal",
      driver: "1",
      memory: "16 GiB",
      os: "macOS",
      browser: "Chrome 159",
    },
    pair,
    order: 1 + Number(candidate === (pair % 2 === 1)),
    correct: true,
    resources: { textures: { created: 2, released: 2 } },
    observations: [
      {
        id: "fluid",
        mode: "fluid",
        precision: "R32F",
        backend: "WebGL2",
        canvas: [128, 128],
        grid: 128,
        tracking: "off",
        fixture: { seed: 17 },
        settings: { sweeps: Number(30) },
        memoryMethod: "none",
        warmup: 60,
        metrics: {
          frame: series([...Array(90).fill(median), ...Array(10).fill(p95)]),
          size: scalar(0, "bytes"),
        },
      },
    ] as const,
  };
}
const base = () => [1, 2, 3].map((i) => run(i));
const after = (m = 100, t = 200) => [3, 1, 2].map((i) => run(i, true, m, t));
test("recalculateRuns validates counts, samples, releases and identities", () => {
  const r = run(1);
  expect(validate([r])).toHaveLength(1);
  for (const x of [NaN, Infinity, -1, 1.2, 50]) {
    const copy = structuredClone(r);
    copy.observations[0].metrics.frame.samples[0] = x;
    expect(() => validate([copy])).toThrow(/samples|digest/);
  }
  r.observations[0].metrics.frame.count++;
  expect(() => validate([r])).toThrow(/count/);
  expect(() => validate([run(1), run(1)])).toThrow(/duplicate/i);
  expect(() => validate([{ ...run(1), correct: false }])).toThrow(/correct/);
  expect(() =>
    validate([
      { ...run(1), resources: { frames: { created: 1, released: 0 } } },
    ]),
  ).toThrow(/frames/);
});
test("pairedThresholds uses strict independent thresholds and descriptive P99", () => {
  const compare = (m: number, t: number) =>
    compareEvidence(base(), after(m, t));
  expect(compare(110, 230).status).toBe("no-regression");
  expect(compare(111, 231)).toMatchObject({
    status: "regression",
    pairCount: 3,
  });
  const report = compare(111, 230);
  expect(report.metrics["fluid/frame/median"]).toMatchObject({
    status: "regression",
    pairs: [1, 2, 3].map((pair) => ({
      pair,
      baseline: 100,
      candidate: 111,
      delta: 11,
      percent: 11,
    })),
  });
  expect(report.metrics["fluid/frame/p95"]?.status).toBe("no-regression");
  expect(report.metrics["fluid/frame/p99"]?.status).toBe("descriptive");
  expect(report.metrics["fluid/size/value"]?.status).toBe("inconclusive");
  expect(compare(100, 231).metrics["fluid/frame/p95"]?.status).toBe(
    "regression",
  );
});
test("missing, noisy, zero and conflicting pairs cannot establish a regression", () => {
  const status = (a: unknown, b: unknown) =>
    compareEvidence(a, b).metrics["fluid/frame/median"]?.status;
  expect(status(base(), after(150).slice(1))).toBe("inconclusive");
  expect(status(base().slice(1), after(150).slice(0, 2))).toBe("inconclusive");
  const b = after(150);
  b[0] = run(3, true, 90);
  expect(status(base(), b)).toBe("inconclusive");
  const a = base();
  a[0] = run(1, false, 140);
  expect(status(a, after(160))).toBe("inconclusive");
  a[0] = run(1, false, 0);
  expect(status(a, after(160))).toBe("inconclusive");
});
test("rejectMixedHosts suppresses percentages and lists all incompatible fields", () => {
  const b = after();
  for (const r of b) {
    r.machine.gpu = "SwiftShader";
    r.machine.driver = "other";
    r.protocol = "next";
    Object.assign(r.observations[0].settings, { sweeps: 40 });
  }
  const result = compareEvidence(base(), b);
  expect(result.status).toBe("incompatible");
  for (const key of ["gpu", "driver", "protocol", "sweeps"])
    expect(result.reasons.join()).toContain(key);
  expect(JSON.stringify(result)).not.toContain("percent");
});
