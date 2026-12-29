// Refuse mismatched execution metadata before computing trajectory scores.
import { parity, type SolverParams } from "../../src/common/params";

export const projection = [
  "divergence",
  ...Array(30).fill("pressure"),
  "gradient",
];
export function assertParity(
  n: number,
  p: SolverParams,
  trace: string[],
  injected: boolean,
) {
  const expected = [
    ...(injected ? ["velocity splat"] : []),
    ...projection,
    "velocity advection",
    ...projection,
    ...(injected ? ["dye splat"] : []),
    "dye advection",
  ];
  if (n !== 128) throw new Error("Grid mismatch");
  for (const key of Object.keys(parity) as (keyof SolverParams)[])
    if (parity[key] !== p[key]) throw new Error(`Mismatch in ${key}`);
  if (
    expected.length !== trace.length ||
    expected.some((stage, i) => stage !== trace[i])
  )
    throw new Error("Pass order mismatch");
}
