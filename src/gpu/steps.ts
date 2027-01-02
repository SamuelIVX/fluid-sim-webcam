// The same schedule drives live draws and isolated parity instrumentation.
import {
  diffusionCoefficient,
  type SolverParams,
  validate,
} from "../common/params";
export interface GridConfig {
  simN: number;
  canvasW: number;
  canvasH: number;
}
export interface Splat {
  gridX: number;
  gridY: number;
  dx: number;
  dy: number;
  radius: number;
  color: readonly [number, number, number];
}
export type Field = "velocity" | "dye";
export interface Passes {
  splat(field: Field, input: Splat): void;
  diffuse(field: Field, a: number, sweeps: number): void;
  prepareVelocity(enabled: boolean): void;
  confine(gain: number): void;
  project(sweeps: number, final: boolean): void;
  advect(field: Field, dt: number, decay: number): void;
}
export function runTick(
  passes: Passes,
  n: number,
  dt: number,
  splats: readonly Splat[],
  p: SolverParams,
) {
  validate(p, n);
  if (dt !== p.dt || p.solver !== "jacobi")
    throw new RangeError("Expected fixed Jacobi tick");
  const visc = diffusionCoefficient(p.visc, dt, n),
    diff = diffusionCoefficient(p.diff, dt, n);
  if (!Number.isFinite(Math.fround(4 * Math.max(visc, diff))))
    throw new RangeError("GPU diffusion overflow");
  for (const s of splats) {
    if (
      Math.fround(s.radius) <= 0 ||
      ![s.gridX, s.gridY, s.dx, s.dy, s.radius, ...s.color].every((x) =>
        Number.isFinite(Math.fround(x)),
      )
    )
      throw new RangeError("Invalid splat");
  }
  passes.prepareVelocity(!!p.vorticityStrength);
  for (const s of splats) passes.splat("velocity", s);
  if (visc) passes.diffuse("velocity", visc, p.iters);
  passes.project(p.iters, false);
  passes.advect("velocity", dt, 1);
  if (p.vorticityStrength) passes.confine(dt * p.vorticityStrength);
  passes.project(p.iters, true);
  for (const s of splats) passes.splat("dye", s);
  if (diff) passes.diffuse("dye", diff, p.iters);
  passes.advect("dye", dt, p.decay);
}
