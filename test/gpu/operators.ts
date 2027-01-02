// biome-ignore-all lint/style/noNonNullAssertion: field indices are bounded by the allocated target dimensions.
// Isolated projection, manual filtering, lifecycle and storage checks.

import { FluidApp } from "../../src/app/FluidApp";
import { ModeHost } from "../../src/app/ModeHost";
import { Metrics } from "../../src/app/performance";
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import {
  computeCurl,
  confine,
  diffuse,
  divergence,
  setBnd,
  step,
} from "../../src/cpu/solver";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { Resources, read } from "../../src/gpu/gl";
import { program } from "../../src/gpu/programs";
import advection from "../../src/gpu/shaders/advect.glsl?raw";
import { createRegistry } from "../../src/sim/registry";
import { samples, size } from "../cpu/corners";
import { fluidHost } from "../sim/fluidHost";
import { upload } from "./fixtures";

const config = { simN: 128, canvasW: 128, canvasH: 128 };
const impulse = {
  gridX: 64,
  gridY: 64,
  dx: 1,
  dy: 0,
  radius: 0.05,
  color: [1, 1, 1],
} as const;
export function operators() {
  const s = new GpuFluidSolver(document.createElement("canvas"), config);
  const gl = s.gl;
  try {
    const { velocity, div, draws, dye } = s.buffers;
    const g = makeGrid();
    g.u[g.index(65, 65)] = 1;
    divergence(g, g.u, g.v, g.div);
    s.splat("velocity", impulse);
    draws.divergence(div, velocity.read);
    const data = read(gl, div);
    let error = 0;
    for (let i = 0; i < 128 * 128; i++)
      error = Math.max(
        error,
        Math.abs(
          data[4 * i]! -
            g.div[g.index(1 + (i % 128), 1 + Math.floor(i / 128))]!,
        ),
      );
    const peak = () =>
      read(gl, div).reduce(
        (a, x, i) => (i % 4 ? a : Math.max(a, Math.abs(x))),
        0,
      );
    s.splat("velocity", { ...impulse, dx: -1 });
    s.splat("velocity", { ...impulse, dx: 0.0025 });
    s.project(40);
    const before = peak();
    draws.divergence(div, velocity.read);
    const after = peak();
    const rate = 60 / 128 ** 2;
    g.dye[g.index(65, 65)] = 1;
    diffuse(g, "scalar", g.dye0, g.dye, rate, parity);
    s.splat("dye", impulse);
    s.diffuse("dye", 1, 30);
    const spread = read(gl, dye.read);
    let diffusionError = 0;
    for (let i = 0; i < 128 * 128; i++)
      diffusionError = Math.max(
        diffusionError,
        Math.abs(
          spread[4 * i]! -
            g.dye0[g.index(1 + (i % 128), 1 + Math.floor(i / 128))]!,
        ),
      );
    let feedback = false;
    try {
      draws.pressure(div, velocity.read, div);
    } catch (e) {
      feedback = String(e).includes("feedback");
    }
    s.captureFields();
    s.step(parity.dt, [impulse], parity);
    const fields = s.takeFields()!;
    const saved = structuredClone(fields);
    s.step(parity.dt, [impulse], parity);
    const retained = Object.values(fields).every(
      (f) =>
        typeof f === "number" ||
        (f.length === 128 * 128 &&
          f.every(Number.isFinite) &&
          f.some((x: number) => x !== 0)),
    );
    const unchanged = JSON.stringify(fields) === JSON.stringify(saved);
    return {
      error,
      diffusionError,
      before,
      after,
      feedback,
      retained,
      unchanged,
      tick: fields.tick,
      consumed: s.takeFields() === undefined,
    };
  } finally {
    s.dispose();
  }
}

