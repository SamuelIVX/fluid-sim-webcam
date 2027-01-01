// Exercise the same rolling windows used by both live engines.
import { expect, it } from "vitest";
import { exportRate, Metrics } from "../../src/app/performance";

it("rollingCadence keeps the latest 300 intervals and aligned tick counts", () => {
  const m = new Metrics();
  let now = 0;
  m.frame(0, 0);
  for (let i = 1; i <= 301; i++) {
    now += i;
    m.frame(now, 2, i === 1 ? 99 : 1);
  }
  const s = m.summary();
  expect(s.frameIntervals).toBe(300);
  expect(s.intervalMs).toEqual({ median: 151, p95: 286, p99: 298 });
  expect(s.droppedTicks).toBe(300);
  expect(s.ticksPerSecond).toBeCloseTo(600000 / (now - 1));
  expect(s.fps).toBeCloseTo(300000 / (now - 1));
  expect(m.history()).toEqual(Array.from({ length: 300 }, (_, i) => i + 2));
  m.frame(now + 4, 1);
  expect(m.history()[0]).toBe(3);
});
it("discards missing or invalid clocks without reporting zero rates", () => {
  const m = new Metrics();
  for (const t of [50, 50, 20, NaN, Infinity]) m.frame(t, 1, 2);
  expect(m.summary()).toMatchObject({
    frameIntervals: 0,
    intervalMs: null,
    fps: null,
    ticksPerSecond: null,
    droppedTicks: null,
    inferenceMs: null,
    resultsPerSecond: null,
    captureToSubmissionMs: null,
  });
  m.frame(60, 0);
  expect(m.summary()).toMatchObject({
    fps: 100,
    ticksPerSecond: 0,
    droppedTicks: 0,
  });
});
it("workloadMetrics separates detector duration, result cadence and submission", () => {
  const m = new Metrics();
  m.result(0, 3);
  m.result(0, 0);
  m.result(50, 7);
  m.submit(90, 88);
  m.submit(91, 101);
  expect(m.summary()).toMatchObject({
    inferenceMs: 3,
    inferences: 2,
    resultsPerSecond: 20,
    captureToSubmissionMs: 10,
    submissions: 1,
  });
  m.stopTracking(102);
  m.submit(99, 108);
  m.result(105, 3, 101);
  expect(m.summary()).toMatchObject({
    inferenceMs: null,
    resultsPerSecond: null,
    captureToSubmissionMs: null,
  });
  expect(exportRate(4, 10, 2000)).toEqual({
    framesPerSecond: 2,
    remainingSeconds: 3,
  });
  expect(exportRate(10, 10, 2000)?.remainingSeconds).toBe(0);
  for (const t of [0, -1, Infinity, NaN])
    expect(exportRate(4, 10, t)).toBeNull();
  expect(exportRate(0, 10, 2000)).toBeNull();
});
