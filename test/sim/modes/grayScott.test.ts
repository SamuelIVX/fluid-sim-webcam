// Verify dispatch, ownership and recording boundaries. Browser probes check actual shader math.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../../src/app/FluidApp";
import { ModeHost } from "../../../src/app/ModeHost";
import { OfflineRenderer } from "../../../src/record/OfflineRenderer";
import {
  deserialize,
  serialize,
  validated,
} from "../../../src/record/serialize";
import {
  checkChemistry,
  chemistry,
  chemicalDefaults as params,
  presets,
} from "../../../src/sim/modes/chemistry";
import { GrayScottSimulation } from "../../../src/sim/modes/GrayScottSimulation";
import { createRegistry } from "../../../src/sim/registry";
import { clip, params as ink, point } from "../../record/fixture";

const { advance, draw, inspect, dispose, compile } = vi.hoisted(() => ({
  advance: vi.fn(),
  draw: vi.fn(),
  inspect: vi.fn(),
  dispose: vi.fn(),
  compile: vi.fn(),
}));
vi.mock("../../../src/gpu/programs", () => ({
  program: (_pool: unknown, name: string) => {
    compile(name);
    if (name === "Gray–Scott") return advance;
    if (name === "Chemical display") return draw;
    if (name === "Chemical bounds") return inspect;
    throw new Error(name);
  },
}));
vi.mock("../../../src/gpu/gl", async (importOriginal) => {
  const { DoubleFbo } =
    await importOriginal<typeof import("../../../src/gpu/gl")>();
  return {
    Resources: class {
      constructor(readonly gl: WebGL2RenderingContext) {}
      target(size: number, format: number) {
        return { size, format, texture: {}, buffer: {} };
      }
      pair(n: number, format: number) {
        return new DoubleFbo(this.target(n, format), this.target(n, format));
      }
      dispose = dispose;
    },
  };
});
const grid = { simN: 65, canvasW: 130, canvasH: 80 };
const input = { controls: [], latest: null, params };
function setup() {
  vi.clearAllMocks();
  const device = {
    canvas: {},
    RG16F: 1,
    RGBA8: 2,
    RGBA: 3,
    UNSIGNED_BYTE: 4,
    NO_ERROR: 0,
    getParameter: () => 256,
    isContextLost: vi.fn(() => false),
    getError: vi.fn(() => 0),
    readPixels: vi.fn(),
  };
  const gl = device as unknown as WebGL2RenderingContext;
  const sim = new GrayScottSimulation();
  sim.init(gl, grid);
  return { device, gl, sim };
}
test("initializeChemistry and chemicalPointer run one pulse per active point then four simultaneous steps", () => {
  const { sim, device } = setup();
  expect(sim.id).toBe("grayscott");
  expect(sim.paramSpec).toBe(chemistry);
  expect(device.canvas).toEqual({ width: 130, height: 80 });
  const first = sim.field;
  expect(first).toMatchObject({ size: 65, format: 1 });
  expect(advance.mock.calls[0]?.[0]).toBe(first);
  expect(advance.mock.calls[0]?.[3]).toEqual({ initialize: true });
  advance.mockClear();
  sim.step(1 / 60, {
    ...input,
    controls: [
      point,
      { ...point, active: false },
      { ...point, gridPos: { x: 3, y: 4 } },
      point,
    ],
  });
  expect(advance.mock.calls.map((args) => args[3])).toEqual([
    { initialize: false, inject: true, pulse: [16, 32, 0.65, 0] },
    { initialize: false, inject: true, pulse: [3, 4, 0.65, 0] },
    { initialize: false, inject: true, pulse: [16, 32, 0.65, 0] },
    ...Array(4).fill({
      initialize: false,
      inject: false,
      rates: [0.16, 0.08, 0.037, 0.06],
    }),
  ]);
  let previous = first;
  for (const [next, source] of advance.mock.calls) {
    expect(source).toBe(previous);
    expect(next).not.toBe(previous);
    previous = next;
  }
  expect(sim.field).toBe(previous);
  expect(inspect).toHaveBeenCalledWith(
    expect.objectContaining({ size: 9, format: 2 }),
    previous,
  );
  expect(device.readPixels).toHaveBeenCalledWith(
    0,
    0,
    9,
    9,
    3,
    4,
    new Uint8Array(9 * 9 * 4),
  );
  sim.render(null);
  expect(draw).toHaveBeenCalledWith(null, previous);
  advance.mockClear();
  sim.step(1 / 60, {
    ...input,
    latest: point,
    params: { ...params, feed: 0.02, kill: 0.04 },
  });
  expect(advance).toHaveBeenCalledTimes(4);
  expect(advance.mock.calls[0]?.[3].rates).toEqual([0.16, 0.08, 0.02, 0.04]);
});
test("invalidRate rejects invalid coefficients without replacing live settings", () => {
  const { gl } = setup();
  const host = new ModeHost(createRegistry(), gl, grid);
  const app = new FluidApp(host);
  app.select("grayscott", 1);
  expect(app.settings).toEqual({
    du: 0.16,
    dv: 0.08,
    feed: 0.037,
    kill: 0.06,
    radiusFrac: 0.01,
  });
  expect(
    chemistry.map((p) => [p.label, p.min, p.max, p.step, p.units]),
  ).toEqual([
    ["Diffusion U", 0, 0.25, 0.01, "scalar"],
    ["Diffusion V", 0, 0.25, 0.01, "scalar"],
    ["Feed", 0, 0.1, 0.001, "scalar"],
    ["Kill", 0, 0.1, 0.001, "scalar"],
    ["Radius", 0.002, 0.08, 0.001, "fraction"],
  ]);
  expect(presets).toEqual([
    { name: "Coral", feed: 0.037, kill: 0.06 },
    { name: "Cells", feed: 0.03, kill: 0.062 },
  ]);
  for (const p of chemistry) {
    for (const value of [NaN, Infinity, -1, p.min - 0.001, p.max + 0.001]) {
      expect(() => app.parameter(p.key, value)).toThrow(p.key);
      expect(() => checkChemistry({ ...params, [p.key]: value })).toThrow(
        p.key,
      );
    }
    for (const value of [p.min, p.max])
      checkChemistry({ ...params, [p.key]: value });
  }
  expect(() => checkChemistry({ ...params, du: "bad" })).toThrow("du");
  expect(() => app.configure(ink, 1)).toThrow("fluid");
  expect(app.settings).toEqual(params);
  advance.mockClear();
  expect(() => host.step(1 / 60, [], { ...params, dv: -1 })).toThrow("dv");
  expect(advance).not.toHaveBeenCalled();
});
test("chemicalLifecycle releases failed allocations, resizes in place and stops at the offending tick", () => {
  const { device, sim } = setup();
  for (const n of [0, -1, 1.5, 257])
    expect(() => sim.resize({ ...grid, simN: n })).toThrow("dimensions");
  compile.mockImplementationOnce(() => {
    throw new Error("shader");
  });
  expect(() => sim.resize(grid)).toThrow("shader");
  expect(dispose).toHaveBeenCalledOnce();
  sim.step(1 / 60, input);
  sim.resize({ ...grid, simN: 256 });
  expect(sim.field.size).toBe(256);
  expect(dispose).toHaveBeenCalledTimes(2);
  sim.step(1 / 60, input);
  device.readPixels.mockImplementationOnce((...args) => args[6].fill(255));
  expect(() => sim.step(1 / 60, input)).toThrow("tick 1");
  expect(dispose).toHaveBeenCalledTimes(3);
  expect(() => sim.render(null)).toThrow("stopped");
  sim.dispose();
  expect(dispose).toHaveBeenCalledTimes(3);
});
test("a readback failure stops the step", () => {
  const { device, sim } = setup();
  device.getError.mockReturnValueOnce(1);
  expect(() => sim.step(1 / 60, input)).toThrow("graphics unavailable");
});
test("context loss stops the step", () => {
  const { device, sim } = setup();
  device.isContextLost.mockReturnValueOnce(true);
  expect(() => sim.step(1 / 60, input)).toThrow("graphics unavailable");
});
test("version 2 replays chemical edits independently of fluid quality and keeps old clips readable", async () => {
  const { gl } = setup();
  const app = new FluidApp(new ModeHost(createRegistry(), gl, grid));
  app.select("grayscott", 12);
  app.record(130, 80, 30);
  app.frame(0);
  app.frame(17);
  app.parameter("du", 0.2);
  app.parameter("kill", 0.065);
  app.frame(34);
  const r = validated(app.recorder.stop());
  expect(r).toMatchObject({
    schemaVersion: 2,
    mode: "grayscott",
    params,
    events: [
      { key: "du", value: 0.2, tick: 1 },
      { key: "kill", value: 0.065, tick: 1 },
    ],
  });
  expect(deserialize(serialize(r))).toEqual(r);
  expect(deserialize(serialize(clip()))).toEqual(clip());
  const step = vi.fn();
  await new OfflineRenderer(2048, grid).render(
    {
      supports: (id) => id === "grayscott",
      create: () => ({ step, dispose() {} }),
    },
    r,
    {
      gridScale: 1,
      canvasScale: 1,
      tickRate: 60,
      output: "preview",
      jacobiIters: 60,
    },
    async () => ({ async write() {}, async finish() {}, async abort() {} }),
    new AbortController().signal,
  );
  expect(step.mock.calls).toEqual([
    [[], params, 1 / 60],
    [[], { ...params, du: 0.2, kill: 0.065 }, 1 / 60],
  ]);
  expect(() => validated({ ...r, schemaVersion: 1 })).toThrow("schemaVersion");
  expect(() => validated({ ...r, params: clip().params })).toThrow(
    "initial.params",
  );
  expect(() => validated({ ...clip(), params })).toThrow("initial.params");
  expect(() => validated({ ...r, params: { ...params, du: -1 } })).toThrow(
    "du",
  );
  for (const value of [-1, 0.251, "bad"])
    expect(() =>
      validated({ ...r, events: [{ ...r.events[0], value }] }),
    ).toThrow("du");
  expect(() =>
    validated({ ...r, events: [{ ...r.events[0], key: "iters" }] }),
  ).toThrow("iters");
});

