// Drive the app with browser timestamps and inspect the exact solver submissions.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../src/app/FluidApp";
import { Metrics } from "../../src/app/performance";
import { brush } from "../../src/app/SplatController";
import { parity } from "../../src/common/params";
import type { HandFrame } from "../../src/tracking/types";
import { fluidHost } from "../sim/fluidHost";

function setup() {
  const solver = { step: vi.fn(), render: vi.fn() };
  const hooks = {
    accepted: vi.fn(),
    discontinuity: vi.fn(),
    rejected: vi.fn(),
  };
  const app = new FluidApp(fluidHost(solver, 128), hooks);
  app.frame(1000);
  app.source(1000, "camera");
  return { app, ...solver, ...hooks };
}
function hand(timestampMs: number, x = 0.25): HandFrame {
  return {
    timestampMs,
    hands: [{ id: 1, landmarks: Array(21).fill({ x, y: 0.5, z: 0 }) }],
    mirrored: false,
    stalled: false,
  };
}
test("tickAssignment is independent of rendering and includes late samples once", () => {
  function play(hz: number) {
    const { app, accepted, step, render } = setup();
    app.hand(hand(1001));
    app.hand(hand(1000 + 1000 / 60, 0.4));
    app.hand(hand(1033, 0.45));
    for (let i = 1; i <= hz / 15; i++) app.frame(1000 + (i * 1000) / hz);
    app.hand(hand(1040, 0.5));
    app.frame(1084);
    expect(accepted.mock.calls.map(([k]) => k)).toEqual([0, 0, 1, 1, 4]);
    expect(accepted.mock.calls[1]?.[1].tSec).toBeCloseTo(0.001);
    expect(step).toHaveBeenCalledTimes(5);
    expect(render).toHaveBeenCalledTimes(hz / 15 + 1);
    expect(step.mock.calls[2]).toEqual([1 / 60, [], parity]);
    return step.mock.calls;
  }
  expect(play(30)).toEqual(play(60));
});
test("invalidSettings retain the last valid radius and dye decay", () => {
  const { app, step } = setup();
  for (const decay of [0.98, 1])
    app.configure({ ...brush, radiusFrac: 0.02 }, decay);
  for (const decay of [NaN, 0.97, 1.01])
    expect(() => app.configure(brush, decay)).toThrow(
      "Invalid radius or decay",
    );
  for (const radiusFrac of [0, -0.1, 1e38, Infinity, NaN])
    expect(() => app.configure({ ...brush, radiusFrac }, 0.99)).toThrow();
  app.hand(hand(1001));
  app.frame(1017);
  expect(step.mock.calls[0]?.[1][0].radius).toBe(2.56);
  expect(step.mock.calls[0]?.[2].decay).toBe(1);
});
test("pauseStroke clears unassigned motion, ignores paused events and rebases time", () => {
  const { app, step, discontinuity, accepted } = setup();
  app.hand(hand(1002));
  app.frame(1017);
  app.hand(hand(1021, 0.7));
  app.suspend(true, 1022);
  app.frame(30000);
  app.hand(hand(30001));
  app.suspend(false, 31022);
  app.frame(31022);
  app.hand(hand(31030, 0.8));
  app.frame(31039);
  expect(step).toHaveBeenCalledTimes(2);
  expect(step.mock.calls[1]?.[1]).toHaveLength(1);
  expect(discontinuity).toHaveBeenCalledWith(1, 0);
  expect(accepted).toHaveBeenCalledTimes(3);
  expect(accepted).toHaveBeenLastCalledWith(
    1,
    expect.objectContaining({ strokeStart: true, gridVel: { x: 0, y: 0 } }),
  );
  expect(accepted.mock.calls[2]?.[1].tSec).toBeCloseTo(1 / 60 + 0.008, 8);
});
test("overdue intervals discard pending samples without stalling subsequent input", () => {
  const { app, accepted, step, discontinuity } = setup();
  app.hand(hand(1001));
  app.frame(31000);
  expect(discontinuity).toHaveBeenCalledWith(0, 1795);
  expect(accepted).not.toHaveBeenCalled();
  expect(step).toHaveBeenCalledTimes(5);
  app.hand(hand(30000, 0.2)); // Late detector result from a discarded interval.
  app.hand(hand(31001, 0.9));
  app.frame(31017);
  expect(accepted).toHaveBeenCalledTimes(1);
  expect(accepted).toHaveBeenCalledWith(
    5,
    expect.objectContaining({
      strokeStart: true,
      tSec: expect.closeTo(5 / 60 + 0.001, 7),
    }),
  );
});
test("a rejected live segment never reaches a tick and the next point starts at rest", () => {
  const { app, step, rejected, accepted } = setup();
  app.configure({ ...brush, radiusFrac: 1e-9 }, 1);
  app.hand(hand(1001));
  app.hand(hand(1011, 0.8));
  app.hand(hand(1015, 0.4));
  app.frame(1017);
  expect(rejected).toHaveBeenCalledWith(expect.stringContaining("512-center"));
  expect(accepted).toHaveBeenCalledTimes(3);
  expect(accepted).toHaveBeenLastCalledWith(
    0,
    expect.objectContaining({ strokeStart: true, gridVel: { x: 0, y: 0 } }),
  );
  expect(step.mock.calls[0]?.[1]).toHaveLength(2);
});
test("pointer capture is released on suspension and inactive while paused", () => {
  const solver = { step: vi.fn(), render: vi.fn() };
  const accepted = vi.fn();
  const app = new FluidApp(fluidHost(solver, 128), { accepted });
  const release = vi.fn(),
    capture = vi.fn();
  const canvas = {
    setPointerCapture: capture,
    hasPointerCapture: () => true,
    releasePointerCapture: release,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 128, height: 128 }),
  } as unknown as HTMLCanvasElement;
  function send(type: string, timeStamp: number, clientX = 0) {
    app.pointer(canvas, {
      type,
      timeStamp,
      clientX,
      clientY: 0,
      pointerId: 42,
      isPrimary: true,
      button: 0,
    } as PointerEvent);
  }
  app.frame(0);
  send("pointermove", 1);
  send("pointerdown", 2);
  send("pointermove", 3, 30);
  app.frame(17);
  expect(accepted).toHaveBeenCalledTimes(2);
  expect(accepted.mock.calls[1]?.[1].gridVel).toEqual({ x: 512, y: 0 });
  app.suspend(true, 18);
  expect(release).toHaveBeenCalledWith(42);
  send("pointerdown", 19);
  expect(capture).toHaveBeenCalledOnce();
  app.suspend(false, 100);
  app.frame(101);
  send("pointerdown", 110, 99);
  app.frame(120);
  expect(solver.step.mock.calls[1]?.[1]).toHaveLength(1);
  expect(accepted.mock.calls[2]?.[1].gridVel).toEqual({ x: 0, y: 0 });
});
test("optional recording hooks can be omitted during overload and rejection", () => {
  const solver = { step: vi.fn(), render: vi.fn() };
  const app = new FluidApp(fluidHost(solver, 128));
  app.frame(0);
  app.frame(500);
  app.source(501, "camera");
  app.configure({ ...brush, radiusFrac: 1e-9 }, 1);
  app.hand(hand(502));
  app.hand(hand(503, 0.9));
  app.frame(517);
  expect(solver.step.mock.calls[5]?.[1]).toHaveLength(1);
});

