// Exercise untrusted registrations and resource ownership independently of fluid conversion.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../src/app/FluidApp";
import { ModeHost } from "../../src/app/ModeHost";
import { playbackFactory } from "../../src/record/fluid";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { deserialize, serialize, validated } from "../../src/record/serialize";
import { createRegistry, Registry } from "../../src/sim/registry";
import type { SimInput, Simulation } from "../../src/sim/Simulation";
import { params, point } from "../record/fixture";

const grid = { simN: 64, canvasW: 80, canvasH: 40 };
const slider = {
  key: "decay",
  label: "Fade",
  min: 0.98,
  max: 1,
  default: 0.995,
  step: 0.001,
  units: "fraction",
} as const;
function fixture(id = "fixture") {
  return {
    id,
    paramSpec: [slider],
    init: vi.fn(),
    step: vi.fn(),
    render: vi.fn(),
    resize: vi.fn(),
    dispose: vi.fn(),
  };
}
function setup() {
  const modes = new Registry();
  const lost = vi.fn(() => false);
  const canvas = Object.assign(new EventTarget(), {
    getContext: () => gl,
  }) as unknown as HTMLCanvasElement;
  const gl = {
    canvas,
    isContextLost: lost,
  } as unknown as WebGL2RenderingContext;
  const host = new ModeHost(modes, gl, grid);
  modes.register("fixture", () => fixture());
  return { modes, host, gl, lost, canvas };
}
test("modeContract checks identity, metadata, lifecycle and fresh instances", () => {
  const registry = createRegistry();
  expect(registry.ids).toContain("fluid");
  for (const id of registry.ids) {
    expect(registry.supports(id)).toBe(true);
    expect(registry.create(id)).not.toBe(registry.create(id));
  }
  const modes = new Registry();
  for (const id of ["", " a", "a!", "1", "A"])
    expect(() => modes.register(id, () => fixture(id))).toThrow("Invalid");
  const reused = fixture();
  expect(() => modes.register("fixture", () => reused)).toThrow("reused");
  expect(() => modes.register("other", () => fixture())).toThrow("Invalid");
  for (const key of [
    "init",
    "step",
    "render",
    "resize",
    "dispose",
    "paramSpec",
  ])
    expect(() =>
      modes.register("fixture", () => ({ ...fixture(), [key]: undefined })),
    ).toThrow("Invalid");
  for (const edit of [
    { key: "" },
    { label: "" },
    { min: 1, default: 1 },
    { min: 1 },
    { min: 2 },
    { max: 0.8 },
    { step: 0 },
    { step: -1 },
    { step: NaN },
    { min: NaN },
    { max: NaN },
    { default: NaN },
    { default: 0 },
    { default: 2 },
    { units: "?" },
  ]) {
    expect(() =>
      modes.register(
        "fixture",
        () =>
          ({ ...fixture(), paramSpec: [{ ...slider, ...edit }] }) as Simulation,
      ),
    ).toThrow("parameter");
  }
  expect(() =>
    modes.register("fixture", () => ({
      ...fixture(),
      paramSpec: [slider, slider],
    })),
  ).toThrow("parameter");
  expect(modes.ids).toEqual([]);
});
test("invalidMode leaves current resources intact; switchResources disposes once", () => {
  const { modes, host, gl } = setup();
  const events: string[] = [];
  modes.register("second", () => ({
    ...fixture("second"),
    init: () => events.push("init"),
    dispose: () => events.push("dispose"),
  }));
  host.select("fixture", 0);
  const first = host.mode;
  expect(first.init).toHaveBeenCalledWith(gl, grid, 0);
  expect(() => modes.register("fixture", () => fixture())).toThrow("duplicate");
  expect(() => host.select("unknown", 0)).toThrow("Unknown mode");
  for (const seed of [-1, 0.5, NaN])
    expect(() => host.select("fixture", seed)).toThrow("seed");
  expect(host.mode).toBe(first);
  expect(host.id).toBe("fixture");
  expect(first.dispose).not.toHaveBeenCalled();
  for (let i = 0; i < 4; i++) host.select("second", i);
  expect(first.dispose).toHaveBeenCalledOnce();
  expect(events).toEqual([
    "init",
    "dispose",
    "init",
    "dispose",
    "init",
    "dispose",
    "init",
  ]);
  expect(host.seed).toBe(3);
  host.stop();
  host.stop();
  expect(events.filter((e) => e === "dispose")).toHaveLength(4);
});
test("failedSwitch frees partial resources and stops until a successful selection", () => {
  const { modes, host } = setup();
  const dispose = vi.fn();
  modes.register("broken", () => ({
    ...fixture("broken"),
    init() {
      throw new Error("allocation");
    },
    dispose,
  }));
  host.select("fixture", 1);
  const first = host.mode;
  expect(() => host.select("broken", 2)).toThrow("allocation");
  expect(first.dispose).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
  expect(() => host.step(1 / 60, [], params)).toThrow("stopped");
  expect(() => host.render()).toThrow("stopped");
  host.select("fixture", 3);
  host.step(1 / 60, [], params);
  expect(host.tick).toBe(1);
});
test("modeRecovery only reinitializes the selection interrupted by graphics loss", () => {
  const { modes, host, gl, lost } = setup();
  host.restore();
  host.select("fixture", 2);
  const old = host.mode;
  const dispose = vi.fn(),
    init = vi.fn(() => {
      lost.mockReturnValue(true);
    });
  modes.register("second", () => ({ ...fixture("second"), init, dispose }));
  expect(() => host.select("second", 42)).toThrow("context lost");
  expect(dispose).toHaveBeenCalledOnce();
  expect(old.dispose).toHaveBeenCalledOnce();
  expect(() => host.restore()).toThrow("context lost");
  expect(init).toHaveBeenCalledTimes(1);
  lost.mockReturnValue(false);
  init.mockImplementation(() => {});
  host.restore();
  expect(host.id).toBe("second");
  expect(init).toHaveBeenLastCalledWith(gl, grid, 42);
  host.step(1 / 60, [], params);
  expect(host.mode.step).toHaveBeenCalledOnce();
  lost.mockReturnValue(true);
  expect(() => host.step(1 / 60, [], params)).toThrow("context lost");
  expect(host.mode.step).toHaveBeenCalledOnce();
  expect(old.step).not.toHaveBeenCalled();
});
test("modeInput retains active pose across idle ticks and clears on release, source reset or switch", () => {
  const { host } = setup();
  host.select("fixture", 0);
  const pose = Array.from({ length: 21 }, (_, x) => ({ x, y: 2, z: 3 }));
  const active = { ...point, landmarks: pose };
  const send = (controls: SimInput["controls"], latest: SimInput["latest"]) => {
    host.step(1 / 60, controls, params);
    expect(host.mode.step).toHaveBeenLastCalledWith(1 / 60, {
      controls,
      latest,
      landmarks: latest?.landmarks,
      params,
    });
  };
  send([], null);
  send([active], active);
  send([], active);
  send([point], point);
  send([active, { ...point, active: false }], null);
  send([], null);
  send([active], active);
  host.clearInput();
  send([], null);
  send([active], active);
  host.select("fixture", 2);
  expect(host.tick).toBe(0);
  send([], null);
});
test("switchReplay and modeOwnsInput deliver identical controls, seeds and parameter edits", async () => {
  const { modes, host, canvas } = setup();
  const observed: unknown[] = [];
  for (const id of ["fluid", "other"]) {
    modes.register(id, () => ({
      ...fixture(id),
      init(_gl, _grid, seed) {
        observed.push([id, seed]);
      },
      step(dt, input) {
        observed.push([dt, input]);
      },
    }));
  }
  const app = new FluidApp(host);
  const recorder = app.recorder;
  const controller = new AbortController();
  const factory = playbackFactory(modes, canvas, controller);
  app.select("fluid", 17);
  app.record(80, 40, 30);
  app.frame(0);
  app.frame(17);
  app.select("other", 42, { ...params, decay: 0.986 });
  app.parameter("decay", 0.99);
  app.source(18, "camera");
  app.hand({
    timestampMs: 20,
    mirrored: true,
    stalled: false,
    hands: [{ id: 1, landmarks: Array(21).fill({ x: 0.1, y: 0.2, z: 0.3 }) }],
  });
  app.frame(34);
  app.select("fluid", 9);
  app.frame(51);
  expect(app.recorder).toBe(recorder);
  const saved = validated(recorder.stop(), modes.supports);
  expect(saved.totalTicks).toBe(3);
  expect(saved.events.filter((e) => e.kind === "mode")).toMatchObject([
    { tick: 1, mode: "other", seed: 42, params: { decay: 0.986 } },
    { tick: 2, mode: "fluid", seed: 9 },
  ]);
  const live = observed.splice(0);
  expect(live).toMatchObject([
    ["fluid", 17],
    [1 / 60, { controls: [] }],
    ["other", 42],
    [
      1 / 60,
      {
        params: { decay: 0.99 },
        controls: [{ active: false }, { active: true }],
      },
    ],
    ["fluid", 9],
    [1 / 60, { latest: null }],
  ]);
  await replay(factory, saved, controller);
  expect(observed).toEqual(live);
  canvas.dispatchEvent(new Event("webglcontextlost"));
  expect(controller.signal.aborted).toBe(false);
});
test("declarations accept endpoint defaults and deliver them before edits", () => {
  const { modes, host } = setup();
  expect(host.id).toBeUndefined();
  expect(host.seed).toBe(0);
  modes.register("range", () => ({
    ...fixture("range"),
    paramSpec: [
      { ...slider, default: 0.98, units: "scalar" },
      { ...slider, key: "maxDelta", default: 1, units: "cells" },
    ],
  }));
  const app = new FluidApp(host);
  app.select("range", 0);
  host.intro();
  expect(host.tick).toBe(0);
  expect(app.settings).toMatchObject({ decay: 0.98, maxDelta: 1 });
  app.frame(0);
  app.frame(17);
  expect(host.mode.step).toHaveBeenCalledWith(
    1 / 60,
    expect.objectContaining({
      params: expect.objectContaining({ decay: 0.98, maxDelta: 1 }),
    }),
  );
  host.accept(point, params);
  host.accept({ ...point, strokeStart: false }, params);
  host.resize({ ...grid, simN: 128 });
  app.frame(34);
  expect(host.mode.step).toHaveBeenLastCalledWith(
    1 / 60,
    expect.objectContaining({ latest: null }),
  );
});