export function display() {
  const s = new GpuFluidSolver(document.createElement("canvas"), {
    simN: 256,
    canvasW: 256,
    canvasH: 256,
  });
  try {
    const gl = s.gl;
    const colors = [0, 0.25, 0.5, 1];
    for (const [k, x] of colors.entries())
      s.splat("dye", {
        ...impulse,
        gridX: 127 + (k % 2),
        gridY: 127 + Math.floor(k / 2),
        color: [x, x, x],
      });
    s.resize({ simN: 256, canvasW: 1920, canvasH: 1080 });
    s.render();
    const errors = [];
    for (const x of [957, 959, 962])
      for (const y of [538, 540, 541]) {
        const pixel = new Uint8Array(4);
        gl.readPixels(x, y, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        const u = ((x + 0.5) * 256) / 1920 - 127.5,
          v = ((y + 0.5) * 256) / 1080 - 127.5;
        const expected = (1 - v) * u * 0.25 + v * ((1 - u) * 0.5 + u);
        errors.push(Math.abs(pixel[0]! / 255 - expected));
        if (pixel[0] !== pixel[1] || pixel[1] !== pixel[2])
          throw new Error("Expected grayscale");
      }
    return Math.max(...errors);
  } finally {
    s.dispose();
  }
}

export function watchResources(gl: WebGL2RenderingContext) {
  const textures: WebGLTexture[] = [],
    buffers: WebGLFramebuffer[] = [],
    programs: WebGLProgram[] = [];
  const tex = gl.createTexture.bind(gl),
    fb = gl.createFramebuffer.bind(gl),
    prog = gl.createProgram.bind(gl);
  gl.createTexture = () => {
    const t = tex();
    textures.push(t);
    return t;
  };
  gl.createFramebuffer = () => {
    const b = fb();
    buffers.push(b);
    return b;
  };
  gl.createProgram = () => {
    const p = prog();
    programs.push(p);
    return p;
  };
  return () => [
    textures.filter((t) => gl.isTexture(t)).length,
    buffers.filter((b) => gl.isFramebuffer(b)).length,
    programs.filter((p) => gl.isProgram(p)).length,
  ];
}

export function switchResources() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2")!;
  const counts = watchResources(gl);
  const host = new ModeHost(createRegistry(), gl, config);
  const snapshots: number[][] = [];
  try {
    for (let i = 0; i < 4; i++) {
      host.select("fluid", i);
      host.intro();
      host.render();
      snapshots.push(counts());
    }
    const mode = host.mode;
    host.resize({ simN: 64, canvasW: 80, canvasH: 40 });
    if (mode !== host.mode || canvas.width !== 80 || canvas.height !== 40)
      throw new Error("Resize replaced the mode or ignored the dimensions");
    snapshots.push(counts());
  } finally {
    host.stop();
  }
  return { snapshots, remaining: counts() };
}

export function failedInit(mode: "fallback" | "unsupported" | "compile") {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2")!;
  const status = gl.checkFramebufferStatus.bind(gl);
  let probes = 0,
    warnings = 0;
  const warn = console.warn;
  console.warn = () => warnings++;
  const counts = watchResources(gl);
  gl.checkFramebufferStatus = (target) => {
    probes++;
    if (mode === "unsupported" || (mode === "fallback" && probes === 6))
      return gl.FRAMEBUFFER_UNSUPPORTED;
    return status(target);
  };
  if (mode === "compile") {
    const shaderSource = gl.shaderSource.bind(gl);
    gl.shaderSource = (shader, code) =>
      shaderSource(
        shader,
        code.includes("uniform float decay") ? "broken shader" : code,
      );
  }
  let error = "",
    fallback = false;
  try {
    const solver = new GpuFluidSolver(canvas, config);
    fallback = solver.buffers.pressure.read.format === gl.R16F;
    solver.step(parity.dt, [impulse], parity);
    solver.dispose();
  } catch (e) {
    error = String(e);
  } finally {
    console.warn = warn;
  }
  return {
    warnings,
    error,
    fallback,
    leaked: counts().some((n) => n > 0),
  };
}

