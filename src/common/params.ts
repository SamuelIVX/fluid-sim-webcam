// Shared numerical contract for the reference and texture solvers.
export interface SolverParams {
  dt: number;
  visc: number;
  diff: number;
  solver: "jacobi" | "gauss-seidel";
  iters: number;
  decay: number;
}
export const parity: Readonly<SolverParams> = {
  dt: 1 / 60,
  visc: 0,
  diff: 0,
  solver: "jacobi",
  iters: 30,
  decay: 0.995,
};

export function validate(p: SolverParams) {
  if (
    p.dt !== parity.dt ||
    !Number.isSafeInteger(p.iters) ||
    p.iters < 1 ||
    !Number.isFinite(p.visc) ||
    p.visc < 0 ||
    !Number.isFinite(p.diff) ||
    p.diff < 0 ||
    !(p.decay >= 0 && p.decay <= 1) ||
    !Number.isFinite(p.decay) ||
    (p.solver !== "jacobi" && p.solver !== "gauss-seidel")
  )
    throw new RangeError("Invalid solver parameters");
}
