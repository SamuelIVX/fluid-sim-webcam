// Seed V from this tick's controls and evolve both species on alternating half-float targets.
import { GraphicsUnavailable } from "../../capabilities";
import { type Fbo, Resources } from "../../gpu/gl";
import { program } from "../../gpu/programs";
import update from "../../gpu/shaders/grayscott.glsl?raw";
import check from "../../gpu/shaders/grayscottCheck.glsl?raw";
import display from "../../gpu/shaders/grayscottDisplay.glsl?raw";
import type { GridConfig, SimInput, Simulation } from "../Simulation";
import { checkChemistry, chemistry } from "./chemistry";

function allocate(gl: WebGL2RenderingContext, grid: GridConfig) {
  const { simN: n, canvasW, canvasH } = grid;
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (
    ![n, canvasW, canvasH].every(
      (v) => Number.isSafeInteger(v) && v > 0 && v <= limit,
    )
  )
    throw new RangeError("Invalid dimensions");
  const pool = new Resources(gl);
  try {
    const field = pool.pair(n, gl.RG16F);
    const flags = pool.target(Math.ceil(n / 8), gl.RGBA8);
    const bytes = new Uint8Array(flags.size ** 2 * 4);
    const advance = program(pool, "Gray–Scott", update);
    const draw = program(pool, "Chemical display", display);
    const inspect = program(pool, "Chemical bounds", check);
    advance(field.write, field.read, undefined, { initialize: true });
    field.swap();
    gl.canvas.width = canvasW;
    gl.canvas.height = canvasH;
    return { pool, field, flags, bytes, advance, draw, inspect };
  } catch (error) {
    pool.dispose();
    throw error;
  }
}
export class GrayScottSimulation implements Simulation {
  readonly id = "grayscott";
  readonly paramSpec = chemistry;
  private state?: ReturnType<typeof allocate>;
  private tick = 0;
  private get buffers() {
    if (!this.state) throw new Error("Gray–Scott stopped");
    return this.state;
  }
  get field() {
    return this.buffers.field.read;
  }
  init(gl: WebGL2RenderingContext, grid: GridConfig) {
    const next = allocate(gl, grid);
    this.dispose();
    this.state = next;
    this.tick = 0;
  }
  resize(grid: GridConfig) {
    this.init(this.buffers.pool.gl, grid);
  }
  step(_dt: number, { params, controls }: SimInput) {
    checkChemistry(params);
    const { pool, field, advance, flags, bytes, inspect } = this.buffers;
    const { gl } = pool;
    const radius = params.radiusFrac * field.read.size;
    for (const control of controls) {
      if (!control.active) continue;
      const { x, y } = control.gridPos;
      advance(field.write, field.read, undefined, {
        initialize: false,
        inject: true,
        pulse: [x, y, radius, 0],
      });
      field.swap();
    }
    const rates = [params.du, params.dv, params.feed, params.kill];
    for (let i = 0; i < 4; i++) {
      advance(field.write, field.read, undefined, {
        initialize: false,
        inject: false,
        rates,
      });
      field.swap();
    }
    inspect(flags, field.read);
    gl.readPixels(
      0,
      0,
      flags.size,
      flags.size,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      bytes,
    );
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
      throw new GraphicsUnavailable("Gray–Scott graphics unavailable");
    if (bytes.includes(255)) {
      this.dispose();
      throw new RangeError(
        `Gray–Scott concentrations outside [0, 1.5] at tick ${this.tick}`,
      );
    }
    this.tick++;
  }
  render(target: Fbo | null) {
    this.buffers.draw(target, this.field);
  }
  dispose() {
    this.state?.pool.dispose();
    this.state = undefined;
  }
}
