// Transform feedback and additive rasterization share the same moved point.
import { GraphicsUnavailable } from "../../capabilities";
import { type Fbo, type GL, Resources, read } from "../../gpu/gl";
import { link, program } from "../../gpu/programs";
import agents from "../../gpu/shaders/physarumAgents.vert?raw";
import deposit from "../../gpu/shaders/physarumDeposit.glsl?raw";
import display from "../../gpu/shaders/physarumDisplay.glsl?raw";
import blur from "../../gpu/shaders/physarumTrail.glsl?raw";
import type { GridConfig, SimInput, Simulation } from "../Simulation";
import { checkSwarm, swarm, swarmDefaults } from "./swarm";

function additive(gl: GL, target: Fbo) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.buffer);
  gl.viewport(0, 0, target.size, target.size);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.FUNC_ADD);
  gl.blendFunc(gl.ONE, gl.ONE);
}
export function probeSwarm(gl: GL) {
  const pool = new Resources(gl);
  try {
    if (!gl.getExtension("EXT_float_blend"))
      throw new GraphicsUnavailable("EXT_float_blend unavailable");
    const target = pool.target(1, gl.R32F);
    const probe = link(
      pool,
      "Float blend probe",
      `#version 300 es
void main(){ gl_Position=vec4(0.,0.,0.,1.); gl_PointSize=1.; }`,
      deposit,
    );
    gl.useProgram(probe);
    additive(gl, target);
    gl.drawArrays(gl.POINTS, 0, 2);
    if (read(gl, target)[0] !== 2)
      throw new GraphicsUnavailable("R32F additive blending failed");
  } finally {
    gl.disable(gl.BLEND);
    pool.dispose();
  }
}

function allocate(gl: GL, grid: GridConfig, seed: number) {
  const { simN: n, canvasW, canvasH } = grid;
  const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
  if (
    ![n, canvasW, canvasH].every(
      (x) => Number.isSafeInteger(x) && x > 0 && x <= limit,
    )
  )
    throw new RangeError("Invalid dimensions");
  probeSwarm(gl);
  const pool = new Resources(gl);
  const first = gl.createBuffer(),
    second = gl.createBuffer(),
    vao = gl.createVertexArray(),
    feedback = gl.createTransformFeedback();
  function dispose() {
    gl.deleteTransformFeedback(feedback);
    gl.deleteVertexArray(vao);
    gl.deleteBuffer(first);
    gl.deleteBuffer(second);
    pool.dispose();
  }
  try {
    if (!first || !second || !vao || !feedback)
      throw new GraphicsUnavailable("Swarm allocation failed");
    const field = pool.pair(n, gl.R32F);
    const counts = pool.target(n, gl.R32F);
    const move = link(pool, "Agents", agents, deposit, "moved");
    const spread = program(pool, "Trail", blur);
    const draw = program(pool, "Trail display", display);
    const uniform = (key: string) => gl.getUniformLocation(move, key);
    const tick = uniform("tick"),
      motion = uniform("motion"),
      attractor = uniform("attractor"),
      existing = uniform("existing");
    gl.useProgram(move);
    gl.uniform1ui(uniform("seed"), seed);
    gl.uniform1i(uniform("trail"), 0);
    const capacity = swarmDefaults.count;
    for (const b of [first, second]) {
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, capacity * 12, gl.DYNAMIC_COPY);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    if (gl.getError() !== gl.NO_ERROR)
      throw new GraphicsUnavailable("Swarm allocation failed");
    gl.canvas.width = canvasW;
    gl.canvas.height = canvasH;
    return {
      gl,
      dispose,
      field,
      counts,
      move,
      spread,
      draw,
      vao,
      feedback,
      tick,
      motion,
      attractor,
      existing,
      capacity,
      source: first,
      destination: second,
      count: 0,
      frame: 0,
      seed,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}
export class PhysarumSimulation implements Simulation {
  readonly id = "physarum";
  readonly paramSpec = swarm;
  private state?: ReturnType<typeof allocate>;
  private get buffers() {
    if (!this.state) throw new Error("Physarum stopped");
    return this.state;
  }
  get trail() {
    return this.buffers.field.read;
  }
  get positions() {
    return this.buffers.source;
  }
  get counts() {
    return this.buffers.counts;
  }
  init(gl: GL, grid: GridConfig, seed: number) {
    const next = allocate(gl, grid, seed);
    this.dispose();
    this.state = next;
  }
  resize(grid: GridConfig) {
    this.init(this.buffers.gl, grid, this.buffers.seed);
  }
  step(_dt: number, { params, latest }: SimInput) {
    checkSwarm(params, "Physarum", true);
    const s = this.buffers;
    const { gl, field, counts } = s;
    const {
      count,
      distance,
      turnAngle,
      sensorAngle,
      stepSize,
      deposit,
      diffuse,
      decay,
    } = params;
    const radians = Math.PI / 180;
    const n = counts.size;
    // Grow only on explicit request. Preserve the active prefix and seed new IDs in the vertex shader.
    if (count > s.capacity) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, s.source);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, s.destination);
      gl.bufferData(gl.COPY_WRITE_BUFFER, count * 12, gl.DYNAMIC_COPY);
      gl.copyBufferSubData(
        gl.COPY_READ_BUFFER,
        gl.COPY_WRITE_BUFFER,
        0,
        0,
        s.count * 12,
      );
      gl.bufferData(gl.COPY_READ_BUFFER, count * 12, gl.DYNAMIC_COPY);
      gl.bindBuffer(gl.COPY_READ_BUFFER, null);
      gl.bindBuffer(gl.COPY_WRITE_BUFFER, null);
      if (gl.getError() !== gl.NO_ERROR)
        throw new GraphicsUnavailable("Cannot increase agent count");
      [s.source, s.destination] = [s.destination, s.source];
      s.capacity = count;
    }
    gl.useProgram(s.move);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, field.read.texture);
    gl.uniform1ui(s.tick, s.frame);
    gl.uniform1i(s.existing, s.count);
    gl.uniform4f(
      s.motion,
      sensorAngle * radians,
      distance,
      turnAngle * radians,
      stepSize,
    );
    const point = latest?.active ? latest.gridPos : null;
    gl.uniform3f(
      s.attractor,
      point?.x ?? 0,
      point?.y ?? 0,
      point ? Math.max(1, (20 * count) / (n * n)) : 0,
    );
    gl.bindVertexArray(s.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, s.source);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, s.feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, s.destination);
    additive(gl, counts);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, count);
    gl.endTransformFeedback();
    gl.disable(gl.BLEND);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.bindVertexArray(null);
    s.spread(field.write, field.read, counts, { deposit, diffuse, decay });
    if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
      throw new GraphicsUnavailable("Physarum graphics unavailable");
    field.swap();
    [s.source, s.destination] = [s.destination, s.source];
    s.count = count;
    s.frame++;
  }
  render(target: Fbo | null) {
    const s = this.buffers;
    s.draw(target, this.trail, undefined, {
      exposure: this.trail.size ** 2 / Math.max(1, s.count * 4.5),
    });
  }
  dispose() {
    this.state?.dispose();
    this.state = undefined;
  }
}
