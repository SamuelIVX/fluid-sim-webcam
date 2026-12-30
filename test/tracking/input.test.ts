// Replay detector frames, including loss and reordering, without a camera.
import { expect, test } from "vitest";
import { OneEuroPoint2D } from "../../src/common/oneEuro";
import { InputPipeline } from "../../src/tracking/InputPipeline";
import type { HandFrame } from "../../src/tracking/types";

function frame(timestampMs: number, x = 0.25, ids = [1]): HandFrame {
  return {
    timestampMs,
    stalled: false,
    mirrored: true,
    hands: ids.map((id) => ({
      id,
      landmarks: Array.from({ length: 21 }, (_, i) => ({
        x: id === 1 ? x : 0.9,
        y: i === 8 ? x : 0.5,
        z: -i,
      })),
    })),
  };
}
const zero = { x: 0, y: 0 };
const inactive = {
  active: false,
  strokeStart: false,
  gridPos: zero,
  gridVel: zero,
};
test("poseAndSpeed filters before mapping and measures elapsed seconds", () => {
  const pipeline = new InputPipeline(128, 5000, "camera", 8, 100);
  const initial = frame(100);
  expect(pipeline.ingest(frame(99))).toBeUndefined();
  const start = pipeline.ingest(initial);
  expect(start).toMatchObject({
    active: true,
    tSec: 0,
    strokeStart: true,
    gridPos: { x: 96, y: 96 },
    gridVel: zero,
  });
  expect(start?.landmarks).toHaveLength(21);
  const filter = new OneEuroPoint2D();
  filter.update({ x: 0.25, y: 0.25 }, 0);
  const result = filter.update({ x: 0.75, y: 0.75 }, 0.1);
  const x = (1 - result.x) * 128;
  const next = pipeline.ingest(frame(200, 0.75));
  expect(next).toMatchObject({
    active: true,
    tSec: 0.1,
    strokeStart: false,
    gridPos: { x, y: x },
    gridVel: { x: (x - 96) / 0.1, y: (x - 96) / 0.1 },
  });
  expect(next?.landmarks).toEqual(
    Array.from({ length: 21 }, (_, i) => ({ x, y: i === 8 ? x : 64, z: -i })),
  );
  expect(initial).toEqual(frame(100));
  const palm = new InputPipeline(64, 10, "camera", 0);
  expect(palm.ingest({ ...frame(0), mirrored: false })?.gridPos).toEqual({
    x: 16,
    y: 32,
  });
  expect(
    new InputPipeline(64, 10, "camera", 20).ingest(frame(0))?.gridPos.y,
  ).toBe(32);
});
test("trackIdentity follows the selected hand and rejects obsolete frames", () => {
  const pipeline = new InputPipeline(128, 10, "camera");
  pipeline.ingest(frame(0, 0.25, [1, 2]));
  for (const time of [0, -1, NaN, Infinity])
    expect(pipeline.ingest(frame(time, 0.9, []))).toBeUndefined();
  expect(pipeline.ingest(frame(50, 0.25, [2, 1]))).toMatchObject({
    strokeStart: false,
    gridVel: zero,
    gridPos: { x: 96, y: 96 },
  });
  const v = pipeline.ingest(frame(100, 0.8))?.gridVel;
  expect(v?.x).toBeCloseTo(-Math.SQRT1_2 * 10);
  expect(v?.y).toBeCloseTo(-Math.SQRT1_2 * 10);
  expect(pipeline.ingest(frame(150, 0.25, [2]))).toEqual({
    ...inactive,
    tSec: 0.15,
  });
  expect(pipeline.ingest(frame(200, 0.25, [2]))).toMatchObject({
    strokeStart: true,
    gridVel: zero,
    gridPos: { x: (1 - 0.9) * 128, y: 96 },
  });
});
test("resetTracking clears all filters and stale input on loss or suspension", () => {
  for (const loss of [
    frame(300, 0.2, []),
    { ...frame(300), hands: [{ id: 1, landmarks: new Array(21) }] },
    { ...frame(300), stalled: true },
    {
      ...frame(300),
      hands: [{ id: 1, landmarks: Array(20).fill({ x: 0, y: 0, z: 0 }) }],
    },
  ]) {
    const pipeline = new InputPipeline(128, 20, "camera");
    pipeline.ingest(frame(0));
    pipeline.ingest(frame(50, 0.7));
    expect(pipeline.ingest(loss)).toEqual({ ...inactive, tSec: 0.3 });
    expect(pipeline.ingest(frame(301, 0.5))).toMatchObject({
      gridPos: { x: 64, y: 64 },
      strokeStart: true,
      gridVel: zero,
    });
    expect(pipeline.reset(500)).toEqual({ ...inactive, tSec: 0.5 });
    expect(pipeline.reset(400).tSec).toBe(0.5);
    expect(pipeline.ingest(frame(499))).toBeUndefined();
    expect(pipeline.ingest(frame(501))).toMatchObject({
      strokeStart: true,
      gridVel: zero,
    });
  }
});
test("invalid settings cannot create motion", () => {
  for (const n of [0, 1.5])
    expect(() => new InputPipeline(n, 1)).toThrow("Invalid motion settings");
  for (const v of [0, Infinity])
    expect(() => new InputPipeline(128, v)).toThrow();
  for (const point of [-1, 0.5, 21])
    expect(() => new InputPipeline(128, 1, "camera", point)).toThrow();
  expect(() => new InputPipeline(1, 1, "camera", 0, NaN)).toThrow();
  expect(() => new InputPipeline(1, 1).reset(NaN)).toThrow(
    "Invalid reset time",
  );
});