export async function restore() {
  const canvas = document.createElement("canvas");
  const events: string[] = [];
  const solver = new GpuFluidSolver(canvas, config, {
    status: (event) => events.push(event),
  });
  const gl = solver.gl;
  const ext = gl.getExtension("WEBGL_lose_context");
  if (!ext) throw new Error("No loss extension");
  const old = solver.buffers;
  solver.step(parity.dt, [impulse], { ...parity, vorticityStrength: 1 });
  const next = (event: string) =>
    new Promise((resolve) =>
      canvas.addEventListener(event, resolve, { once: true }),
    );
  const lost = next("webglcontextlost");
  ext.loseContext();
  await lost;
  let stopped = false;
  try {
    solver.render();
  } catch {
    stopped = true;
  }
  const restored = next("webglcontextrestored");
  await new Promise((resolve) => setTimeout(resolve, 100));
  ext.restoreContext();
  await restored;
  const fresh = solver.buffers;
  const reset =
    solver.tick === 0 &&
    old.curl !== undefined &&
    fresh.curl === undefined &&
    fresh.precise === undefined &&
    fresh.draws.advect !== old.draws.advect &&
    fresh.velocity.read.texture !== old.velocity.read.texture;
  solver.step(parity.dt, [], { ...parity, vorticityStrength: 1 });
  const blank = read(gl, fresh.dye.read).every(
    (x, i) => i % 4 !== 0 || x === 0,
  );
  solver.dispose();
  return { events, reset, stopped, blank };
}

// A unit radius hits the next pixel at exactly exp(-1).
export function ink() {
  const s = new GpuFluidSolver(document.createElement("canvas"), {
    simN: 200,
    canvasW: 257,
    canvasH: 257,
  });
  try {
    const gl = s.gl;
    const values = () => read(gl, s.buffers.dye.read);
    const center = (64 * 200 + 64) * 4;
    s.splat("dye", { ...impulse, radius: 1, color: [1, 0, 0] });
    const raw = values();
    s.step(parity.dt, [], parity);
    const decayed = values()[center];
    s.step(parity.dt, [], { ...parity, decay: 1 });
    const kept = values()[center];
    // Replace the test block to isolate display interpolation from the decay probe.
    gl.bindTexture(gl.TEXTURE_2D, s.buffers.dye.read.texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      99,
      99,
      2,
      2,
      gl.RGBA,
      gl.FLOAT,
      new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 1, 1, 0, 0]),
    );
    s.render();
    const pixel = new Uint8Array(4);
    gl.readPixels(128, 128, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
    return {
      peak: raw[center],
      edge: raw[center + 4],
      decayed,
      kept,
      pixel: [...pixel],
    };
  } finally {
    s.dispose();
  }
}

export function schedules() {
  function run(hz: number, metrics?: Metrics) {
    const solver = new GpuFluidSolver(document.createElement("canvas"), config);
    try {
      const app = new FluidApp(fluidHost(solver, 128));
      app.record(128, 128, 30);
      const gl = solver.gl;
      let draws = 0,
        reads = 0;
      const draw = gl.drawArrays.bind(gl),
        readPixels = gl.readPixels.bind(gl);
      gl.drawArrays = (...args) => {
        draws++;
        draw(...args);
      };
      gl.readPixels = new Proxy(readPixels, {
        apply(target, self, args) {
          reads++;
          return Reflect.apply(target, self, args);
        },
      });
      app.frame(0, metrics);
      app.source(0, "camera");
      for (const ms of [1, 1000 / 60, 27, 55, 77])
        app.hand({
          timestampMs: ms,
          stalled: false,
          mirrored: true,
          hands: [
            {
              id: 1,
              landmarks: Array(21).fill({ x: 0.2 + ms / 1000, y: 0.3, z: 0 }),
            },
          ],
        });
      for (let i = 1; i <= hz / 10; i++) app.frame((i * 1000) / hz, metrics);
      return {
        draws,
        reads,
        json: JSON.stringify(app.recorder.stop()),
        fields: [
          read(solver.gl, solver.buffers.dye.read),
          read(solver.gl, solver.buffers.velocity.read),
        ],
      };
    } finally {
      solver.dispose();
    }
  }
  const a = run(30),
    b = run(60),
    metrics = new Metrics(),
    c = run(60, metrics);
  return (
    metrics.summary().frameIntervals === 6 &&
    b.json === c.json &&
    b.draws === c.draws &&
    b.reads === c.reads &&
    a.fields.every(
      (field, i) =>
        field.some((x, j) => j % 4 < (i === 0 ? 3 : 2) && x !== 0) &&
        field.every(
          (x, j) =>
            Number.isFinite(x) &&
            x === b.fields[i]?.[j] &&
            x === c.fields[i]?.[j],
        ),
    )
  );
}

