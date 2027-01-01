// Own one vertex array and reuse its buffer until the mode is disposed.
import { GraphicsUnavailable } from "../../capabilities";
import { type Fbo, type GL, Resources } from "../../gpu/gl";
import { link } from "../../gpu/programs";
import fragment from "../../gpu/shaders/lines.glsl?raw";
import vertex from "../../gpu/shaders/lines.vert?raw";
import { PlantGrammar } from "../../lsystem/grammar";
import { bounds, type Pose, plantDefaults, pose } from "../../lsystem/pose";
import { turtle } from "../../lsystem/turtle";
import type { GridConfig, SimInput, Simulation } from "../Simulation";

function allocate(gl: GL, grid: GridConfig) {
  const { simN, canvasW, canvasH } = grid;
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (
    ![simN, canvasW, canvasH].every(
      (x) => Number.isSafeInteger(x) && x > 0 && x <= limit,
    )
  )
    throw new RangeError("Invalid dimensions");
  const pool = new Resources(gl);
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  function dispose() {
    gl.deleteBuffer(buffer);
    gl.deleteVertexArray(vao);
    pool.dispose();
  }
  try {
    if (!vao || !buffer)
      throw new GraphicsUnavailable("Plant allocation failed");
    const program = link(pool, "Plant", vertex, fragment);
    const view = gl.getUniformLocation(program, "view");
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (gl.getError() !== gl.NO_ERROR)
      throw new GraphicsUnavailable("Plant allocation failed");
    gl.canvas.width = canvasW;
    gl.canvas.height = canvasH;
    return { gl, simN, program, view, vao, buffer, dispose };
  } catch (error) {
    dispose();
    throw error;
  }
}
export class LSystemSimulation implements Simulation {
  readonly id = "lsystem";
  readonly paramSpec = bounds;
  private state?: ReturnType<typeof allocate>;
  private geometry?: ReturnType<typeof turtle>;
  private current?: Pose;
  private grammar = new PlantGrammar();
  private get buffers() {
    if (!this.state) throw new Error("Plant stopped");
    return this.state;
  }
  init(gl: GL, grid: GridConfig) {
    const next = allocate(gl, grid);
    this.dispose();
    this.state = next;
  }
  resize(grid: GridConfig) {
    this.init(this.buffers.gl, grid);
  }
  step(_dt: number, input: SimInput) {
    const next = pose(input, this.buffers.simN, this.current);
    if (next.depth === this.current?.depth && next.angle === this.current.angle)
      return;
    this.upload(next);
    this.current = next;
  }
  private upload(next: Pose) {
    const { gl, buffer } = this.buffers;
    const geometry = turtle(this.grammar.get(next.depth), next.angle);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.vertices, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (gl.getError() !== gl.NO_ERROR)
      throw new GraphicsUnavailable("Plant upload failed");
    this.geometry = geometry;
    return geometry;
  }
  render(target: Fbo | null) {
    const { gl, program, view, vao } = this.buffers;
    // A preview before the first tick must not change recorded input state.
    const { vertices, centerX, centerY, extent } =
      this.geometry ??
      this.upload({
        angle: plantDefaults.minAngle,
        depth: plantDefaults.minDepth,
      });
    const w = target?.size ?? gl.drawingBufferWidth,
      h = target?.size ?? gl.drawingBufferHeight;
    const scale = (1.84 * Math.min(w, h)) / extent;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target?.buffer ?? null);
    gl.viewport(0, 0, w, h);
    gl.clearBufferfv(gl.COLOR, 0, [0.015, 0.035, 0.08, 1]);
    gl.useProgram(program);
    gl.uniform4f(view, centerX, centerY, scale / w, scale / h);
    gl.bindVertexArray(vao);
    gl.drawArrays(gl.LINES, 0, vertices.length / 2);
    gl.bindVertexArray(null);
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
      throw new GraphicsUnavailable("Plant graphics unavailable");
  }
  dispose() {
    this.state?.dispose();
    this.state = undefined;
    this.current = undefined;
    this.geometry = undefined;
  }
}
