// Compare the live tick stream against offline conversion at the same resolution.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../src/app/FluidApp";
import { brush, SplatController } from "../../src/app/SplatController";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { validated } from "../../src/record/serialize";
import { fluidHost } from "../sim/fluidHost";

test("recordPause keeps idle ticks and emits a single break before resumed input", async () => {
  const step = vi.fn();
  const app = new FluidApp(fluidHost({ step, render: vi.fn() }, 64));
  app.record(80, 40, 30);
  app.frame(0);
  app.source(1, "camera");
  function hand(timestampMs: number, x: number) {
    app.hand({
      timestampMs,
      mirrored: true,
      stalled: false,
      hands: [{ id: 1, landmarks: Array(21).fill({ x, y: 0.4, z: 0.2 }) }],
    });
  }
  hand(3, 0.25);
  app.frame(17);
  const color: [number, number, number] = [0.1, 0.2, 0.3];
  app.configure(
    { ...brush, colorScheme: "fixed", fixedColor: color, radiusFrac: 0.02 },
    1,
  );
  color[0] = 0.9;
  hand(18, 0.32);
  app.frame(34);
  app.suspend(true, 35);
  app.frame(30035);
  app.suspend(false, 30036);
  app.frame(30036);
  hand(30040, 0.8);
  app.frame(30053);
  app.frame(30087);
  app.configure(brush, 0.98);
  const r = validated(app.recorder.stop());
  expect(r.totalTicks).toBe(5);
  expect(r.liveGridN).toBe(64);
  expect(r.liveCanvas).toEqual({ w: 80, h: 40 });
  expect(r.params).toEqual({
    ...brush,
    solver: "jacobi",
    iters: 30,
    visc: 0,
    diff: 0,
    decay: 0.995,
  });
  expect(
    r.events.filter((e) => e.kind === "setting").map((e) => [e.key, e.value]),
  ).toEqual([
    ["radiusFrac", 0.02],
    ["colorScheme", "fixed"],
    ["fixedColor", [0.1, 0.2, 0.3]],
    ["decay", 1],
  ]);
  expect(r.events.filter((e) => e.tick === 2)).toMatchObject([
    { active: false, tSec: 2 / 60 },
    { active: true, strokeStart: true, gridVel: { x: 0, y: 0 } },
  ]);
  expect(r.events.at(-1)).toMatchObject({
    landmarks: Array(21).fill({ x: (1 - 0.8) * 64, y: 0.6 * 64, z: 0.2 }),
  });
  const submitted = vi.fn();
  const strokes = new SplatController(64);
  const live = { simN: 64, canvasW: 80, canvasH: 40 };
  await new OfflineRenderer(2048, live).render(
    {
      supports: () => true,
      create: () => ({
        dispose() {},
        step(controls, p) {
          if (!("solver" in p)) throw new Error("Expected fluid");
          submitted(
            1 / 60,
            controls.flatMap((c) => strokes.fromSample(c, p)),
            {
              dt: 1 / 60,
              solver: p.solver,
              visc: p.visc,
              diff: p.diff,
              iters: p.iters,
              decay: p.decay,
            },
          );
        },
      }),
    },
    r,
    { gridScale: 1, canvasScale: 1, tickRate: 60, output: "preview" },
    async () => ({ async write() {}, async finish() {}, async abort() {} }),
    new AbortController().signal,
  );
  expect(submitted.mock.calls).toEqual(step.mock.calls);
});
test("sealing after a failed step discards controls from the incomplete tick", () => {
  const step = vi.fn();
  const accepted = vi.fn();
  const app = new FluidApp(fluidHost({ step, render: vi.fn() }, 64), {
    accepted,
  });
  app.record(64, 64, 30);
  app.frame(0);
  app.frame(17);
  app.source(18, "camera");
  app.hand({
    timestampMs: 19,
    mirrored: true,
    stalled: false,
    hands: [{ id: 1, landmarks: Array(21).fill({ x: 0.2, y: 0.4, z: 0 }) }],
  });
  step.mockImplementationOnce(() => {
    throw new Error("graphics lost");
  });
  expect(() => app.frame(34)).toThrow("graphics lost");
  expect(accepted).toHaveBeenCalled();
  expect(validated(app.recorder.stop())).toMatchObject({
    totalTicks: 1,
    events: [],
  });
});
