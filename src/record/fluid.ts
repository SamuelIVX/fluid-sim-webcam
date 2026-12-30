// The offline canvas owns a separate WebGL context. No input pipeline or live clock runs here.
import { SplatController } from "../app/SplatController";
import { GpuFluidSolver } from "../gpu/GpuFluidSolver";
import type { Factory } from "./OfflineRenderer";
import { fluidOnly } from "./serialize";

export function fluidFactory(
  canvas: HTMLCanvasElement,
  abort: AbortController,
): Factory {
  return {
    supports: fluidOnly,
    create(_mode, _seed, grid) {
      const solver = new GpuFluidSolver(canvas, grid, {
        status(state) {
          if (state === "lost") abort.abort(new Error("Export graphics lost"));
        },
      });
      const strokes = new SplatController(grid.simN);
      return {
        step(controls, p) {
          const splats = controls.flatMap((c) => strokes.fromSample(c, p));
          solver.step(1 / 60, splats, { ...p, dt: 1 / 60 });
          solver.render();
          if (solver.gl.isContextLost())
            throw new Error("Export graphics lost");
        },
        dispose() {
          solver.dispose();
        },
      };
    },
  };
}
