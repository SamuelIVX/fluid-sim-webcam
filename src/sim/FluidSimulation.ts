// Only the fluid adapter converts ordered controls into dye and velocity impulses.
import { brush, centerCount, SplatController } from "../app/SplatController";
import { parity, vorticityLevels } from "../common/params";
import { GpuFluidSolver, type Splat } from "../gpu/GpuFluidSolver";
import type { Fbo } from "../gpu/gl";
import type { Parameters } from "../record/serialize";
import type { ControlSample } from "../tracking/InputPipeline";
import type { GridConfig, SimInput, Simulation } from "./Simulation";

export const defaults: Parameters = {
  ...brush,
  fixedColor: [...brush.fixedColor],
  solver: "jacobi",
  visc: 0,
  diff: 0,
  iters: parity.iters,
  decay: parity.decay,
};
type Solver = Pick<GpuFluidSolver, "step" | "resize" | "render" | "dispose">;
export class FluidSimulation implements Simulation {
  readonly id = "fluid";
  readonly paramSpec = [
    {
      key: "radiusFrac",
      label: "Radius",
      min: 0.002,
      max: 0.04,
      step: 0.001,
      default: brush.radiusFrac,
      units: "fraction",
    },
    {
      key: "decay",
      label: "Retention",
      min: 0.98,
      max: 1,
      step: 0.001,
      default: parity.decay,
      units: "fraction",
    },
    ...(vorticityLevels.length > 1
      ? [
          {
            key: "vorticityStrength",
            label: "Vorticity",
            min: 0,
            max: Math.max(...vorticityLevels),
            step: 0.25,
            default: 0,
            units: "scalar" as const,
          },
        ]
      : []),
  ] as const;
  private solver?: Solver;
  private strokes!: SplatController;
  private n = 0;
  constructor(
    private create: (canvas: HTMLCanvasElement, grid: GridConfig) => Solver = (
      canvas,
      grid,
    ) => new GpuFluidSolver(canvas, grid),
  ) {}
  init(gl: WebGL2RenderingContext, grid: GridConfig) {
    this.solver = this.create(gl.canvas as HTMLCanvasElement, grid);
    this.reset(grid);
  }
  private reset(grid: GridConfig) {
    this.n = grid.simN;
    this.strokes = new SplatController(this.n);
  }
  get pressurePrecision() {
    if (!(this.solver instanceof GpuFluidSolver)) return undefined;
    return this.solver.buffers.pressure.read.format === this.solver.gl.R32F
      ? "R32F"
      : "R16F";
  }
  private get fluid() {
    if (!this.solver) throw new Error("Fluid simulation stopped");
    return this.solver;
  }
  validateControl(previous: ControlSample, next: ControlSample, p: Parameters) {
    const a = previous.gridPos,
      b = next.gridPos;
    centerCount(Math.hypot(b.x - a.x, b.y - a.y), p.radiusFrac * this.n);
  }
  step(dt: number, { controls, params }: SimInput & { params: Parameters }) {
    const splats = controls.flatMap((c) => this.strokes.fromSample(c, params));
    const { solver, visc, diff, iters, decay } = params;
    this.fluid.step(dt, splats, {
      dt,
      solver,
      visc,
      diff,
      iters,
      decay,
      ...(params.vorticityStrength
        ? { vorticityStrength: params.vorticityStrength }
        : {}),
    });
  }
  intro() {
    this.fluid.step(parity.dt, seed(this.n), parity);
  }
  render(target: Fbo | null) {
    this.fluid.render(target);
  }
  resize(grid: GridConfig) {
    this.fluid.resize(grid);
    this.reset(grid);
  }
  dispose() {
    this.solver?.dispose();
    this.solver = undefined;
  }
}

// A single opening swirl leaves the tank free for the next stroke.
function seed(n: number): Splat[] {
  return Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12,
      r = 60 + 14 * Math.sin(3 * a);
    return {
      gridX: ((128 + r * Math.cos(a)) * n) / 256 - 0.5,
      gridY: ((128 + r * Math.sin(a)) * n) / 256 - 0.5,
      dx: -145 * Math.sin(a),
      dy: 145 * Math.cos(a),
      radius: ((10 + 4 * Math.cos(3 * a)) * n) / 256,
      color: [0.48 + 0.46 * Math.cos(a), 0.44 + 0.4 * Math.sin(a), 0.9],
    };
  });
}
