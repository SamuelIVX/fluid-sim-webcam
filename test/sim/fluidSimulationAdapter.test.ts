// Compare solver submissions, parameter timing and resource lifetime at the adapter boundary.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../src/app/FluidApp";
import { ModeHost } from "../../src/app/ModeHost";
import { parity } from "../../src/common/params";
import { validated } from "../../src/record/serialize";
import { defaults, FluidSimulation } from "../../src/sim/FluidSimulation";
import { Registry } from "../../src/sim/registry";
import { point } from "../record/fixture";

function setup() {
  const gl = {
    canvas: {},
    isContextLost: () => false,
  } as unknown as WebGL2RenderingContext;
  const solver = {
    step: vi.fn(),
    render: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  };
  const create = vi.fn(() => solver);
  const registry = new Registry();
  registry.register("fluid", () => new FluidSimulation(create));
  const host = new ModeHost(registry, gl, {
    simN: 128,
    canvasW: 768,
    canvasH: 768,
  });
  const app = new FluidApp(host);
  app.select("fluid", 13);
  return { host, app, solver, create, gl };
}
test("fluidBaseline retains the opening swirl and converts each sample exactly once", () => {
  const { host, solver, create, gl } = setup();
  expect(create).toHaveBeenCalledWith(gl.canvas, host.grid);
  host.intro();
  expect(solver.step.mock.calls[0]?.[1][2]).toMatchObject({
    dx: expect.closeTo(-72.5),
    dy: expect.closeTo(125.57368, 4),
  });
  expect(host.tick).toBe(1);
  const swirl = solver.step.mock.calls[0]?.[1];
  expect(swirl).toHaveLength(24);
  expect(swirl[0]).toMatchObject({
    gridX: 93.5,
    gridY: 63.5,
    dy: 145,
    radius: 7,
    color: [0.94, 0.44, 0.9],
  });
  expect(swirl[6]).toMatchObject({
    gridX: 63.5,
    gridY: 86.5,
    dx: -145,
    radius: 5,
    color: [expect.closeTo(0.48), expect.closeTo(0.84), 0.9],
  });
  host.step(parity.dt, [point], defaults);
  expect(solver.step).toHaveBeenLastCalledWith(
    parity.dt,
    [
      {
        gridX: 15.5,
        gridY: 31.5,
        dx: 0,
        dy: 0,
        radius: 0.64,
        color: [0.03, 0.65, 1],
      },
    ],
    parity,
  );
  host.render();
  expect(solver.render).toHaveBeenCalledWith(null);
  const mode = host.mode;
  host.stop();
  expect(solver.dispose).toHaveBeenCalledOnce();
  expect(() => mode.render(null)).toThrow("stopped");
});
test("parameterRouting applies the declared sliders to the next recorded tick", () => {
  const { host, app, solver } = setup();
  expect(host.mode.paramSpec).toEqual([
    {
      key: "radiusFrac",
      label: "Radius",
      units: "fraction",
      min: 0.002,
      max: 0.04,
      step: 0.001,
      default: 0.005,
    },
    {
      key: "decay",
      label: "Retention",
      units: "fraction",
      min: 0.98,
      max: 1,
      step: 0.001,
      default: 0.995,
    },
    {
      key: "vorticityStrength",
      label: "Vorticity",
      min: 0,
      max: 4,
      step: 0.25,
      default: 0,
      units: "scalar",
    },
  ]);
  app.record(768, 768, 30);
  app.frame(0);
  app.frame(17);
  expect(() => app.parameter("missing", 0)).toThrow("Invalid parameter");
  for (const p of host.mode.paramSpec) {
    for (const v of [NaN, p.min - 0.01, p.max + 0.01])
      expect(() => app.parameter(p.key, v)).toThrow(p.key);
    app.parameter(p.key, p.min);
    app.parameter(p.key, p.max);
  }
  app.frame(34);
  expect(app.settings).toEqual({
    ...defaults,
    radiusFrac: 0.04,
    decay: 1,
    vorticityStrength: 4,
  });
  expect(solver.step.mock.calls.map((c) => c[2].decay)).toEqual([0.995, 1]);
  const saved = validated(app.recorder.stop());
  expect(saved.seed).toBe(13);
  expect(saved.events).toMatchObject([
    { tick: 1, key: "radiusFrac", value: 0.002 },
    { tick: 1, key: "radiusFrac", value: 0.04 },
    { tick: 1, key: "decay", value: 0.98 },
    { tick: 1, key: "decay", value: 1 },
    { tick: 1, key: "vorticityStrength", value: 4 },
  ]);
});
test("brush updates cannot bypass the vorticity control", () => {
  const { app } = setup();
  expect(app.settings).not.toHaveProperty("vorticityStrength");
  app.parameter("vorticityStrength", 2);
  const settings = { ...defaults, vorticityStrength: 3 };
  app.configure(settings, defaults.decay);
  expect(app.settings).toMatchObject({ vorticityStrength: 2 });
});
test("resizeMode replaces buffers in place and resets grid-space stroke history", () => {
  const { app, host, solver } = setup();
  const first = host.mode;
  host.step(parity.dt, [point], defaults);
  const grid = { simN: 256, canvasW: 640, canvasH: 360 };
  app.record(768, 768, 30);
  expect(() => app.resize(grid, 0)).toThrow("Stop recording");
  expect(solver.resize).not.toHaveBeenCalled();
  app.recorder.stop();
  app.resize(grid, 1);
  expect(host.mode).toBe(first);
  expect(host.grid).toEqual(grid);
  expect(solver.resize).toHaveBeenCalledWith(grid);
  host.step(
    parity.dt,
    [{ ...point, strokeStart: false, gridPos: { x: 100, y: 128 } }],
    defaults,
  );
  expect(solver.step.mock.calls[1]?.[1]).toMatchObject([
    { gridX: 99.5, gridY: 127.5, radius: 1.28, dx: 0, dy: 0 },
  ]);
  app.stop(10);
  app.frame(100);
  expect(solver.dispose).toHaveBeenCalledOnce();
  expect(solver.step).toHaveBeenCalledTimes(2);
});
test("control validation uses segment deltas and honors fresh strokes", () => {
  const { host, app } = setup();
  const p = { ...defaults, radiusFrac: 0.125 / 128 };
  const start = { ...point, gridPos: { x: 90, y: 90 } };
  const near = { ...point, strokeStart: false, gridPos: { x: 91, y: 91 } };
  const far = { ...point, strokeStart: false };
  expect(() => host.accept(start, p)).not.toThrow();
  expect(() => host.accept(near, p)).not.toThrow();
  expect(() => host.accept(far, p)).toThrow("512-center");
  expect(() => host.accept({ ...far, strokeStart: true }, p)).not.toThrow();
  expect(() => host.accept(near, p)).toThrow("512-center");
  expect(() => host.accept({ ...near, active: false }, p)).not.toThrow();
  expect(() => host.accept(near, p)).not.toThrow();
  app.stop(0);
  new FluidSimulation().dispose();
});
