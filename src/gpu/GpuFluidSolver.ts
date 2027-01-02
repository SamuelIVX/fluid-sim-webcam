// biome-ignore-all lint/style/noNonNullAssertion: field indices are bounded by the allocated target dimensions.
// WebGL2 state belongs to one dedicated canvas. Rebuild from zero on restoration.
import { GraphicsUnavailable } from "../capabilities";
import type { SolverParams } from "../common/params";
import { type Fbo, type GL, Resources, read } from "./gl";
import { program } from "./programs";
import advect from "./shaders/advect.glsl?raw";
import confinement from "./shaders/confinement.glsl?raw";
import curlShader from "./shaders/curl.glsl?raw";
import diffuse from "./shaders/diffuse.glsl?raw";
import display from "./shaders/display.glsl?raw";
import divergence from "./shaders/divergence.glsl?raw";
import gradient from "./shaders/gradientSubtract.glsl?raw";
import pressure from "./shaders/pressureJacobi.glsl?raw";
import splat from "./shaders/splat.glsl?raw";
import { type Field, type GridConfig, runTick, type Splat } from "./steps";

export type { GridConfig, Splat } from "./steps";

interface Hooks {
  status?: (state: "ready" | "lost" | "failed", error?: unknown) => void;
  drawn?: (stage: string, target: Fbo) => void;
}
// Exercise the actual texture sampling path before exposing a ready solver.
function probeSampling(gl: GL, draw: ReturnType<typeof program>) {
  const probe = new Resources(gl);
  try {
    const dye = probe.pair(2, gl.RGBA16F);
    const velocity = probe.target(2, gl.RG16F);
    gl.clearBufferfv(gl.COLOR, 0, [0.5, 0.5, 0, 0]);
    gl.bindTexture(gl.TEXTURE_2D, dye.read.texture);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      2,
      2,
      gl.RGBA,
      gl.FLOAT,
      new Float32Array([0, 0, 0, 0, 0.25, 0, 0, 0, 0.5, 0, 0, 0, 1, 0, 0, 0]),
    );
    draw(dye.write, dye.read, velocity, {
      vectorField: false,
      dt: 1,
      decay: 1,
    });
    if (read(gl, dye.write)[12] !== 0.4375)
      throw new GraphicsUnavailable("Bilinear sampling unavailable");
  } finally {
    probe.dispose();
  }
}
function allocate(gl: GL, n: number, warn: () => void) {
  const pool = new Resources(gl);
  try {
    const velocity = pool.pair(n, gl.RG16F);
    const dye = pool.pair(n, gl.RGBA16F);
    const div = pool.target(n, gl.R16F);
    let pressureBuffers: typeof velocity;
    try {
      pressureBuffers = pool.pair(n, gl.R32F);
    } catch {
      pressureBuffers = pool.pair(n, gl.R16F);
      warn();
    }
    const draws = {
      advect: program(pool, "advect", advect),
      diffuse: program(pool, "diffuse", diffuse),
      display: program(pool, "display", display),
      divergence: program(pool, "divergence", divergence),
      gradient: program(pool, "gradient", gradient),
      pressure: program(pool, "pressure", pressure),
      splat: program(pool, "splat", splat),
    };
    probeSampling(gl, draws.advect);
    const fixed: Partial<Record<Field | "preciseVelocity", Fbo>> = {};
    return {
      curl: undefined as Fbo | undefined,
      standard: velocity,
      precise: undefined as typeof velocity | undefined,
      curlDraw: undefined as ReturnType<typeof program> | undefined,
      forceDraw: undefined as ReturnType<typeof program> | undefined,
      fixed,
      pool,
      velocity,
      dye,
      div,
      pressure: pressureBuffers,
      draws,
    };
  } catch (error) {
    pool.dispose();
    throw error;
  }
}

