// Refuse mismatched execution metadata before computing trajectory scores.
import { parity, type SolverParams } from "../../src/common/params";

import { type Fbo, type GL, read } from "../../src/gpu/gl";

// Read back only after sampling so verification cannot inflate the timings.
export function verifyFields(gl: GL, fields: Record<string, Fbo>) {
  for (const [name, field] of Object.entries(fields))
    if (!read(gl, field).every(Number.isFinite))
      throw new Error(`Nonfinite GPU result in ${name}`);
}

// Release only the uninterrupted prefix following the disabled control.
export const candidates = [0, 0.25, 0.5, 1, 2, 4];
export function calibratedRange(passes: readonly boolean[]) {
  const levels = [0];
  for (const [index, value] of candidates.entries()) {
    if (!passes[index]) break;
    if (value > 0) levels.push(value);
  }
  return levels;
}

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
    ...(p.vorticityStrength ? ["curl", "confinement"] : []),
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
