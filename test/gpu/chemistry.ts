// Run real shader passes and inspect independent concentration readbacks.
import { FluidApp } from "../../src/app/FluidApp";
import { ModeHost } from "../../src/app/ModeHost";
import { Resources, read } from "../../src/gpu/gl";
import { program } from "../../src/gpu/programs";
import update from "../../src/gpu/shaders/grayscott.glsl?raw";
import { playbackFactory } from "../../src/record/fluid";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { deserialize, serialize, validated } from "../../src/record/serialize";
import { chemicalDefaults, presets } from "../../src/sim/modes/chemistry";
import { GrayScottSimulation } from "../../src/sim/modes/GrayScottSimulation";
import { createRegistry } from "../../src/sim/registry";
import type { ControlSample } from "../../src/tracking/InputPipeline";
import { watchResources } from "./operators";

function setup(n: number) {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false });
  if (!gl) throw new Error("No WebGL2");
  const sim = new GrayScottSimulation();
  const grid = { simN: n, canvasW: n, canvasH: n };
  sim.init(gl, grid);
  return { gl, sim, grid };
}
export function regimes() {
  const { gl, sim, grid } = setup(64);
  try {
    return presets.map(({ name, feed, kill }) => {
      sim.resize(grid);
      const params = { ...chemicalDefaults, feed, kill };
      for (let i = 0; i < 2500; i++)
        sim.step(1 / 60, { controls: [], latest: null, params });
      const values = read(gl, sim.field);
      const bins: number[] = Array(16).fill(0);
      for (let i = 1; i < values.length; i += 4) {
        const bin = Math.min(15, Math.floor(Number(values[i]) * 32));
        bins[bin] = (bins[bin] ?? 0) + 1;
      }
      return { name, bins };
    });
  } finally {
    sim.dispose();
  }
}

export function chemicalParity() {
  const { gl, sim } = setup(5);
  const pool = new Resources(gl);
  try {
    const target = pool.target(5, gl.RG16F);
    const advance = program(pool, "chemical parity", update);
    const before = read(gl, sim.field);
    advance(target, sim.field, undefined, { rates: [0.16, 0.08, 0.037, 0.06] });
    return { before: Array.from(before), after: Array.from(read(gl, target)) };
  } finally {
    pool.dispose();
    sim.dispose();
  }
}

export function seedProbe() {
  const { gl, sim, grid } = setup(64);
  const params = chemicalDefaults;
  const sites = [8, 20, 50];
  const controls: ControlSample[] = sites.map((x) => ({
    tSec: 0,
    active: true,
    strokeStart: true,
    gridPos: { x: x + 0.5, y: 8.5 },
    gridVel: { x: 0, y: 0 },
  }));
  const concentrations = () => {
    const data = read(gl, sim.field);
    return sites.map((x) => data[(8 * 64 + x) * 4 + 1]);
  };
  try {
    sim.render(null);
    const pixel = (x: number, y: number) => {
      const rgba = new Uint8Array(4);
      gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, rgba);
      return Array.from(rgba);
    };
    const center = pixel(32, 32),
      background = pixel(0, 0);
    sim.step(1 / 60, { params, controls: [], latest: null });
    const idle = read(gl, sim.field);
    sim.resize(grid);
    sim.step(1 / 60, {
      params,
      controls: controls.map((c) => ({ ...c, active: false })),
      latest: controls[0] ?? null,
    });
    const unchanged = read(gl, sim.field).every((v, i) => v === idle[i]);
    sim.step(1 / 60, { params, controls, latest: null });
    const seeded = concentrations();
    sim.step(1 / 60, { params, controls: [], latest: controls[2] ?? null });
    const later = concentrations();
    gl.bindTexture(gl.TEXTURE_2D, sim.field.texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      63,
      63,
      1,
      1,
      gl.RG,
      gl.FLOAT,
      new Float32Array([1, 6]),
    );
    let error = "",
      stopped = false;
    try {
      sim.step(1 / 60, { params, controls: [], latest: null });
    } catch (e) {
      error = String(e);
    }
    try {
      sim.render(null);
    } catch {
      stopped = true;
    }
    return { center, background, unchanged, seeded, later, error, stopped };
  } finally {
    sim.dispose();
  }
}

