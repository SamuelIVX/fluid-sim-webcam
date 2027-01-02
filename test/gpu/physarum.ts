// Probe the production draw and read the actual feedback buffer and R32F targets.

import { read } from "../../src/gpu/gl";
import { PhysarumSimulation } from "../../src/sim/modes/PhysarumSimulation";
import { swarmDefaults as defaults } from "../../src/sim/modes/swarm";
import type { ControlSample } from "../../src/tracking/InputPipeline";
import { verifyFields } from "./contract";

function setup(n: number) {
  const gl = document
    .createElement("canvas")
    .getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error("WebGL2 unavailable");
  const sim = new PhysarumSimulation();
  sim.init(gl, { simN: n, canvasW: n, canvasH: n }, 42);
  return { sim, gl };
}
export function deposits() {
  const { sim, gl } = setup(16);
  try {
    return [2, 2049, 2000000].map((count) => {
      const params = { ...defaults, count, diffuse: 0, decay: 1, stepSize: 0 };
      sim.step(0, { params, controls: [], latest: null });
      gl.bindBuffer(gl.ARRAY_BUFFER, sim.positions);
      gl.bufferSubData(
        gl.ARRAY_BUFFER,
        0,
        new Float32Array(count * 3).fill(0.5),
      );
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sim.trail.buffer);
      gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
      sim.step(0, { params, controls: [], latest: null });
      return [read(gl, sim.counts)[0], read(gl, sim.trail)[0]];
    });
  } finally {
    sim.dispose();
  }
}
export function budget() {
  const { sim, gl } = setup(512);
  try {
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    if (!info) throw new Error("Unknown renderer");
    const renderer = gl.getParameter(info.UNMASKED_RENDERER_WEBGL);
    const dt = 1 / 60;
    const frames: number[] = [];
    const pixel = new Uint8Array(4);
    for (let i = 0; i < 330; i++) {
      const start = performance.now();
      sim.step(dt, { params: defaults, controls: [], latest: null });
      sim.render(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error("Frame failed");
      if (i >= 30) frames.push(performance.now() - start);
    }
    verifyFields(gl, { trail: sim.trail, counts: sim.counts });
    const samplesUs = frames.map((ms) => Math.round(ms * 1000));
    frames.sort((a, b) => a - b);
    return {
      renderer,
      count: defaults.count,
      settings: { ...defaults, dt },
      samplesUs,
      frames: frames.length,
      median: (Number(frames[149]) + Number(frames[150])) / 2,
      p95: frames[284],
    };
  } finally {
    sim.dispose();
  }
}
export function fixtures() {
  const { sim, gl } = setup(16);
  try {
    const params = { ...defaults, count: 1, deposit: 0 };
    sim.step(0, { params, controls: [], latest: null });
    const cells = new Float32Array(256);
    function run(
      data: number[],
      latest: ControlSample | null = null,
      distance = 9,
    ) {
      gl.bindTexture(gl.TEXTURE_2D, sim.trail.texture);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 16, 16, gl.RED, gl.FLOAT, cells);
      gl.bindBuffer(gl.ARRAY_BUFFER, sim.positions);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, new Float32Array(data));
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      sim.step(0, {
        params: { ...params, count: data.length / 3, distance },
        controls: latest ? [latest] : [],
        latest,
      });
      const output = new Float32Array(data.length);
      gl.bindBuffer(gl.ARRAY_BUFFER, sim.positions);
      gl.getBufferSubData(gl.ARRAY_BUFFER, 0, output);
      gl.bindBuffer(gl.ARRAY_BUFFER, null);
      return [...output];
    }
    const seams = [
      [15.5, 8, 0],
      [8, 15.5, Math.PI / 2],
      [0.5, 8, Math.PI],
      [8, 0.5, Math.PI * 1.5],
    ].map((p) => run(p));
    const initial = [8.5, 8.5, 0];
    // At distance nine the three sensors wrap across the right seam.
    cells[11 * 16] = 1;
    const left = run(initial);
    cells[5 * 16] = 2;
    const right = run(initial);
    cells[11 * 16] = 2;
    const tie = run(initial); // tick 7
    cells[8 * 16 + 1] = 2;
    const center = run(initial);
    cells.fill(0);
    cells[136] = 1;
    run(initial);
    const mass = read(gl, sim.trail).filter((_, i) => i % 4 === 0);
    cells.fill(0);
    // Moving left or down from just below one can round the wrapped result to 16.
    const near = 1 - 2 ** -24;
    const edgeX = run([near, 8.25, Math.PI]);
    const countX = read(gl, sim.counts)[4 * 8 * 16];
    const edgeY = run([8.25, near, 1.5 * Math.PI]);
    const countY = read(gl, sim.counts)[4 * 8];
    cells[8 * 16] = 2;
    cells[7 * 16] = 1;
    const sensor = run([near, 8.25, Math.PI], null, 1);
    cells.fill(0);
    const pointer = {
      active: true,
      strokeStart: true,
      gridPos: { x: 8, y: 13 },
      gridVel: { x: 0, y: 0 },
      tSec: 0,
    };
    const pair = [6, 8, 0, 10, 8, Math.PI];
    run(pair);
    const idle = run(pair, { ...pointer, active: false }, 3);
    const guided = run(pair, pointer, 3);
    const hand = run(
      pair,
      { ...pointer, landmarks: Array(21).fill({ x: 1, y: 2, z: 0 }) },
      3,
    );
    return {
      seams,
      edgeX,
      edgeY,
      countX,
      countY,
      sensor,
      left,
      right,
      tie,
      center,
      mass: [...mass],
      idle,
      guided,
      hand,
    };
  } finally {
    sim.dispose();
  }
}