export function cornerProbe() {
  const gl = document.createElement("canvas").getContext("webgl2")!;
  const resources = new Resources(gl);
  try {
    const draw = program(resources, "advect", advection);
    return [gl.RGBA16F, gl.RGBA32F].map((format) => {
      const target = resources.pair(size, format),
        flow = resources.target(size, format);
      const rows = samples.map(({ x, y, dx, dy }) => {
        const k = 4 * (y * size + x);
        const data = new Float32Array(4 * size * size);
        data.set([dx, dy], k);
        upload(gl, flow, gl.RGBA, data);
        data.set([4, -2, 8], k);
        upload(gl, target.read, gl.RGBA, data);
        function sample(vectorField: boolean) {
          draw(target.write, target.read, flow, {
            dt: 1 / 60,
            decay: 1,
            vectorField,
          });
          return read(gl, target.write);
        }
        const velocity = sample(true);
        return {
          u: velocity[k]!,
          v: velocity[k + 1]!,
          scalar: sample(false)[k + 2]!,
        };
      });
      return { precision: format === gl.RGBA16F ? "f16" : "f32", rows };
    });
  } finally {
    resources.dispose();
  }
}

// Use exactly representable velocities for isolated comparisons, including wall cells.
export function isolatedConfinement(strength: number, half: boolean) {
  const s = new GpuFluidSolver(document.createElement("canvas"), config);
  const { gl } = s;
  const g = makeGrid();
  let curlError = 0,
    forceError = 0;
  try {
    if (half) s.buffers.curl = s.buffers.pool.target(128, gl.R16F);
    s.prepareVelocity(true);
    for (const mode of ["zero", "constant", "rigid", "positive", "negative"]) {
      const values = new Float32Array(2 * 128 ** 2);
      for (let j = 0; j < 128; j++)
        for (let i = 0; i < 128; i++) {
          const k = g.index(i + 1, j + 1),
            x = i - 64,
            y = j - 64;
          const a =
            mode === "rigid"
              ? 1 / 8
              : mode === "positive"
                ? Math.max(0, 16 - Math.abs(x) - Math.abs(y)) / 32
                : mode === "negative"
                  ? -Math.max(0, 16 - Math.abs(x) - Math.abs(y)) / 32
                  : 0;
          values[2 * (j * 128 + i)] = g.u[k] = mode === "constant" ? 3 : -y * a;
          values[2 * (j * 128 + i) + 1] = g.v[k] =
            mode === "constant" ? -2 : x * a;
        }
      setBnd(g, "u", g.u);
      setBnd(g, "v", g.v);
      upload(gl, s.buffers.velocity.read, gl.RG, values);
      confine(g, parity.dt * strength);
      s.confine(parity.dt * strength);
      const velocity = read(gl, s.buffers.velocity.read),
        curl = read(gl, s.buffers.curl!);
      for (const [reference, actual, component] of [
        [g.curl!, curl, 0],
        [g.u, velocity, 0],
        [g.v, velocity, 1],
      ] as const) {
        let peak = 1,
          err = 0;
        for (let i = 0; i < 128 ** 2; i++) {
          const ref =
            reference[g.index((i % 128) + 1, Math.floor(i / 128) + 1)]!;
          peak = Math.max(peak, Math.abs(ref));
          err = Math.max(err, Math.abs(ref - actual[i * 4 + component]!));
        }
        if (reference === g.curl) curlError = Math.max(curlError, err / peak);
        else forceError = Math.max(forceError, err / peak);
      }
    }
    return { curlError, forceError };
  } finally {
    s.dispose();
  }
}