test("exactly five ticks do not cause a discontinuity", () => {
  const { app, discontinuity } = setup();
  app.frame(1000 + 5000 / 60);
  expect(discontinuity).not.toHaveBeenCalled();
});

test("slow frames keep a fresh point without replaying stale motion", () => {
  const { app, step, accepted } = setup();
  app.hand(hand(1010));
  app.frame(1017);
  app.hand(hand(1020, 0.6));
  app.hand(hand(1320, 0.7));
  app.frame(1350);
  expect(accepted).toHaveBeenCalledTimes(3);
  expect(accepted).toHaveBeenLastCalledWith(
    4,
    expect.objectContaining({
      active: true,
      strokeStart: true,
      gridVel: { x: 0, y: 0 },
    }),
  );
  expect(step.mock.calls.slice(1).flatMap(([, points]) => points)).toHaveLength(
    1,
  );
  app.hand(hand(1440, 0.8));
  app.frame(1470);
  expect(accepted).toHaveBeenCalledTimes(4);
});

test("resize rejects delayed camera frames and starts fresh at the new resolution", () => {
  const { app, accepted } = setup();
  app.hand(hand(1998));
  app.resize({ simN: 256, canvasW: 640, canvasH: 360 }, 2000);
  app.frame(2000);
  app.hand(hand(1999));
  app.hand(hand(2000));
  app.hand(hand(2001, 0.75));
  app.frame(2017);
  expect(accepted).toHaveBeenCalledOnce();
  expect(accepted).toHaveBeenCalledWith(
    expect.any(Number),
    expect.objectContaining({
      strokeStart: true,
      gridPos: { x: 192, y: 128 },
      gridVel: { x: 0, y: 0 },
    }),
  );
});

test("only consumed camera input reaches submission timing and expired ticks count once", () => {
  const { app } = setup();
  const m = new Metrics();
  const clock = vi.spyOn(performance, "now").mockReturnValue(1031);
  try {
    app.frame(1000, m);
    app.hand(hand(1001));
    app.hand(hand(1011, 0.4));
    app.hand(hand(1120, 0.6));
    app.frame(1017, m);
    expect(m.summary()).toMatchObject({
      submissions: 1,
      captureToSubmissionMs: expect.closeTo(20, 8),
    });
    app.frame(2017, m);
    expect(m.summary()).toMatchObject({ droppedTicks: 55, submissions: 1 });
  } finally {
    clock.mockRestore();
  }
});
