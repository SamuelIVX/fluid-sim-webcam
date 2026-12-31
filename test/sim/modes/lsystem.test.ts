// Check pose mapping, recording boundaries, command caching and line submission.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../../src/app/FluidApp";
import { ModeHost } from "../../../src/app/ModeHost";
import { PlantGrammar } from "../../../src/lsystem/grammar";
import {
  bounds,
  checkPlant,
  plantDefaults as params,
  pose,
} from "../../../src/lsystem/pose";
import {
  OfflineRenderer,
  plan,
  scaleControl,
} from "../../../src/record/OfflineRenderer";
import {
  deserialize,
  serialize,
  validated,
} from "../../../src/record/serialize";
import { LSystemSimulation } from "../../../src/sim/modes/LSystemSimulation";
import { swarmDefaults } from "../../../src/sim/modes/swarm";
import { createRegistry } from "../../../src/sim/registry";
import type { ControlSample } from "../../../src/tracking/InputPipeline";
import { clip, point } from "../../record/fixture";

const { link, dispose } = vi.hoisted(() => ({
  link: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock("../../../src/gpu/programs", () => ({ link }));
vi.mock("../../../src/gpu/gl", () => ({
  Resources: class {
    dispose = dispose;
  },
}));
const grid = { simN: 100, canvasW: 200, canvasH: 100 };
const idle = { controls: [], latest: null, params };
function hand(x: number, y: number, dy = 0): ControlSample {
  const landmarks = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  landmarks[4] = { x: 0, y: y - dy, z: 50 };
  landmarks[8] = { x, y, z: 0 };
  return { ...point, gridPos: { x, y }, landmarks };
}
const wide = hand(40, 100),
  lost = { ...point, active: false, gridVel: { x: 400, y: 12 } };
test("poseMapping uses only 2D spread and grid height at either scale", () => {
  for (const scale of [1, 4]) {
    const map = (sample: ControlSample) =>
      pose({ ...idle, latest: scaleControl(sample, scale) }, 100 * scale);
    expect(map(hand(3, 0))).toEqual({ angle: 20, depth: 2 });
    const offset = hand(61.5, 38);
    if (offset.landmarks) offset.landmarks[4] = { x: 40, y: 38, z: 0 };
    expect(map(offset)).toEqual({ angle: 32.5, depth: 4 });
    expect(map(wide)).toEqual({ angle: 45, depth: 6 });
    expect(map(hand(0, 50, 40))).toEqual({ angle: 45, depth: 4 });
    expect(map(hand(21.5, 38))).toEqual({ angle: 32.5, depth: 4 });
    expect(map(hand(0, 12))).toEqual({ angle: 20, depth: 2 });
    expect(map(hand(60, -15))).toEqual({ angle: 45, depth: 2 });
    expect(map(hand(0, 210))).toEqual({ angle: 20, depth: 6 });
  }
  const custom = {
    minSpread: 0.1,
    maxSpread: 0.5,
    minAngle: 10,
    maxAngle: 50,
    minDepth: 1,
    maxDepth: 9,
  };
  expect(
    pose({ ...idle, params: custom, latest: hand(30, 50) }, 100).angle,
  ).toBeCloseTo(30);
  expect(pose({ ...idle, params: custom, latest: hand(50, 100) }, 100)).toEqual(
    { angle: 50, depth: 8 },
  );
});
test("pointerDepth and missingPose preserve the last valid angle across loss and handover", () => {
  expect(pose(idle, 100)).toEqual({ angle: 20, depth: 2 });
  expect(pose({ ...idle, latest: point }, 100)).toEqual({
    angle: 20,
    depth: 3,
  });
  const last = pose({ ...idle, latest: wide }, 100);
  expect(pose(idle, 100, last)).toEqual(last);
  expect(pose({ ...idle, latest: lost }, 100, last)).toEqual(last);
  expect(
    pose(
      {
        ...idle,
        latest: { ...point, landmarks: hand(0, 0).landmarks?.slice(0, 20) },
      },
      100,
      last,
    ),
  ).toEqual({ angle: 45, depth: 3 });
  expect(
    pose({ ...idle, controls: [wide, lost, point], latest: point }, 100),
  ).toEqual({ angle: 45, depth: 3 });
  expect(pose({ ...idle, controls: [wide, lost] }, 100)).toEqual(last);
  expect(
    pose(
      { ...idle, params: { ...params, maxAngle: 40, maxDepth: 5 } },
      100,
      last,
    ),
  ).toEqual({ angle: 40, depth: 5 });
  expect(
    pose({ ...idle, params: { ...params, minAngle: 25, minDepth: 3 } }, 100, {
      angle: 20,
      depth: 2,
    }),
  ).toEqual({ angle: 25, depth: 3 });
});
function setup() {
  vi.clearAllMocks();
  const d = {
    canvas: {},
    drawingBufferWidth: 200,
    drawingBufferHeight: 100,
    LINES: 1,
    FLOAT: 2,
    ARRAY_BUFFER: 3,
    DYNAMIC_DRAW: 4,
    FRAMEBUFFER: 5,
    COLOR: 6,
    NO_ERROR: 0,
    createVertexArray: vi.fn(() => ({ vao: true })),
    createBuffer: vi.fn(() => ({ buffer: true })),
    getParameter: () => 2048,
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    getUniformLocation: vi.fn(() => 7),
    bindVertexArray: vi.fn(),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    vertexAttribPointer: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    bindFramebuffer: vi.fn(),
    viewport: vi.fn(),
    clearBufferfv: vi.fn(),
    useProgram: vi.fn(),
    uniform4f: vi.fn(),
    drawArrays: vi.fn(),
    isContextLost: vi.fn(() => false),
    getError: vi.fn(() => 0),
  };
  const gl = d as unknown as WebGL2RenderingContext;
  const sim = new LSystemSimulation();
  return { d, gl, sim };
}
test("reuseExpansion and lineOutput upload new vertices only for geometry changes", () => {
  const { sim, d, gl } = setup();
  const expand = vi.spyOn(PlantGrammar.prototype, "expand");
  try {
    expect(sim.id).toBe("lsystem");
    expect(sim.paramSpec).toBe(bounds);
    sim.init(gl, grid);
    expect(d.canvas).toEqual({ width: 200, height: 100 });
    expect(d.enableVertexAttribArray).toHaveBeenCalledWith(0);
    expect(d.vertexAttribPointer).toHaveBeenCalledWith(0, 2, 2, false, 0, 0);
    expect(d.bindBuffer.mock.calls).toEqual([
      [3, { buffer: true }],
      [3, null],
    ]);
    expect(d.bindVertexArray.mock.calls).toEqual([[{ vao: true }], [null]]);
    expect(d.getUniformLocation).toHaveBeenCalledWith(undefined, "view");
    expect(link.mock.calls[0]?.[1]).toBe("Plant");
    const first = { ...idle, params: { ...params, minDepth: 1 } };
    sim.step(0, first);
    sim.render(null);
    expect(d.drawArrays).toHaveBeenCalledWith(1, 0, 6);
    expect(d.viewport).toHaveBeenCalledWith(0, 0, 200, 100);
    expect(d.bindFramebuffer).toHaveBeenCalledWith(5, null);
    expect(d.clearBufferfv).toHaveBeenCalledWith(6, 0, [0.015, 0.035, 0.08, 1]);
    expect(d.useProgram).toHaveBeenCalledOnce();
    const [location, , , sx, sy] = d.uniform4f.mock.calls[0] ?? [];
    expect(location).toBe(7);
    expect(sx).toBeCloseTo(sy / 2);
    expect(sy).toBeCloseTo(1.84 / (2 + Math.cos(Math.PI / 9)));
    sim.step(0, { ...first, latest: hand(40, 0) });
    sim.step(0, { ...first, latest: lost });
    expect(d.bufferData).toHaveBeenCalledTimes(2);
    expect(d.bufferData.mock.calls[0]?.[1]).not.toEqual(
      d.bufferData.mock.calls[1]?.[1],
    );
    expect(d.bindBuffer).toHaveBeenCalledTimes(6);
    expect(d.createBuffer).toHaveBeenCalledOnce();
    expect(expand).toHaveBeenCalledOnce();
    const target = { buffer: {}, texture: {}, size: 64, format: 1 };
    sim.render(target);
    expect(d.bindFramebuffer).toHaveBeenLastCalledWith(5, target.buffer);
    expect(d.viewport).toHaveBeenLastCalledWith(0, 0, 64, 64);
    expect(d.bindVertexArray).toHaveBeenCalledTimes(6);
    sim.step(0, { ...first, latest: wide });
    expect(expand).toHaveBeenCalledTimes(2);
    sim.resize({ ...grid, simN: 2048 });
    sim.render(null);
    expect(d.drawArrays).toHaveBeenLastCalledWith(1, 0, 36);
    sim.dispose();
    sim.dispose();
    expect(d.deleteVertexArray).toHaveBeenCalledTimes(2);
    expect(d.deleteBuffer).toHaveBeenCalledTimes(2);
    expect(dispose).toHaveBeenCalledTimes(2);
    expect(() => sim.render(null)).toThrow("stopped");
  } finally {
    expand.mockRestore();
  }
});
test("invalid ranges fail before upload and partial initialization releases resources", () => {
  const { sim, gl, d } = setup();
  for (const key of Object.keys(grid))
    for (const value of [0, -1, 2.5, 2049])
      expect(() => sim.init(gl, { ...grid, [key]: value })).toThrow(
        "dimensions",
      );
  d.createBuffer.mockReturnValueOnce(null as never);
  expect(() => sim.init(gl, grid)).toThrow("allocation");
  d.createVertexArray.mockReturnValueOnce(null as never);
  expect(() => sim.init(gl, grid)).toThrow("allocation");
  d.getError.mockReturnValueOnce(1);
  expect(() => sim.init(gl, grid)).toThrow("allocation");
  expect(dispose).toHaveBeenCalledTimes(3);
  sim.init(gl, grid);
  for (const { key, min, max } of bounds) {
    for (const value of [NaN, Infinity, "1", min - 1, max + 1])
      expect(() => checkPlant({ ...params, [key]: value })).toThrow(key);
  }
  for (const edit of [
    { minAngle: 45 },
    { maxDepth: 2 },
    { minSpread: 0.4 },
    { minDepth: 1.5 },
    { maxDepth: 6.5 },
  ])
    expect(() =>
      sim.step(0, { ...idle, params: { ...params, ...edit } }),
    ).toThrow("Plant");
  expect(d.bufferData).not.toHaveBeenCalled();
  d.getError.mockReturnValueOnce(1);
  expect(() => sim.step(0, idle)).toThrow("upload");
  sim.step(0, idle);
  d.getError.mockReturnValueOnce(1);
  expect(() => sim.render(null)).toThrow("graphics");
  d.isContextLost.mockReturnValueOnce(true);
  expect(() => sim.render(null)).toThrow("graphics");
  sim.dispose();
});
test("plantLifecycle stores complete poses and replays edits at 4x scale", async () => {
  const { gl } = setup();
  const app = new FluidApp(new ModeHost(createRegistry(), gl, grid));
  app.select("lsystem", 42);
  expect(app.settings).toEqual(params);
  expect(() => app.parameter("minDepth", 6)).toThrow("minDepth");
  expect(app.settings).toEqual(params);
  app.record(200, 100, 30);
  app.recorder.ingest(wide);
  app.recorder.complete();
  app.parameter("maxAngle", 40);
  app.recorder.ingest({
    active: true,
    strokeStart: true,
    gridPos: point.gridPos,
    gridVel: point.gridVel,
    tSec: 1 / 60,
  });
  app.recorder.complete();
  const r = validated(app.recorder.stop());
  expect(r.schemaVersion).toBe(4);
  expect(deserialize(serialize(r))).toEqual(r);
  const states: ReturnType<typeof pose>[] = [];
  let previous: ReturnType<typeof pose> | undefined;
  const opts = {
    gridScale: 4,
    canvasScale: 1,
    tickRate: 60,
    output: "preview" as const,
  };
  await new OfflineRenderer(2048, grid).render(
    {
      supports: (id) => id === "lsystem",
      create: () => ({
        step(controls, params) {
          previous = pose({ controls, latest: null, params }, 400, previous);
          states.push(previous);
        },
        dispose() {},
      }),
    },
    r,
    opts,
    async () => ({ async write() {}, async finish() {}, async abort() {} }),
    new AbortController().signal,
  );
  expect(states).toEqual([
    { angle: 45, depth: 6 },
    { angle: 40, depth: 3 },
  ]);
  expect(() => validated({ ...r, schemaVersion: 3 })).toThrow("schemaVersion");
  expect(() => validated({ ...r, params: clip().params })).toThrow(
    "initial.params",
  );
  expect(() => validated({ ...clip(), params })).toThrow("initial.params");
  for (const [key, value] of [
    ["minSpread", 0.5],
    ["count", 2],
    ["maxAngle", 1],
  ])
    expect(() =>
      validated({
        ...r,
        events: [
          { kind: "setting", key, value, tick: 0, tSec: 0, sequence: 0 },
        ],
      }),
    ).toThrow(String(key));
  const mixed = validated({
    ...clip(),
    schemaVersion: 4,
    events: [
      {
        kind: "mode",
        mode: "lsystem",
        params,
        seed: 1,
        tick: 0,
        tSec: 0,
        sequence: 0,
      },
      {
        kind: "mode",
        mode: "physarum",
        params: swarmDefaults,
        seed: 2,
        tick: 1,
        tSec: 0,
        sequence: 1,
      },
    ],
  });
  expect(plan(mixed, opts, 2048, grid).bytes).toBeGreaterThan(48000000);
  app.stop(100);
});
