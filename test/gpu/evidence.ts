// Hardware adapter. No diagnostics, display or pixel reads inside solver-only timings.
import { ModeHost } from "../../src/app/ModeHost";
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { step } from "../../src/cpu/solver";
import { benchmarkInput, patterns } from "../../src/evidence/benchmarkInput";
import {
  type Backend,
  csv,
  type Machine,
  measure,
  type Runner,
  runPerfSweep,
  stats,
  table,
} from "../../src/evidence/perfHarness";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { read } from "../../src/gpu/gl";
import { PlantGrammar } from "../../src/lsystem/grammar";
import { plantDefaults } from "../../src/lsystem/pose";
import { turtle } from "../../src/lsystem/turtle";
import { FluidSimulation } from "../../src/sim/FluidSimulation";
import { createRegistry } from "../../src/sim/registry";

const canvas = () => document.createElement("canvas");
const channel = new MessageChannel();
function yieldTask() {
  return new Promise<void>((resolve) => {
    channel.port1.onmessage = () => resolve();
    channel.port2.postMessage(null);
  });
}
async function complete(gl: WebGL2RenderingContext) {
  const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  if (!fence) throw new Error("Missing GPU fence");
  try {
    gl.flush();
    const deadline = performance.now() + 10000;
    while (performance.now() < deadline) {
      // WebGL cannot observe a new fence until a subsequent browser task.
      await yieldTask();
      const state = gl.clientWaitSync(fence, 0, 0);
      if (state === gl.ALREADY_SIGNALED || state === gl.CONDITION_SATISFIED)
        return;
      if (state === gl.WAIT_FAILED)
        throw new Error(`Fence wait failed ${gl.getError()}`);
    }
    throw new Error("GPU completion unavailable");
  } finally {
    gl.deleteSync(fence);
  }
}
function gpu(n: number, display = false) {
  return new GpuFluidSolver(canvas(), {
    simN: n,
    canvasW: display ? 1920 : n,
    canvasH: display ? 1080 : n,
  });
}
function runner(backend: Backend, n: number): Runner {
  console.info("Starting", backend, n);
  if (backend === "cpu") {
    const g = makeGrid(n);
    return {
      precision: "Float32",
      step({ cpuIndex: i, splats }) {
        const impulse = splats[0];
        if (impulse) {
          g.du[i] = impulse.dx;
          g.dv[i] = impulse.dy;
          g.ink[i] = impulse.color[0];
        }
        step(g, parity);
      },
      verify() {
        if (![g.u, g.v, g.dye].every((field) => field.every(Number.isFinite)))
          throw new Error("Nonfinite CPU result");
      },
      dispose() {},
    };
  }
  const solver = gpu(n, backend === "display");
  const gl = solver.gl;
  return {
    precision:
      "RG16F/RGBA16F/R16F/" +
      (solver.buffers.pressure.read.format === gl.R32F ? "R32F" : "R16F"),
    async step({ splats }) {
      solver.step(parity.dt, splats, parity);
      if (backend === "display") solver.render();
      await complete(gl);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error("Invalid GPU measurement");
    },
    verify() {
      for (const field of [
        solver.buffers.dye.read,
        solver.buffers.velocity.read,
      ])
        if (!read(gl, field).every(Number.isFinite))
          throw new Error("Nonfinite GPU result");
    },
    dispose() {
      solver.dispose();
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
export async function sweep(environment: Machine) {
  const gl = canvas().getContext("webgl2");
  if (!gl) throw new Error("Missing WebGL2");
  const debug = gl.getExtension("WEBGL_debug_renderer_info");
  const machine = {
    ...environment,
    gpu: debug
      ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
      : "masked",
  };
  const rows = await runPerfSweep(machine, runner);
  const display = await measure(runner("display", 512), benchmarkInput(512));
  const extra = [];
  for (const pattern of patterns.slice(1))
    extra.push(...(await runPerfSweep(machine, runner, pattern)));
  return {
    machine,
    settings: parity,
    rows,
    display,
    displayStats: stats(display.times),
    extra,
    csv: csv([...rows, ...extra], machine),
    table: table(rows),
  };
}

// Use the Spec 11 display workload and its completion fence for both arms.
export async function observerOverhead() {
  const { performancePanel } = await import("../../src/app/performancePanel");
  const gl = canvas().getContext("webgl2");
  const debug = gl?.getExtension("WEBGL_debug_renderer_info");
  if (!gl || !debug) throw new Error("No renderer identity");
  const renderer = gl.getParameter(debug.UNMASKED_RENDERER_WEBGL);
  const details = document.createElement("details");
  details.id = "performance";
  details.append(document.createElement("summary"));
  document.body.append(details);
  let precision = "";
  const monitor = performancePanel(() => ({
    backend: "WebGL2",
    mode: "Fluid",
    grid: 512,
    precision,
    sweeps: 30,
    capabilities: "Float targets supported",
    storageBytes: 40 * 512 ** 2 + 16 * 1920 * 1080,
  }));
  async function arm(enabled: boolean) {
    if (details.open !== enabled) {
      const ready = new Promise<void>((resolve) =>
        details.addEventListener("toggle", () => resolve(), { once: true }),
      );
      details.open = enabled;
      await ready;
    }
    const display = runner("display", 512);
    precision = display.precision;
    monitor.reset();
    const measurement = await measure(
      {
        ...display,
        async step(event) {
          await display.step(event);
          monitor.current?.frame(performance.now(), 1);
        },
      },
      benchmarkInput(512),
    );
    const median = stats(measurement.times)?.median;
    if (
      !median ||
      measurement.times.length !== 300 ||
      (enabled && monitor.current?.history().length !== 300)
    )
      throw new Error("Incomplete observer measurement");
    return median;
  }
  const pairs = [];
  for (const first of [false, true, false]) {
    const a = await arm(first),
      b = await arm(!first);
    const on = first ? a : b,
      off = first ? b : a;
    pairs.push({ on, off, percent: 100 * (on / off - 1) });
  }
  return { renderer, pairs };
}

// Cold means first selection on this context. Warm repeats include disposal of the prior mode.
export function modeStudy() {
  const gl = canvas().getContext("webgl2", {
    alpha: false,
    depth: false,
    antialias: false,
  });
  if (!gl) throw new Error("Missing WebGL2");
  const registry = createRegistry();
  const host = new ModeHost(registry, gl, {
    simN: 128,
    canvasW: 512,
    canvasH: 512,
  });
  const modes = registry.ids.filter(
    (id) => id !== "physarum" || gl.getExtension("EXT_float_blend"),
  );
  const pixel = new Uint8Array(4);
  const switches = modes.map((mode) => ({
    mode,
    precision: "",
    samples: [] as number[],
  }));
  const geometry: number[] = [],
    render: number[] = [];
  const commands = new PlantGrammar().get(6);
  try {
    for (let i = 0; i <= 20; i++) {
      for (const entry of switches) {
        const start = performance.now();
        host.select(entry.mode, 17);
        host.render();
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        entry.samples.push(Math.round((performance.now() - start) * 1000));
        if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
          throw new Error("Invalid switch");
        entry.precision =
          host.mode instanceof FluidSimulation
            ? String(host.mode.pressurePrecision)
            : entry.mode === "grayscott"
              ? "RG16F"
              : entry.mode === "physarum"
                ? "R32F"
                : "Float32";
      }
    }
    host.select("lsystem", 17);
    host.step(1 / 60, [], {
      ...plantDefaults,
      minDepth: 6,
      maxDepth: 8,
      minAngle: 25,
    });
    for (let i = 0; i < 110; i++) {
      const start = performance.now();
      const shape = turtle(commands, 25);
      const time = performance.now() - start;
      if (!shape.vertices.length || !shape.vertices.every(Number.isFinite))
        throw new Error("Invalid plant vertices");
      const before = performance.now();
      host.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (i >= 10) {
        geometry.push(Math.round(time * 1000));
        render.push(Math.round((performance.now() - before) * 1000));
      }
      if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
        throw new Error("Invalid plant draw");
    }
    return { switches, geometry, render };
  } finally {
    host.stop();
  }
}
