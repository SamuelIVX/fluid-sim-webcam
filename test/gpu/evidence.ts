// Hardware adapter. No diagnostics, display or pixel reads inside solver-only timings.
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