export function vortexRetention(vorticityStrength: number, half = false) {
  const s = new GpuFluidSolver(document.createElement("canvas"), config);
  const g = makeGrid(),
    gpu = makeGrid();
  const params = { ...parity, vorticityStrength };
  const data = new Float32Array(2 * 128 ** 2);
  const cpuEnergy: number[] = [],
    gpuEnergy: number[] = [];
  function energy(grid: typeof g) {
    const curl = computeCurl(grid);
    let sum = 0;
    for (let j = 2; j < 128; j++)
      for (let i = 2; i < 128; i++) sum += curl[grid.index(i, j)]! ** 2;
    return sum / 126 ** 2;
  }
  try {
    if (half && vorticityStrength)
      s.buffers.curl = s.buffers.pool.target(128, s.gl.R16F);
    for (let j = 0; j < 128; j++)
      for (let i = 0; i < 128; i++) {
        const x = i - 63.5,
          y = j - 63.5,
          a = Math.exp(-(x * x + y * y) / 288),
          k = g.index(i + 1, j + 1);
        data[2 * (j * 128 + i)] = g.u[k] = -y * a;
        data[2 * (j * 128 + i) + 1] = g.v[k] = x * a;
      }
    upload(s.gl, s.buffers.velocity.read, s.gl.RG, data);
    for (let tick = 0; tick <= 120; tick++) {
      if (tick) {
        step(g, params);
        s.step(parity.dt, [], params);
      }
      const flow = read(s.gl, s.buffers.velocity.read);
      if (
        !flow.every(Number.isFinite) ||
        !g.u.every(Number.isFinite) ||
        !g.v.every(Number.isFinite)
      )
        throw new Error("Nonfinite vortex");
      if (tick % 60 === 0) {
        for (let i = 0; i < 128 ** 2; i++) {
          const k = g.index((i % 128) + 1, Math.floor(i / 128) + 1);
          gpu.u[k] = flow[i * 4]!;
          gpu.v[k] = flow[i * 4 + 1]!;
        }
        cpuEnergy.push(energy(g));
        gpuEnergy.push(energy(gpu));
      }
    }
    if (![...cpuEnergy, ...gpuEnergy].every(Number.isFinite))
      throw new Error("Nonfinite vortex energy");
    return { cpuEnergy, gpuEnergy };
  } finally {
    s.dispose();
  }
}

export function curlLifetime() {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2")!;
  const counts = watchResources(gl);
  const s = new GpuFluidSolver(canvas, config);
  const status = gl.checkFramebufferStatus.bind(gl);
  const params = { ...parity, vorticityStrength: 1 };
  try {
    s.step(parity.dt, [impulse], parity);
    const before = counts();
    const original = read(gl, s.buffers.velocity.read);
    gl.checkFramebufferStatus = () => gl.FRAMEBUFFER_UNSUPPORTED;
    let rejected = false;
    try {
      s.step(parity.dt, [impulse], params);
    } catch {
      rejected = true;
    }
    if (
      !rejected ||
      s.tick !== 1 ||
      !read(gl, s.buffers.velocity.read).every((x, i) => x === original[i])
    )
      throw new Error("Changed field on failed allocation");
    let allocated = 0;
    gl.checkFramebufferStatus = (t) =>
      ++allocated > 2 ? gl.FRAMEBUFFER_UNSUPPORTED : status(t);
    rejected = false;
    try {
      s.step(parity.dt, [], params);
    } catch {
      rejected = true;
    }
    if (!rejected || s.tick !== 1) throw new Error("Dropped force");
    gl.checkFramebufferStatus = (t) =>
      ++allocated === 5 ? gl.FRAMEBUFFER_UNSUPPORTED : status(t);
    s.step(parity.dt, [], params);
    const fallback = s.buffers.curl?.format === gl.R16F;
    gl.checkFramebufferStatus = status;
    const active = counts();
    s.step(parity.dt, [], parity);
    s.step(parity.dt, [], params);
    const reused = counts();
    s.resize({ ...config, simN: 64 });
    const resized = counts();
    s.step(parity.dt, [], params);
    const full = s.buffers.curl?.format === gl.R32F;
    s.dispose();
    return {
      before,
      active,
      reused,
      resized,
      fallback,
      full,
      remaining: counts(),
    };
  } finally {
    gl.checkFramebufferStatus = status;
    s.dispose();
  }
}
