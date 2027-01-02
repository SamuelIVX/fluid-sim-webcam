// biome-ignore-all lint/style/noNonNullAssertion: field indices are bounded by the allocated target dimensions.
// Run the same isolated inputs on the actual WebGL backend and the CPU oracle.
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { advect, step } from "../../src/cpu/solver";
import { GpuFluidSolver, type Splat } from "../../src/gpu/GpuFluidSolver";
import { type Fbo, type GL, Resources, read } from "../../src/gpu/gl";
import { program } from "../../src/gpu/programs";
import advection from "../../src/gpu/shaders/advect.glsl?raw";
import { assertParity, verifyFields } from "./contract";

export function upload(
  gl: GL,
  target: Fbo,
  format: number,
  data: Float32Array,
) {
  gl.bindTexture(gl.TEXTURE_2D, target.texture);
  gl.texSubImage2D(
    gl.TEXTURE_2D,
    0,
    0,
    0,
    target.size,
    target.size,
    format,
    gl.FLOAT,
    data,
  );
}
export function advectionProbe() {
  const gl = document.createElement("canvas").getContext("webgl2")!;
  const resources = new Resources(gl);
  try {
    const draw = program(resources, "advect", advection);
    const g = makeGrid();
    const k = 64 * 128 + 64;
    g.dye[g.index(65, 65)] = 1;
    const errors = [];
    for (const [rgba, rg] of [
      [gl.RGBA16F, gl.RG16F],
      [gl.RGBA32F, gl.RG32F],
    ] as const) {
      const dye = resources.pair(128, rgba),
        flow = resources.target(128, rg);
      const data = new Float32Array(128 * 128 * 4);
      data[k * 4] = 1;
      upload(gl, dye.read, gl.RGBA, data);
      for (const speed of [1, 30, 60]) {
        g.u.fill(speed);
        advect(g, "scalar", g.dye0, g.dye, g.u, g.v, parity.dt);
        upload(
          gl,
          flow,
          gl.RG,
          new Float32Array(128 * 128 * 2).map((_, i) => (i % 2 ? 0 : speed)),
        );
        draw(dye.write, dye.read, flow, {
          dt: parity.dt,
          decay: 1,
          vectorField: false,
        });
        const result = read(gl, dye.write);
        let max = 0;
        for (let i = 0; i < 128 * 128; i++)
          max = Math.max(
            max,
            Math.abs(
              result[4 * i]! -
                g.dye0[g.index((i % 128) + 1, Math.floor(i / 128) + 1)]!,
            ),
          );
        errors.push({ rgba, speed, max });
      }
    }
    return errors;
  } finally {
    resources.dispose();
  }
}

const config = (simN = 128) => ({ simN, canvasW: simN, canvasH: simN });
const impulse = (
  gridX: number,
  gridY: number,
  dx: number,
  dy: number,
): Splat => ({ gridX, gridY, dx, dy, radius: 0.05, color: [1, 1, 1] });
function info(s: GpuFluidSolver) {
  const gl = s.gl;
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  return {
    renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
    storage: [
      s.buffers.velocity.read.format === gl.RG32F ? "RG32F" : "RG16F",
      "RGBA16F",
      "R16F",
      s.buffers.pressure.read.format === gl.R32F ? "R32F" : "R16F",
    ],
  };
}
export function trajectory(vorticityStrength = 0, half = false) {
  const trace: string[] = [];
  const pixels = new Float32Array(128 * 128 * 4);
  const s = new GpuFluidSolver(document.createElement("canvas"), config(), {
    drawn: (name, target) => {
      // Check each pass before ping-pong reuse can overwrite a bad result.
      const gl = s.gl;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, target.buffer);
      gl.readPixels(0, 0, target.size, target.size, gl.RGBA, gl.FLOAT, pixels);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error(`tick ${s.tick + 1} ${name} readback failed`);
      for (let i = 0; i < pixels.length; i++) {
        if (!Number.isFinite(pixels[i]))
          throw new Error(
            `tick ${s.tick + 1} ${name} nonfinite at draw ${trace.length + 1}, component ${i}`,
          );
      }
      trace.push(name);
    },
  });
  const g = makeGrid();
  const gpuParams = { ...parity, vorticityStrength };
  try {
    if (half && vorticityStrength)
      s.buffers.curl = s.buffers.pool.target(128, s.gl.R16F);
    for (let k = 0; k < 60; k++) {
      const inputs = k < 30 ? [impulse(32 + k, 64, 1, 0.5)] : [];
      for (const input of inputs) {
        const i = g.index(1 + input.gridX, 1 + input.gridY);
        g.du[i] = input.dx;
        g.dv[i] = input.dy;
        g.ink[i] = 1;
      }
      step(g, gpuParams);
      trace.length = 0;
      s.step(gpuParams.dt, inputs, gpuParams);
      assertParity(
        s.buffers.velocity.read.size,
        gpuParams,
        trace,
        inputs.length > 0,
      );
    }
    const v = read(s.gl, s.buffers.velocity.read);
    let error = 0,
      total = 0;
    for (let i = 0; i < 128 * 128; i++) {
      const k = g.index((i % 128) + 1, Math.floor(i / 128) + 1);
      error += Math.hypot(g.u[k]! - v[i * 4]!, g.v[k]! - v[i * 4 + 1]!);
      total += Math.hypot(g.u[k]!, g.v[k]!);
    }
    return { ...info(s), error: error / Math.max(1e-12, total) };
  } finally {
    s.dispose();
  }
}

