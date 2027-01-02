// Shared numerical contract for the reference and texture solvers.
// Stored strengths are discrete. Replay scales only the per-tick solver input.
export const vorticityLevels: readonly number[] = [0, 0.25, 0.5, 1, 2, 4];
export interface SolverParams {
  dt: number;
  visc: number;
  diff: number;
  solver: "jacobi" | "gauss-seidel";
  iters: number;
  decay: number;
  vorticityStrength?: number;
}
export const parity: Readonly<SolverParams> = {
  dt: 1 / 60,
  visc: 0,
  diff: 0,
  solver: "jacobi",
  iters: 30,
  decay: 0.995,
};

export function diffusionCoefficient(rate: number, dt: number, N: number) {
  const a = rate * dt * N ** 2;
  if (rate < 0 || !Number.isFinite(4 * a))
    throw new RangeError("Invalid solver parameters");
  return a;
}

export function validate(p: SolverParams, N: number) {
  // Check both solves before consuming even the first velocity impulse.
  diffusionCoefficient(p.visc, p.dt, N);
  diffusionCoefficient(p.diff, p.dt, N);
  if (
    (p.vorticityStrength !== undefined &&
      (p.vorticityStrength < 0 ||
        !Number.isFinite(p.vorticityStrength) ||
        !Number.isFinite(Math.fround(p.vorticityStrength)))) ||
    p.dt !== parity.dt ||
    !Number.isSafeInteger(p.iters) ||
    p.iters < 1 ||
    !(p.decay >= 0 && p.decay <= 1) ||
    !Number.isFinite(p.decay) ||
    (p.solver !== "jacobi" && p.solver !== "gauss-seidel")
  )
    throw new RangeError("Invalid solver parameters");
}
