// Capacity and continuity failures must precede both the sink and simulation factory.
import { expect, test, vi } from "vitest";
import {
  type OfflineOpts,
  OfflineRenderer,
  plan,
  scaleControl,
  stamp,
} from "../../src/record/OfflineRenderer";
import type { MotionRecording } from "../../src/record/serialize";
import { clip, params, point } from "./fixture";

const live = { simN: 256, canvasW: 768, canvasH: 768 };
const opts: OfflineOpts = {
  output: "webm",
  gridScale: 4,
  canvasScale: 4,
  tickRate: 60,
};
const fixtures = () => {
  const dispose = vi.fn(),
    step = vi.fn();
  const create = vi.fn(() => ({ step, dispose }));
  const sink = {
    write: vi.fn(async (_tick: number, _time: number, _duration: number) => {}),
    finish: vi.fn(async () => {}),
    abort: vi.fn(async () => {}),
  };
  const open = vi.fn(async () => sink);
  const abort = new AbortController();
  const progress = vi.fn();
  const render = (r: MotionRecording, o = opts) =>
    new OfflineRenderer(4096, live).render(
      { create, supports: (mode) => mode === "fluid" || mode === "second" },
      r,
      o,
      open,
      abort.signal,
      progress,
    );
  return { render, create, dispose, step, open, sink, abort, progress };
};
test("scaleControls keeps z and time while scaling grid coordinates and velocity", () => {
  const p = {
    ...point,
    gridPos: { x: 128, y: 256 },
    gridVel: { x: -10, y: 3 },
    landmarks: [{ x: 8, y: 11, z: -3 }],
  };
  expect(scaleControl(p, 4)).toEqual({
    active: true,
    strokeStart: true,
    tSec: 0,
    gridPos: { x: 512, y: 1024 },
    gridVel: { x: -40, y: 12 },
    landmarks: [{ x: 32, y: 44, z: -3 }],
  });
  expect(scaleControl(point, 1)).not.toHaveProperty("landmarks");
  expect(plan(clip(120, 512), opts, 2048, live)).toEqual({
    grid: { simN: 2048, canvasW: 2048, canvasH: 2048 },
    bytes: 40 * 2048 ** 2 + 60 * 256 ** 2 + 16 * (2048 ** 2 + 768 ** 2),
  });
});
test("offlineQuality changes sweeps independently of timestamps and switches modes", async () => {
  const f = fixtures();
  const r = clip(120, 512);
  r.events.push(
    {
      kind: "mode",
      mode: "second",
      seed: 12,
      params,
      tSec: 0,
      sequence: 1,
      tick: 1,
    },
    {
      kind: "setting",
      key: "decay",
      value: 1,
      sequence: 2,
      tick: 1,
      tSec: 1 / 60,
    },
  );
  await f.render(r, { ...opts, jacobiIters: 60 });
  expect(f.create.mock.calls).toEqual([
    ["fluid", 17, { simN: 2048, canvasW: 2048, canvasH: 2048 }],
    ["second", 12, { simN: 2048, canvasW: 2048, canvasH: 2048 }],
  ]);
  expect(f.dispose).toHaveBeenCalledTimes(2);
  expect(f.step).toHaveBeenCalledTimes(120);
  expect(f.step).toHaveBeenNthCalledWith(
    1,
    [scaleControl({ ...point, gridPos: { x: 128, y: 256 } }, 4)],
    { ...params, iters: 60 },
    1 / 60,
  );
  expect(f.step).toHaveBeenNthCalledWith(
    2,
    [],
    {
      ...params,
      decay: 1,
      iters: 60,
    },
    1 / 60,
  );
  expect(f.progress).toHaveBeenLastCalledWith(120);
  expect(f.sink.write).toHaveBeenCalledTimes(120);
  expect(f.sink.write.mock.calls[0]).toEqual([0, 0, 16667]);
  expect(f.sink.write.mock.calls[1]).toEqual([1, 16667, 16666]);
  expect(f.sink.write.mock.calls[119]).toEqual([119, 1983333, 16667]);
  expect(stamp(120)).toBe(2000000);
  expect(f.sink.finish).toHaveBeenCalledOnce();
  expect(f.sink.abort).not.toHaveBeenCalled();
});
test("rejectQuality before allocation", async () => {
  const f = fixtures();
  for (const tickRate of [30, 60.1])
    await expect(f.render(clip(), { ...opts, tickRate })).rejects.toThrow(
      "tickRate",
    );
  for (const jacobiIters of [29, 30.1, 257])
    await expect(f.render(clip(), { ...opts, jacobiIters })).rejects.toThrow(
      /iters/i,
    );
  for (const gridScale of [0, -1, 0.11, NaN, Infinity, 33])
    await expect(f.render(clip(), { ...opts, gridScale })).rejects.toThrow(
      "simN",
    );
  expect(() => plan(clip(), opts, 255, live)).toThrow("simN");
  expect(() =>
    plan(clip(120, 512), opts, 4096, {
      simN: 3000,
      canvasW: 2048,
      canvasH: 2048,
    }),
  ).toThrow("512 MiB");
  await expect(f.render({ ...clip(), totalTicks: 0 })).rejects.toThrow(
    "totalTicks",
  );
  await expect(
    f.render({ ...clip(), tickRate: 30 } as unknown as MotionRecording),
  ).rejects.toThrow("tickRate");
  expect(f.open).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
});
test("preflight applies edits before controls, respecting stroke and mode breaks", async () => {
  const f = fixtures();
  const r = clip(2, 128);
  r.events = [
    point,
    {
      ...point,
      tick: 1,
      sequence: 1,
      strokeStart: false,
      gridPos: { x: 80.125, y: 32 },
    },
    {
      kind: "setting",
      tick: 1,
      sequence: 2,
      tSec: 0,
      key: "radiusFrac",
      value: 0.125 / 128,
    },
  ];
  await expect(f.render(r)).rejects.toThrow("events[1] exceeds 512 centers");
  expect(f.open).not.toHaveBeenCalled();
  expect(f.create).not.toHaveBeenCalled();
  r.events[1] = {
    ...point,
    tick: 1,
    sequence: 1,
    strokeStart: false,
    gridPos: { x: 80, y: 32 },
  };
  await f.render(r);
  r.events[1] = { ...point, tick: 1, sequence: 1, gridPos: { x: 81, y: 32 } };
  await f.render(r);
  r.events[1] = {
    ...point,
    tick: 1,
    sequence: 1,
    strokeStart: false,
    gridPos: { x: 81, y: 32 },
  };
  r.events.push({
    kind: "mode",
    mode: "second",
    seed: 1,
    params: { ...params, iters: 60 },
    tick: 1,
    sequence: 3,
    tSec: 0,
  });
  await f.render(r);
  await expect(f.render(r, { ...opts, jacobiIters: 30 })).rejects.toThrow(
    "events[3].iters",
  );
});
test("frameFallback reports both frame and byte caps", () => {
  const png = { ...opts, output: "png" as const };
  expect(() => plan(clip(121), png, 4096, live)).toThrow("120 frames");
  expect(() => plan(clip(120), png, 4096, live)).not.toThrow();
  expect(() => plan(clip(33, 512), png, 4096, live)).toThrow("32 frames");
  expect(() => plan(clip(32, 512), png, 4096, live)).not.toThrow();
});
test("abortExport never publishes partial output", async () => {
  const f = fixtures();
  f.sink.write.mockImplementationOnce(async () => f.abort.abort());
  await expect(f.render(clip())).rejects.toThrow();
  expect(f.sink.write).toHaveBeenCalledOnce();
  expect(f.sink.finish).not.toHaveBeenCalled();
  expect(f.sink.abort).toHaveBeenCalledOnce();
  expect(f.dispose).toHaveBeenCalledOnce();
  await expect(f.render(clip())).rejects.toThrow();
  expect(f.open).toHaveBeenCalledOnce();
  const last = fixtures();
  last.sink.write.mockImplementationOnce(async () => last.abort.abort());
  await expect(last.render(clip(1))).rejects.toThrow();
  expect(last.sink.finish).not.toHaveBeenCalled();
});
test.each(["write", "finish"] as const)(
  "abortExport releases the simulation when %s stalls",
  async (phase) => {
    const f = fixtures();
    f.sink[phase].mockImplementationOnce(async () => {
      queueMicrotask(() => f.abort.abort());
      await new Promise<void>(() => {});
    });
    await expect(f.render(clip())).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(f.sink.abort).toHaveBeenCalledOnce();
    expect(f.dispose).toHaveBeenCalledOnce();
    expect(f.sink.finish).toHaveBeenCalledTimes(phase === "finish" ? 1 : 0);
  },
  1000,
);
test("the simulation receives scaled position and velocity together", async () => {
  const f = fixtures();
  const r = clip(1, 256);
  r.events = [
    { ...point, gridPos: { x: 128, y: 128 }, gridVel: { x: 60, y: 0 } },
  ];
  await f.render(r, { ...opts, gridScale: 2 });
  expect(f.step).toHaveBeenCalledWith(
    [
      expect.objectContaining({
        gridPos: { x: 256, y: 256 },
        gridVel: { x: 120, y: 0 },
      }),
    ],
    params,
    1 / 60,
  );
});
test("canvas scaling corrects floating point noise without accepting fractional pixels", () => {
  const r = clip();
  r.liveCanvas = { w: 784, h: 392 };
  const scaled = { ...opts, canvasScale: 512 / 784 };
  expect(plan(r, scaled, 2048, live).grid).toEqual({
    simN: 256,
    canvasW: 512,
    canvasH: 256,
  });
  r.liveCanvas.h = 393;
  expect(() => plan(r, scaled, 2048, live)).toThrow("canvasH");
  expect(() =>
    plan(r, { ...scaled, canvasScale: 512.01 / 784 }, 2048, live),
  ).toThrow("canvasW");
});
test("a sink that opens after cancellation is released without starting a simulation", async () => {
  const f = fixtures();
  let release!: () => void;
  f.open.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        release = () => resolve(f.sink);
      }),
  );
  const result = f.render(clip());
  f.abort.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  release();
  await Promise.resolve();
  expect(f.sink.abort).toHaveBeenCalledOnce();
  expect(f.create).not.toHaveBeenCalled();
}, 1000);
test("a failed finish aborts output and frees the simulation", async () => {
  const f = fixtures();
  f.sink.finish.mockRejectedValueOnce(new Error("disk full"));
  await expect(f.render(clip())).rejects.toThrow("disk full");
  expect(f.sink.abort).toHaveBeenCalledOnce();
  expect(f.dispose).toHaveBeenCalledOnce();
});

