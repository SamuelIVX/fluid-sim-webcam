// Verify command order, allocation failures and the file boundary without a browser.
import { expect, test, vi } from "vitest";
import { FluidApp } from "../../../src/app/FluidApp";
import { ModeHost } from "../../../src/app/ModeHost";
import { OfflineRenderer, plan } from "../../../src/record/OfflineRenderer";
import {
  deserialize,
  serialize,
  validated,
} from "../../../src/record/serialize";
import {
  PhysarumSimulation,
  probeSwarm,
} from "../../../src/sim/modes/PhysarumSimulation";
import {
  checkSwarm,
  swarmDefaults as params,
  swarm,
} from "../../../src/sim/modes/swarm";
import { createRegistry } from "../../../src/sim/registry";
import { clip, point } from "../../record/fixture";

const { spread, draw, dispose, link, read } = vi.hoisted(() => ({
  spread: vi.fn(),
  draw: vi.fn(),
  dispose: vi.fn(),
  link: vi.fn(),
  read: vi.fn(),
}));
vi.mock("../../../src/gpu/programs", () => ({
  link,
  program: (_: unknown, name: string) => (name === "Trail" ? spread : draw),
}));
vi.mock("../../../src/gpu/gl", async (original) => {
  const { DoubleFbo } = await original<typeof import("../../../src/gpu/gl")>();
  return {
    read,
    Resources: class {
      constructor(readonly gl: WebGL2RenderingContext) {}
      target(size: number, format: number) {
        return { size, format, texture: {}, buffer: {} };
      }
      pair(size: number, format: number) {
        return new DoubleFbo(
          this.target(size, format),
          this.target(size, format),
        );
      }
      dispose = dispose;
    },
  };
});
const grid = { simN: 512, canvasW: 640, canvasH: 480 };
const input = { controls: [], latest: null, params };
function setup() {
  vi.clearAllMocks();
  read.mockReturnValue([2]);
  const device = {
    canvas: {},
    R32F: 1,
    ARRAY_BUFFER: 2,
    POINTS: 3,
    ONE: 4,
    FUNC_ADD: 5,
    BLEND: 6,
    NO_ERROR: 0,
    COPY_READ_BUFFER: 7,
    COPY_WRITE_BUFFER: 8,
    TEXTURE0: 9,
    TEXTURE_2D: 10,
    FRAMEBUFFER: 11,
    COLOR: 12,
    TRANSFORM_FEEDBACK_BUFFER: 13,
    TRANSFORM_FEEDBACK: 14,
    FLOAT: 15,
    getExtension: vi.fn(() => true),
    getError: vi.fn(() => 0),
    getParameter: () => 2048,
    isContextLost: vi.fn(() => false),
    getUniformLocation: (_: unknown, key: string) => key,
    createBuffer: vi.fn(() => ({})),
    createTransformFeedback: vi.fn(() => ({})),
    createVertexArray: vi.fn(() => ({})),
    deleteTransformFeedback: vi.fn(),
    deleteBuffer: vi.fn(),
    deleteVertexArray: vi.fn(),
    bufferData: vi.fn(),
    copyBufferSubData: vi.fn(),
    uniform1ui: vi.fn(),
    uniform1i: vi.fn(),
    uniform3f: vi.fn(),
    uniform4f: vi.fn(),
    bindBuffer: vi.fn(),
    bindBufferBase: vi.fn(),
    bindTransformFeedback: vi.fn(),
    bindVertexArray: vi.fn(),
    drawArrays: vi.fn(),
    enable: vi.fn(),
    disable: vi.fn(),
    blendFunc: vi.fn(),
    blendEquation: vi.fn(),
    useProgram: vi.fn(),
    bindFramebuffer: vi.fn(),
    viewport: vi.fn(),
    clearBufferfv: vi.fn(),
    activeTexture: vi.fn(),
    bindTexture: vi.fn(),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    beginTransformFeedback: vi.fn(),
    endTransformFeedback: vi.fn(),
  };
  return {
    device,
    gl: device as unknown as WebGL2RenderingContext,
    sim: new PhysarumSimulation(),
  };
}
test("allocateAgents uses two buffers, counts units and diffuses once after feedback", () => {
  const { sim, gl, device: d } = setup();
  expect(sim.id).toBe("physarum");
  expect(sim.paramSpec).toBe(swarm);
  sim.init(gl, grid, 37);
  expect(d.canvas).toEqual({ width: 640, height: 480 });
  expect(d.createBuffer).toHaveBeenCalledTimes(2);
  expect(d.bufferData.mock.calls.map((c) => c[1])).toEqual([
    12000000, 12000000,
  ]);
  expect(d.uniform1ui).toHaveBeenCalledWith("seed", 37);
  expect(d.uniform1i).toHaveBeenCalledWith("trail", 0);
  expect(link.mock.calls[1]?.[4]).toBe("moved");
  expect(sim.counts).toMatchObject({ size: 512, format: 1 });
  const start = sim.trail,
    first = sim.positions;
  expect(start).toMatchObject({ size: 512, format: 1 });
  sim.render(null);
  expect(draw).toHaveBeenCalledWith(null, start, undefined, {
    exposure: 512 ** 2,
  });
  sim.step(0, input);
  const second = sim.positions;
  expect(second).not.toBe(first);
  expect(d.bindBuffer.mock.calls).toEqual([
    [2, first],
    [2, second],
    [2, null],
    [2, first],
    [2, null],
  ]);
  expect(d.activeTexture).toHaveBeenCalledWith(d.TEXTURE0);
  expect(d.bindTexture).toHaveBeenCalledWith(d.TEXTURE_2D, start.texture);
  expect(d.bindFramebuffer).toHaveBeenLastCalledWith(
    d.FRAMEBUFFER,
    sim.counts.buffer,
  );
  expect(d.viewport.mock.calls).toEqual([
    [0, 0, 1, 1],
    [0, 0, 512, 512],
  ]);
  expect(d.clearBufferfv).toHaveBeenLastCalledWith(d.COLOR, 0, [0, 0, 0, 0]);
  expect(d.enable).toHaveBeenCalledWith(d.BLEND);
  expect(d.disable).toHaveBeenCalledTimes(2);
  expect(d.disable).toHaveBeenCalledBefore(spread);
  expect(d.enableVertexAttribArray).toHaveBeenCalledWith(0);
  expect(d.vertexAttribPointer).toHaveBeenCalledWith(
    0,
    3,
    d.FLOAT,
    false,
    0,
    0,
  );
  expect(d.bindVertexArray.mock.calls).toEqual([
    [d.createVertexArray.mock.results[0]?.value],
    [null],
  ]);
  expect(d.bindTransformFeedback.mock.calls).toEqual([
    [d.TRANSFORM_FEEDBACK, d.createTransformFeedback.mock.results[0]?.value],
    [d.TRANSFORM_FEEDBACK, null],
  ]);
  expect(d.bindBufferBase.mock.calls).toEqual([
    [d.TRANSFORM_FEEDBACK_BUFFER, 0, second],
    [d.TRANSFORM_FEEDBACK_BUFFER, 0, null],
  ]);
  expect(d.useProgram).toHaveBeenCalledTimes(3);
  expect(sim.trail).not.toBe(start);
  expect(d.drawArrays.mock.calls).toEqual([
    [3, 0, 2],
    [3, 0, 1000000],
  ]);
  expect(d.uniform4f).toHaveBeenCalledWith(
    "motion",
    Math.PI / 8,
    9,
    Math.PI / 4,
    1,
  );
  expect(d.uniform1i).toHaveBeenCalledWith("existing", 0);
  expect(d.uniform3f).toHaveBeenCalledWith("attractor", 0, 0, 0);
  expect(d.blendFunc).toHaveBeenCalledWith(4, 4);
  expect(d.blendEquation).toHaveBeenCalledWith(5);
  expect(d.beginTransformFeedback).toHaveBeenCalledWith(3);
  expect(d.endTransformFeedback).toHaveBeenCalledBefore(spread);
  expect(spread).toHaveBeenCalledExactlyOnceWith(sim.trail, start, sim.counts, {
    deposit: 0.5,
    diffuse: 1,
    decay: 0.9,
  });
  sim.render(null);
  expect(draw).toHaveBeenLastCalledWith(null, sim.trail, undefined, {
    exposure: 512 ** 2 / 4500000,
  });
  sim.step(0, {
    ...input,
    latest: point,
    params: { ...params, count: 2000000 },
  });
  expect(d.uniform1ui).toHaveBeenLastCalledWith("tick", 1);
  expect(d.uniform1i).toHaveBeenLastCalledWith("existing", 1000000);
  expect(d.uniform3f).toHaveBeenLastCalledWith(
    "attractor",
    16,
    32,
    40000000 / 512 ** 2,
  );
  expect(sim.positions).toBe(second);
  expect(d.bindBuffer.mock.calls.slice(5, 9)).toEqual([
    [7, second],
    [8, first],
    [7, null],
    [8, null],
  ]);
  expect(d.copyBufferSubData.mock.calls[0]?.slice(2)).toEqual([0, 0, 12000000]);
  expect(d.bufferData.mock.calls.slice(2).map((c) => c[1])).toEqual([
    24000000, 24000000,
  ]);
  expect(sim.trail).toBe(start);
  sim.step(0, {
    ...input,
    latest: { ...point, active: false },
    params: { ...params, count: 2000000 },
  });
  expect(d.copyBufferSubData).toHaveBeenCalledTimes(1);
  expect(d.uniform3f).toHaveBeenLastCalledWith("attractor", 0, 0, 0);
  sim.resize({ ...grid, simN: 128 });
  expect(sim.trail.size).toBe(128);
  expect(d.uniform1ui).toHaveBeenLastCalledWith("seed", 37);
  sim.dispose();
  sim.dispose();
  expect(d.deleteBuffer).toHaveBeenCalledTimes(4);
  expect(d.deleteVertexArray).toHaveBeenCalledTimes(2);
  expect(d.deleteTransformFeedback).toHaveBeenCalledTimes(2);
  expect(dispose).toHaveBeenCalledTimes(4);
  expect(() => sim.render(null)).toThrow("stopped");
});
test("blendUnsupported and allocation failures clean up without losing an existing swarm", () => {
  const { sim, device: d, gl } = setup();
  d.getExtension.mockReturnValueOnce(false);
  expect(() => probeSwarm(gl)).toThrow("EXT_float_blend");
  expect(d.getExtension).toHaveBeenCalledWith("EXT_float_blend");
  read.mockReturnValueOnce([1]);
  expect(() => probeSwarm(gl)).toThrow("R32F");
  expect(dispose).toHaveBeenCalledTimes(2);
  expect(d.disable).toHaveBeenCalledWith(6);
  for (const key of Object.keys(grid))
    for (const v of [0, -1, 0.5, 2049])
      expect(() => sim.init(gl, { ...grid, [key]: v }, 1)).toThrow(
        "dimensions",
      );
  sim.init(gl, grid, 1);
  sim.resize({ ...grid, simN: 2048 });
  d.deleteBuffer.mockClear();
  const old = sim.positions;
  for (const fn of [
    d.createTransformFeedback,
    d.createVertexArray,
    d.createBuffer,
  ]) {
    fn.mockReturnValueOnce(null as never);
    expect(() => sim.init(gl, grid, 1)).toThrow("allocation");
  }
  d.createBuffer.mockReturnValueOnce({}).mockReturnValueOnce(null as never);
  expect(() => sim.init(gl, grid, 1)).toThrow("allocation");
  d.getError.mockReturnValueOnce(1);
  expect(() => sim.init(gl, grid, 1)).toThrow("allocation");
  expect(d.deleteBuffer).toHaveBeenCalledTimes(10);
  expect(sim.positions).toBe(old);
  d.getError.mockReturnValueOnce(1);
  expect(() =>
    sim.step(0, { ...input, params: { ...params, count: 1000001 } }),
  ).toThrow("increase");
  d.getError.mockReturnValueOnce(1);
  expect(() => sim.step(0, input)).toThrow("graphics");
  d.isContextLost.mockReturnValueOnce(true);
  expect(() => sim.step(0, input)).toThrow("graphics");
  sim.dispose();
});
test("countBudget and agentSettings reject invalid edits before dispatch and import", () => {
  const { sim, gl, device } = setup();
  sim.init(gl, grid, 1);
  for (const { key, min, max } of swarm) {
    for (const value of [min, max]) checkSwarm({ ...params, [key]: value });
    for (const value of [min - 1, max + 1, NaN, Infinity, "0"]) {
      expect(() => checkSwarm({ ...params, [key]: value })).toThrow(key);
    }
  }
  for (const count of [0, 0.5, 1.5, 2000001, NaN])
    expect(() =>
      sim.step(0, { ...input, params: { ...params, count } }),
    ).toThrow("count");
  expect(device.drawArrays).toHaveBeenCalledTimes(1);
  const r = { ...clip(), schemaVersion: 3, mode: "physarum", params };
  expect(() => validated({ ...r, schemaVersion: 2 })).toThrow("schemaVersion");
  expect(() => validated({ ...r, params: clip().params })).toThrow(
    "initial.params",
  );
  expect(() => validated({ ...clip(), params })).toThrow("initial.params");
  expect(() =>
    validated({ ...r, params: { ...params, count: 2000001 } }),
  ).toThrow("count");
  for (const [key, value] of [
    ["count", 1.1],
    ["feed", 0.5],
    ["distance", 65],
    ["stepSize", 9],
    ["count", "2"],
  ]) {
    expect(() =>
      validated({
        ...r,
        events: [
          { kind: "setting", key, value, tick: 0, tSec: 0, sequence: 0 },
        ],
      }),
    ).toThrow(String(key));
  }
  sim.dispose();
});
test("agentSettings restores all edits and scales only cell units during replay", async () => {
  const { gl } = setup();
  const app = new FluidApp(new ModeHost(createRegistry(), gl, grid));
  app.select("physarum", 42);
  expect(app.settings).toEqual(params);
  app.record(640, 480, 30);
  app.frame(0);
  app.frame(17);
  expect(() => app.parameter("count", 2.5)).toThrow("count");
  const edits = {
    count: 7,
    sensorAngle: 45,
    distance: 64,
    turnAngle: 15,
    stepSize: 8,
    deposit: 1,
    diffuse: 0.2,
    decay: 0.7,
  };
  for (const [key, value] of Object.entries(edits)) app.parameter(key, value);
  app.frame(34);
  const r = validated(app.recorder.stop());
  expect(r.schemaVersion).toBe(3);
  expect(r.events).toHaveLength(8);
  expect(deserialize(serialize(r))).toEqual(r);
  const opts = {
    gridScale: 2,
    canvasScale: 1,
    tickRate: 60,
    output: "preview" as const,
  };
  const live = { ...grid, physarum: true };
  expect(plan(r, opts, 2048, live).bytes).toBe(
    12 * (512 ** 2 + 1024 ** 2) + 96000000 + 32 * 640 * 480,
  );
  const step = vi.fn();
  await new OfflineRenderer(2048, live).render(
    {
      supports: (id) => id === "physarum",
      create: () => ({ step, dispose() {} }),
    },
    r,
    opts,
    async () => ({ async write() {}, async finish() {}, async abort() {} }),
    new AbortController().signal,
  );
  expect(step.mock.calls).toEqual([
    [[], { ...params, distance: 18, stepSize: 2 }, 1 / 60],
    [[], { ...edits, distance: 128, stepSize: 16 }, 1 / 60],
  ]);
  app.host.step(0, [], step.mock.calls[1]?.[1]);
  app.stop(35);
});
