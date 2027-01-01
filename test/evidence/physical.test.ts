// Synthetic annotations test reporting boundaries only.
import { spawnSync } from "node:child_process";
import { expect, test } from "vitest";

function report(
  trials: (number | null)[],
  input = "hand",
  fps = 120,
  source = "external-video",
) {
  const result = spawnSync(
    process.execPath,
    ["scripts/physical-response.mjs"],
    {
      encoding: "utf8",
      input: JSON.stringify({
        input,
        fps,
        source,
        trials: trials.map((end) => [10, end]),
      }),
    },
  );
  if (result.status !== 0) throw new Error(result.stderr);
  return JSON.parse(result.stdout);
}
test("physicalResponse uses nearest ranks, strict latency and explicit misses", () => {
  const trials = Array.from({ length: 20 }, (_, i) => i + 10);
  expect(report(trials)).toMatchObject({
    handPass: true,
    medianMs: 75,
    p95Ms: 150,
    successes: 20,
  });
  expect(report(Array(20).fill(22))).toMatchObject({
    medianMs: 100,
    handPass: false,
  });
  expect(report([null, ...trials.slice(1)])).toMatchObject({
    misses: [1],
    successes: 19,
    handPass: false,
  });
  expect(report(Array(20).fill(null))).toMatchObject({
    handPass: false,
    successes: 0,
    medianMs: null,
    p95Ms: null,
    maxMs: null,
  });
  expect(report(trials, "mouse").handPass).toBeNull();
  expect(() => report(trials.slice(1))).toThrow("20 external video trials");
  expect(() => report(trials, "hand", 119)).toThrow("120 fps");
  expect(() => report(trials, "hand", 120, "software")).toThrow(
    "external video",
  );
  expect(() => report([9, ...trials.slice(1)])).toThrow("trial 1");
});