test("recordedStep executes 180 fixed steps and ends at three seconds", async () => {
  const f = fixtures();
  const r = clip(180);
  await f.render(r);
  expect(f.step).toHaveBeenCalledTimes(180);
  for (const args of f.step.mock.calls) expect(args.at(2)).toBe(1 / r.tickRate);
  expect(f.sink.write).toHaveBeenLastCalledWith(179, 2983333, 16667);
});

test("reserve retained velocity and curl for a later edit on both grids at 512 MiB", () => {
  const r = clip(3, 512);
  r.schemaVersion = 6;
  r.events.push({
    kind: "setting",
    key: "vorticityStrength",
    value: 1,
    tick: 1,
    tSec: 0,
    sequence: 1,
  });
  const active = { simN: 2048, canvasW: 1024, canvasH: 1024 };
  const quality = { ...opts, canvasScale: 2 };
  expect(plan(r, quality, 2048, active).bytes).toBe(512 * 1024 * 1024);
  expect(() => plan(r, quality, 2048, { ...active, canvasW: 1025 })).toThrow(
    "512 MiB",
  );
});
test("scaledConfinementForce applies grid scale once after edits and re-entry", async () => {
  const r = clip(7, 128);
  r.params = { ...params, vorticityStrength: 1 };
  r.schemaVersion = 6;
  r.events.push(
    {
      kind: "setting",
      key: "vorticityStrength",
      value: 4,
      tick: 2,
      tSec: 0,
      sequence: 1,
    },
    {
      kind: "mode",
      mode: "second",
      seed: 1,
      params,
      tick: 4,
      tSec: 0,
      sequence: 2,
    },
    {
      kind: "mode",
      mode: "fluid",
      seed: 2,
      params: { ...params, vorticityStrength: 0.25 },
      tick: 5,
      tSec: 0,
      sequence: 3,
    },
    {
      kind: "setting",
      key: "vorticityStrength",
      value: 0,
      tick: 6,
      tSec: 0,
      sequence: 4,
    },
  );
  const original = JSON.stringify(r);
  for (const gridScale of [1, 2, 4])
    for (const canvasScale of [1, 3]) {
      const f = fixtures();
      await f.render(r, { ...opts, gridScale, canvasScale });
      expect(
        f.step.mock.calls.map((c) => Reflect.get(c[1], "vorticityStrength")),
      ).toEqual([
        gridScale,
        gridScale,
        4 * gridScale,
        4 * gridScale,
        undefined,
        0.25 * gridScale,
        0,
      ]);
      expect(JSON.stringify(r)).toBe(original);
    }
});
