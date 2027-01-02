// biome-ignore-all lint/style/noNonNullAssertion: stencil indices are bounded by the grid and its ghost cells.
// Bordered Float32 fields. Impulses are already integrated over a tick.
import {
  diffusionCoefficient,
  type SolverParams,
  validate,
} from "../common/params";
import type { FluidGridCPU as Grid } from "./FluidGridCPU";

type Field = Float32Array;
type Wall = "u" | "v" | "scalar";

export function setBnd({ N, stride: s, index }: Grid, b: Wall, x: Field) {
  const h = b === "u" ? -1 : 1;
  const v = b === "v" ? -1 : 1;
  for (let k = 1; k <= N; k++) {
    x[index(0, k)] = h * x[index(1, k)]!;
    x[index(N + 1, k)] = h * x[index(N, k)]!;
    x[k] = v * x[k + s]!;
    x[index(k, N + 1)] = v * x[index(k, N)]!;
  }
  for (const i of [0, N + 1])
    for (const j of [0, N + 1]) {
      const c = index(i, j);
      x[c] = (x[c + (i === 0 ? 1 : -1)]! + x[c + (j === 0 ? s : -s)]!) / 2;
    }
}

export function addSource(g: Grid, b: Wall, x: Field, source: Field) {
  for (let k = 0; k < x.length; k++) x[k] = x[k]! + source[k]!;
  source.fill(0);
  setBnd(g, b, x);
}

export function lerp2(f: Field, s: number, x: number, y: number) {
  const i = Math.floor(x),
    j = Math.floor(y),
    k = i + s * j;
  const a = x - i,
    b = y - j;
  return (
    (1 - b) * ((1 - a) * f[k]! + a * f[k + 1]!) +
    b * ((1 - a) * f[k + s]! + a * f[k + s + 1]!)
  );
}

export function advect(
  g: Grid,
  b: Wall,
  out: Field,
  source: Field,
  u: Field,
  v: Field,
  dt: number,
) {
  const { N, stride: s } = g;
  const clamp = (x: number) => Math.max(0.5, Math.min(N + 0.5, x));
  for (let j = 1; j <= N; j++)
    for (let i = 1; i <= N; i++) {
      const k = i + s * j;
      out[k] = lerp2(source, s, clamp(i - dt * u[k]!), clamp(j - dt * v[k]!));
    }
  setBnd(g, b, out);
}

// Pressure and diffusion share the same four-neighbor stencil.
function solve(
  g: Grid,
  b: Wall,
  out: Field,
  rhs: Field,
  p: SolverParams,
  a: number,
  denominator: number,
  sign: number,
) {
  const { N, stride: s } = g;
  let read = out;
  for (let sweep = 0; sweep < p.iters; sweep++) {
    const write = p.solver === "jacobi" && read === out ? g.scratch : out;
    for (let j = 1; j <= N; j++)
      for (let i = 1; i <= N; i++) {
        const k = i + s * j;
        const sum = read[k - 1]! + read[k + 1]! + read[k - s]! + read[k + s]!;
        write[k] = (sign * rhs[k]! + a * sum) / denominator;
      }
    setBnd(g, b, write);
    read = write;
  }
  if (read !== out) out.set(read);
}

export function diffuse(
  g: Grid,
  b: Wall,
  out: Field,
  source: Field,
  rate: number,
  p: SolverParams,
) {
  const a = diffusionCoefficient(rate, p.dt, g.N);
  out.set(source);
  setBnd(g, b, out);
  if (rate === 0) return;
  solve(g, b, out, source, p, a, 1 + 4 * a, 1);
}

export function divergence(g: Grid, u: Field, v: Field, out: Field) {
  const { N, stride: s } = g;
  for (let j = 1; j <= N; j++)
    for (let i = 1; i <= N; i++) {
      const k = i + s * j;
      out[k] = (u[k + 1]! - u[k - 1]! + v[k + s]! - v[k - s]!) / 2;
    }
  setBnd(g, "scalar", out);
}