async function replay(
  factory: ReturnType<typeof playbackFactory>,
  saved: ReturnType<typeof validated>,
  controller: AbortController,
) {
  await new OfflineRenderer(2048, grid).render(
    factory,
    deserialize(serialize(saved, factory.supports), factory.supports),
    { gridScale: 1, canvasScale: 1, tickRate: 60, output: "preview" },
    async () => ({
      write: async () => {},
      finish: async () => {},
      abort: async () => {},
    }),
    controller.signal,
  );
}

test.each([10, 20])(
  "rejection at %i ms clears live and replay pose through idle ticks",
  async (ms) => {
    const { host, modes, canvas } = setup();
    const seen: SimInput[] = [];
    modes.register("reject", () => ({
      ...fixture("reject"),
      validateControl() {
        throw new RangeError("segment");
      },
      step(_dt, input) {
        seen.push(input);
      },
    }));
    const app = new FluidApp(host);
    app.select("reject", 0);
    app.record(80, 40, 30);
    app.frame(0);
    app.source(1, "camera");
    for (const timestampMs of [5, ms]) {
      app.hand({
        timestampMs,
        mirrored: true,
        stalled: false,
        hands: [
          { id: 1, landmarks: Array(21).fill({ x: 0.25, y: 0.5, z: 0 }) },
        ],
      });
    }
    app.frame(51);
    const saved = validated(app.recorder.stop(), modes.supports);
    const live = seen.splice(0);
    const tick = ms === 10 ? 0 : 1;
    expect(live[0]?.controls[1]?.active).toBe(true);
    expect(live[tick]?.controls.at(-1)).toEqual({
      active: false,
      strokeStart: false,
      tSec: ms / 1000,
      gridPos: { x: 0, y: 0 },
      gridVel: { x: 0, y: 0 },
    });
    for (const input of live.slice(tick)) {
      expect(input.latest).toBeNull();
      expect(input.landmarks).toBeUndefined();
    }
    const controller = new AbortController();
    await replay(playbackFactory(modes, canvas, controller), saved, controller);
    expect(seen).toEqual(live);
  },
);
