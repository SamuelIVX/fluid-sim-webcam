// Inject a spy or an instrumented real solver into the same adapter the studio uses.
import { ModeHost } from "../../src/app/ModeHost";
import type { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { FluidSimulation } from "../../src/sim/FluidSimulation";
import { Registry } from "../../src/sim/registry";
export function fluidHost(
  solver: Pick<GpuFluidSolver, "step" | "render">,
  n: number,
) {
  const registry = new Registry();
  registry.register(
    "fluid",
    () =>
      new FluidSimulation(() => ({
        step: solver.step.bind(solver),
        render: solver.render.bind(solver),
        resize() {},
        dispose() {},
      })),
  );
  const host = new ModeHost(
    registry,
    { isContextLost: () => false } as WebGL2RenderingContext,
    { simN: n, canvasW: n, canvasH: n },
  );
  host.select("fluid", 0);
  return host;
}