export function project(g: Grid, u: Field, v: Field, p: SolverParams) {
  const { N, stride: s, pressure, div } = g;
  divergence(g, u, v, div);
  pressure.fill(0);
  solve(g, "scalar", pressure, div, p, 1, 4, -1);
  for (let j = 1; j <= N; j++)
    for (let i = 1; i <= N; i++) {
      const k = i + s * j;
      u[k] = u[k]! - (pressure[k + 1]! - pressure[k - 1]!) / 2;
      v[k] = v[k]! - (pressure[k + s]! - pressure[k - s]!) / 2;
    }
  setBnd(g, "u", u);
  setBnd(g, "v", v);
}

export function computeCurl(g: Grid) {
  const { u, v, N, stride: s, index } = g;
  g.curl ??= new Float32Array(u.length);
  const curl = g.curl;
  for (let j = 1; j <= N; j++)
    for (let i = 1; i <= N; i++) {
      const k = index(i, j);
      curl[k] = 0.5 * (v[k + 1]! - v[k - 1]! - (u[k + s]! - u[k - s]!));
    }
  setBnd(g, "scalar", curl);
  return curl;
}

export function confine(g: Grid, gain: number) {
  const { u, v, N, stride: s, index } = g;
  const curl = computeCurl(g);
  // The force depends only on frozen curl and the velocity of this cell.
  for (let j = 1; j <= N; j++)
    for (let i = 1; i <= N; i++) {
      const k = index(i, j);
      const x = (Math.abs(curl[k + 1]!) - Math.abs(curl[k - 1]!)) / 2;
      const y = (Math.abs(curl[k + s]!) - Math.abs(curl[k - s]!)) / 2;
      const f = (gain * curl[k]!) / Math.max(Math.hypot(x, y), 1e-6);
      u[k] = u[k]! + y * f;
      v[k] = v[k]! - x * f;
    }
  setBnd(g, "u", u);
  setBnd(g, "v", v);
}
export function velStep(g: Grid, p: SolverParams) {
  validate(p, g.N);
  const { u, v, u0, v0, du, dv } = g;
  addSource(g, "u", u, du);
  addSource(g, "v", v, dv);
  diffuse(g, "u", u0, u, p.visc, p);
  diffuse(g, "v", v0, v, p.visc, p);
  project(g, u0, v0, p);
  advect(g, "u", u, u0, u0, v0, p.dt);
  advect(g, "v", v, v0, u0, v0, p.dt);
  if (p.vorticityStrength) confine(g, p.dt * p.vorticityStrength);
  project(g, u, v, p);
}

export function densStep(g: Grid, p: SolverParams) {
  validate(p, g.N);
  const { dye, dye0, ink, u, v } = g;
  addSource(g, "scalar", dye, ink);
  diffuse(g, "scalar", dye0, dye, p.diff, p);
  advect(g, "scalar", dye, dye0, u, v, p.dt);
  for (let k = 0; k < dye.length; k++) dye[k] = dye[k]! * p.decay;
}

// Caller owns each snapshot and releases it by dropping the reference.
export function step(g: Grid, p: SolverParams, capture: true): Snapshot;
export function step(
  g: Grid,
  p: SolverParams,
  capture?: boolean,
): Snapshot | undefined;
export function step(g: Grid, p: SolverParams, capture = false) {
  velStep(g, p);
  densStep(g, p);
  if (capture) return captureFields(g);
}

export function captureFields(g: Grid) {
  // The density pass leaves the second projection's inputs and output intact.
  const after = new Float32Array(g.div.length);
  divergence(g, g.u, g.v, after);
  return {
    before: g.div.slice(),
    pressure: g.pressure.slice(),
    after,
    speed: g.u.map((u, k) => Math.hypot(u, g.v[k]!)),
    dye: g.dye.slice(),
  };
}
export type Snapshot = ReturnType<typeof captureFields>;