export async function modeLifecycle(
  mode: "physarum" | "grayscott" | "lsystem",
) {
  const grid = { simN: 64, canvasW: 64, canvasH: 64 };
  const registry = createRegistry();
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) throw new Error("No WebGL2");
  const resources = watchResources(gl);
  const buffers: WebGLBuffer[] = [],
    feedback: WebGLTransformFeedback[] = [],
    arrays: WebGLVertexArrayObject[] = [];
  const buffer = gl.createBuffer.bind(gl),
    tf = gl.createTransformFeedback.bind(gl),
    vao = gl.createVertexArray.bind(gl);
  gl.createBuffer = () => {
    const b = buffer();
    buffers.push(b);
    return b;
  };
  gl.createTransformFeedback = () => {
    const f = tf();
    feedback.push(f);
    return f;
  };
  gl.createVertexArray = () => {
    const a = vao();
    arrays.push(a);
    return a;
  };
  const counts = () =>
    mode !== "grayscott"
      ? [
          ...resources(),
          buffers.filter((b) => gl.isBuffer(b)).length,
          feedback.filter((f) => gl.isTransformFeedback(f)).length,
          arrays.filter((a) => gl.isVertexArray(a)).length,
        ]
      : resources();
  const host = new ModeHost(registry, gl, grid);
  const app = new FluidApp(host);
  const frame = () => {
    const pixels = new Uint8Array(64 * 64 * 4);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.readPixels(0, 0, 64, 64, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    return { pixels, resources: counts() };
  };
  app.select("fluid", 0);
  app.record(64, 64, 30);
  app.frame(0);
  app.frame(17);
  const live = [frame()];
  app.select(mode, 1);
  app.source(18, "camera");
  const marks = Array.from({ length: 21 }, () => ({ x: 0.25, y: 0.25, z: 0 }));
  app.hand({
    timestampMs: 21,
    mirrored: false,
    stalled: false,
    hands: [{ id: 1, landmarks: marks }],
  });
  app.frame(34);
  live.push(frame());
  if (mode === "lsystem") {
    marks[4] = { x: 0.95, y: 0.25, z: 0 };
    app.hand({
      timestampMs: 38,
      mirrored: false,
      stalled: false,
      hands: [{ id: 1, landmarks: marks }],
    });
    app.frame(51);
    live.push(frame());
    app.parameter("minAngle", 30);
    app.parameter("maxDepth", 7);
  } else if (mode === "physarum") {
    app.parameter("count", 16384);
    app.parameter("distance", 5);
  } else {
    app.parameter("feed", 0.03);
    app.parameter("kill", 0.062);
  }
  const offset = mode === "lsystem" ? 17 : 0;
  app.frame(51 + offset);
  live.push(frame());
  app.select("fluid", 2);
  app.frame(67 + offset);
  live.push(frame());
  const saved = deserialize(serialize(validated(app.recorder.stop())));
  app.stop(68 + offset);
  const before = counts();
  const controller = new AbortController();
  const matches: boolean[] = [];
  await new OfflineRenderer(2048, grid).render(
    playbackFactory(registry, canvas, controller),
    saved,
    { output: "preview", tickRate: 60, gridScale: 1, canvasScale: 1 },
    async () => ({
      async write(i) {
        const current = frame();
        matches.push(
          current.pixels.every((v, j) => v === live[i]?.pixels[j]) &&
            current.resources.every((v, j) => v === live[i]?.resources[j]),
        );
      },
      async finish() {},
      async abort() {},
    }),
    controller.signal,
  );
  if (
    mode === "lsystem" &&
    !live[1]?.pixels.some((v, i) => v !== live[2]?.pixels[i])
  )
    throw new Error("Gesture did not change the plant");
  if (
    mode === "lsystem" &&
    !live[2]?.pixels.some((v, i) => v !== live[3]?.pixels[i])
  )
    throw new Error("Settings did not change the plant");
  return {
    version: saved.schemaVersion,
    events: saved.events.map((e) => e.kind),
    matches,
    before,
    after: counts(),
    live: live.map((s) => s.resources),
  };
}