export async function budget(settings = parity) {
  const s = new GpuFluidSolver(document.createElement("canvas"), {
    simN: 512,
    canvasW: 1920,
    canvasH: 1080,
  });
  try {
    const gl = s.gl;
    const times: number[] = [];
    const pixel = new Uint8Array(4);
    for (let i = 0; i < 330; i++) {
      if (i % 10 === 0) await new Promise((resolve) => setTimeout(resolve, 0));
      const start = performance.now();
      s.step(settings.dt, [impulse(i + 64, 256, 1, 0.5)], settings);
      s.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (i >= 30) times.push(performance.now() - start);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error("Frame failed");
    }
    verifyFields(gl, {
      dye: s.buffers.dye.read,
      velocity: s.buffers.velocity.read,
    });
    const samplesUs = times.map((ms) => Math.round(ms * 1000));
    times.sort((a, b) => a - b);
    return {
      ...info(s),
      settings,
      samplesUs,
      frames: times.length,
      median: (times[149]! + times[150]!) / 2,
    };
  } finally {
    s.dispose();
  }
}

// Tile one tick of intermediate fields for a single synchronous readback.
// Float-to-float blits preserve all half-float values, including invalid ones.
export async function soak(initialImpulse = 64, vorticityStrength = 0) {
  const n = 64,
    side = 9 * n;
  const stages: string[] = [];
  let atlas: Fbo;
  const s = new GpuFluidSolver(document.createElement("canvas"), config(n), {
    drawn(stage, f) {
      const k = stages.length,
        x = (k % 9) * n,
        y = Math.floor(k / 9) * n;
      gl.bindFramebuffer(gl.READ_FRAMEBUFFER, f.buffer);
      gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, atlas.buffer);
      gl.blitFramebuffer(
        0,
        0,
        n,
        n,
        x,
        y,
        x + n,
        y + n,
        gl.COLOR_BUFFER_BIT,
        gl.NEAREST,
      );
      stages.push(stage);
    },
  });
  const gl = s.gl;
  const params = { ...parity, decay: 0.98, vorticityStrength };
  const cycles = [];
  try {
    atlas = s.buffers.pool.target(side, gl.RGBA32F);
    const pixels = new Float32Array(side * side * 4);
    for (let cycle = 0; cycle < 10; cycle++) {
      const peak = { speed: 0, pressure: 0, divergence: 0, totalDye: 0 };
      for (let t = 0; t < 1000; t++) {
        if (t % 100 === 0)
          await new Promise((resolve) => setTimeout(resolve, 0));
        stages.length = 0;
        s.step(
          params.dt,
          t < 800
            ? [
                impulse(
                  t < 400 ? 0 : 63,
                  t >= 200 && t < 600 ? 63 : 0,
                  t < 400 ? initialImpulse : -initialImpulse,
                  0,
                ),
              ]
            : [],
          params,
        );
        if (stages.length !== (t < 800 ? 68 : 66) + (vorticityStrength ? 2 : 0))
          throw new Error(`Missing intermediate draw at tick ${s.tick}`);
        gl.bindFramebuffer(gl.FRAMEBUFFER, atlas.buffer);
        gl.readPixels(0, 0, side, side, gl.RGBA, gl.FLOAT, pixels);
        if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
          throw new Error(`Soak read failed at ${s.tick}`);
        for (const [k, stage] of stages.entries()) {
          const dye = stage.startsWith("dye"),
            velocity =
              stage.startsWith("velocity") ||
              stage === "gradient" ||
              stage === "confinement";
          const start = ((k % 9) * n + Math.floor(k / 9) * n * side) * 4;
          let total = 0,
            max = 0;
          for (let y = 0; y < n; y++)
            for (
              let i = start + y * side * 4;
              i < start + y * side * 4 + n * 4;
              i += 4
            ) {
              const a = pixels[i]!,
                b = pixels[i + 1]!,
                c = pixels[i + 2]!;
              if (
                !(
                  Math.abs(a) < 65504 &&
                  Math.abs(b) < 65504 &&
                  Math.abs(c) < 65504
                ) ||
                (dye && !(Math.min(a, b, c) >= 0 && Math.max(a, b, c) <= 52))
              )
                throw new Error(
                  `tick ${s.tick} draw ${k} ${stage} invalid ${a},${b},${c}`,
                );
              max = Math.max(max, velocity ? a * a + b * b : Math.abs(a));
              total += a;
            }
          if (velocity) peak.speed = Math.max(peak.speed, Math.sqrt(max));
          if (stage === "pressure")
            peak.pressure = Math.max(peak.pressure, max);
          if (stage === "divergence")
            peak.divergence = Math.max(peak.divergence, max);
          if (stage === "dye advection")
            peak.totalDye = Math.max(peak.totalDye, total);
        }
      }
      cycles.push(peak);
      console.log("cycle", cycle + 1, JSON.stringify(peak));
    }
    return { ...info(s), cycles, ticks: s.tick };
  } finally {
    s.dispose();
  }
}
