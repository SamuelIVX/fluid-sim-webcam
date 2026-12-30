// biome-ignore-all lint/style/noNonNullAssertion: field indices are bounded by the allocated target dimensions.
// Isolated projection, manual filtering, lifecycle and storage checks.
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { diffuse, divergence } from "../../src/cpu/solver";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { read } from "../../src/gpu/gl";

const config = { simN: 128, canvasW: 128, canvasH: 128 };
const impulse = {
  gridX: 64,
  gridY: 64,
  dx: 1,
  dy: 0,
  radius: 1,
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

export function failedInit(mode: "fallback" | "unsupported" | "compile") {
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2")!;
  const status = gl.checkFramebufferStatus.bind(gl);
  let probes = 0,
    warnings = 0;
  const warn = console.warn;
  console.warn = () => warnings++;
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
    leaked:
      textures.some((t) => gl.isTexture(t)) ||
      buffers.some((b) => gl.isFramebuffer(b)) ||
      programs.some((p) => gl.isProgram(p)),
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
  solver.step(parity.dt, [impulse], parity);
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
    fresh.draws.advect !== old.draws.advect &&
    fresh.velocity.read.texture !== old.velocity.read.texture;
  solver.step(parity.dt, [], parity);
  const blank = read(gl, fresh.dye.read).every(
    (x, i) => i % 4 !== 0 || x === 0,
  );
  solver.dispose();
  return { events, reset, stopped, blank };
}