type State = ReturnType<typeof allocate>;
export interface Snapshot {
  tick: number;
  before: Float32Array;
  pressure: Float32Array;
  speed: Float32Array;
  after: Float32Array;
}
export class GpuFluidSolver {
  readonly gl: GL;
  private state?: State;
  private warned = false;
  private disposed = false;
  private capture = false;
  private snapshot?: Snapshot;
  tick = 0;
  constructor(
    readonly canvas: HTMLCanvasElement,
    config: GridConfig,
    private hooks: Hooks = {},
  ) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
    });
    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.resize(config);
    canvas.addEventListener("webglcontextlost", this.lost);
    canvas.addEventListener("webglcontextrestored", this.restore);
  }
  private lost = (event: Event) => {
    event.preventDefault();
    this.state = undefined;
    this.snapshot = undefined;
    this.capture = false;
    this.hooks.status?.("lost");
  };
  private restore = () => {
    try {
      this.resize(this.config);
    } catch (error) {
      this.hooks.status?.("failed", error);
    }
  };
  private config!: GridConfig;
  resize(config: GridConfig) {
    const { simN, canvasW, canvasH } = config;
    if (this.disposed || this.gl.isContextLost())
      throw new Error("WebGL unavailable");
    if (
      ![simN, canvasW, canvasH].every(
        (n) =>
          Number.isSafeInteger(n) &&
          n > 0 &&
          n <= this.gl.getParameter(this.gl.MAX_TEXTURE_SIZE),
      )
    )
      throw new RangeError("Invalid dimensions");
    if (this.state?.div.size !== simN) {
      const fresh = allocate(this.gl, simN, () => {
        if (!this.warned) console.warn("R32F unavailable, using R16F pressure");
        this.warned = true;
      });
      this.state?.pool.dispose();
      this.state = fresh;
      this.tick = 0;
      this.snapshot = undefined;
      this.capture = false;
    }
    this.config = { ...config };
    this.canvas.width = canvasW;
    this.canvas.height = canvasH;
    this.hooks.status?.("ready");
  }
  get buffers() {
    if (!this.state || this.gl.isContextLost())
      throw new Error("Solver unavailable");
    return this.state;
  }
  private drawn(stage: string, target: Fbo) {
    this.hooks.drawn?.(stage, target);
  }
  splat(field: Field, s: Splat) {
    const state = this.buffers,
      pair = state[field];
    const impulse = field === "velocity" ? [s.dx, s.dy, 0, 0] : [...s.color, 0];
    state.draws.splat(pair.write, pair.read, undefined, {
      brush: [s.gridX, s.gridY, s.radius, 0],
      impulse,
    });
    pair.swap();
    this.drawn(`${field} splat`, pair.read);
  }
  diffuse(field: Field, a: number, sweeps: number) {
    const state = this.buffers,
      pair = state[field],
      gl = this.gl;
    // Freeze the right-hand side in a third texture only when diffusion is active.
    const key = pair === state.precise ? "preciseVelocity" : field;
    state.fixed[key] ??= state.pool.target(pair.read.size, pair.read.format);
    const fixed = state.fixed[key];
    gl.bindFramebuffer(gl.FRAMEBUFFER, pair.read.buffer);
    gl.bindTexture(gl.TEXTURE_2D, fixed.texture);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, fixed.size, fixed.size);
    for (let i = 0; i < sweeps; i++) {
      state.draws.diffuse(pair.write, pair.read, fixed, {
        a,
        vectorField: field === "velocity",
      });
      pair.swap();
      this.drawn(`${field} diffusion`, pair.read);
    }
  }
  advect(field: Field, dt: number, decay: number) {
    const state = this.buffers,
      pair = state[field];
    state.draws.advect(pair.write, pair.read, state.velocity.read, {
      dt,
      decay,
      vectorField: field === "velocity",
      fullPrecision: pair === state.precise,
    });
    pair.swap();
    this.drawn(`${field} advection`, pair.read);
  }
  prepareVelocity(enabled: boolean) {
    const state = this.buffers;
    const { velocity, pool } = state;
    const gl = this.gl,
      n = velocity.read.size;
    if (enabled) {
      state.precise ??= pool.pair(n, gl.RG32F);
      state.curlDraw ??= program(pool, "curl", curlShader);
      state.forceDraw ??= program(pool, "confinement", confinement);
      if (!state.curl) {
        try {
          state.curl = pool.target(velocity.read.size, this.gl.R32F);
        } catch {
          state.curl = pool.target(velocity.read.size, this.gl.R16F);
        }
      }
    }
    // Normalizing small curl gradients amplifies half-precision velocity errors.
    // Preserve the field when switching, and the original arithmetic when off.
    const next = enabled ? state.precise! : state.standard;
    if (next === velocity) return;
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, velocity.read.buffer);
    gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, next.read.buffer);
    gl.blitFramebuffer(0, 0, n, n, 0, 0, n, n, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
      throw new GraphicsUnavailable("Velocity transfer failed");
    state.velocity = next;
  }
  confine(gain: number) {
    const state = this.buffers;
    const { velocity } = state;
    state.curlDraw!(state.curl!, velocity.read);
    this.drawn("curl", state.curl!);
    state.forceDraw!(velocity.write, velocity.read, state.curl, { gain });
    velocity.swap();
    this.drawn("confinement", velocity.read);
  }
  project(sweeps: number, final = false) {
    const { div, velocity, pressure, draws } = this.buffers,
      gl = this.gl;
    draws.divergence(div, velocity.read);
    this.drawn("divergence", div);
    gl.bindFramebuffer(gl.FRAMEBUFFER, pressure.read.buffer);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    for (let i = 0; i < sweeps; i++) {
      draws.pressure(pressure.write, pressure.read, div);
      pressure.swap();
      this.drawn("pressure", pressure.read);
    }
    draws.gradient(velocity.write, velocity.read, pressure.read, {
      fullPrecision: velocity === this.buffers.precise,
    });
    velocity.swap();
    this.drawn("gradient", velocity.read);
    if (final && this.capture) {
      const scalar = (f: Fbo) => read(gl, f).filter((_, k) => k % 4 === 0);
      const before = scalar(div),
        p = scalar(pressure.read);
      draws.divergence(div, velocity.read);
      const v = read(gl, velocity.read);
      this.snapshot = {
        tick: this.tick + 1,
        before,
        pressure: p,
        after: scalar(div),
        speed: Float32Array.from(before, (_, i) =>
          Math.hypot(v[4 * i]!, v[4 * i + 1]!),
        ),
      };
      this.capture = false;
    }
  }
  captureFields() {
    this.capture = true;
  }
  takeFields() {
    const fields = this.snapshot;
    this.snapshot = undefined;
    return fields;
  }
  step(dt: number, splats: readonly Splat[], params: SolverParams) {
    runTick(this, this.buffers.div.size, dt, splats, params);
    this.tick++;
  }
  render(target: Fbo | null = null) {
    const { draws, dye } = this.buffers;
    draws.display(target, dye.read);
  }
  dispose() {
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restore);
    this.state?.pool.dispose();
    this.state = undefined;
    this.snapshot = undefined;
    this.disposed = true;
  }
}