test("only committed chemical switches upgrade a recording and mode-specific keys stay isolated", () => {
  const { gl } = setup();
  const app = new FluidApp(new ModeHost(createRegistry(), gl, grid));
  app.select("grayscott", 1);
  const first = app.host.mode;
  expect(() => app.select("grayscott", 2, ink)).toThrow("initial.params");
  expect(app.host.mode).toBe(first);
  const recorder = app.recorder;
  recorder.start(clip());
  recorder.complete();
  recorder.mode("grayscott", 2, params);
  expect(validated(recorder.stop()).schemaVersion).toBe(1);
  recorder.start(clip());
  recorder.mode("grayscott", 2, params);
  recorder.change("feed", 0.04);
  recorder.complete();
  recorder.mode("fluid", 3, ink);
  recorder.complete();
  const mixed = validated(recorder.stop());
  expect(mixed.schemaVersion).toBe(2);
  expect(mixed.events).toMatchObject([
    { kind: "mode", mode: "grayscott", params },
    { kind: "setting", key: "feed", value: 0.04 },
    { kind: "mode", mode: "fluid", params: ink },
  ]);
  expect(deserialize(serialize(mixed))).toEqual(mixed);
  expect(() => validated({ ...mixed, schemaVersion: 1 })).toThrow(
    "schemaVersion",
  );
  expect(() =>
    validated({ ...mixed, events: [{ ...mixed.events[0], params: ink }] }),
  ).toThrow("events[0].params");
  expect(() =>
    validated({
      ...mixed,
      events: [mixed.events[0], { ...mixed.events[1], value: -1 }],
    }),
  ).toThrow("events[1]");
  expect(() =>
    validated({ ...clip(), events: [{ ...mixed.events[1], tick: 0 }] }),
  ).toThrow("feed");
});
