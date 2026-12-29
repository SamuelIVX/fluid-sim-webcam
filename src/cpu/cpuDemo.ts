// biome-ignore-all lint/style/noNonNullAssertion: stencil indices are bounded by the grid and its ghost cells.
// Demo inputs use bottom-left grid coordinates. The display flips rows once.
import { parity } from "../common/params";
import type { FluidGridCPU } from "./FluidGridCPU";
import type { Snapshot } from "./solver";

export const demoParams = {
  ...parity,
  solver: "gauss-seidel",
  iters: 20,
} as const;

export function drag(
  g: FluidGridCPU,
  x: number,
  y: number,
  dx: number,
  dy: number,
  inkScale = 1,
) {
  const cx = Math.round(x),
    cy = Math.round(y);
  for (let j = Math.max(1, cy - 3); j <= Math.min(g.N, cy + 3); j++)
    for (let i = Math.max(1, cx - 3); i <= Math.min(g.N, cx + 3); i++) {
      const k = g.index(i, j);
      const w = Math.max(0, 1 - ((i - x) ** 2 + (j - y) ** 2) / 9);
      g.du[k] = g.du[k]! + (dx * w) / parity.dt;
      g.dv[k] = g.dv[k]! + (dy * w) / parity.dt;
      g.ink[k] = g.ink[k]! + w * inkScale;
    }
}

// Pointer events sample a path. Stir uses fixed deposits instead.
export function pointerDrag(
  g: FluidGridCPU,
  x: number,
  y: number,
  dx: number,
  dy: number,
) {
  drag(g, x, y, dx, dy, Math.hypot(dx, dy));
}

const gain = { dye: 1, speed: 0.02, before: 0.3, after: 0.3, pressure: 0.05 };
export function paint(
  g: FluidGridCPU,
  fields: Snapshot,
  view: keyof Snapshot,
  pixels: Uint8ClampedArray,
) {
  let k = 0;
  for (let j = g.N; j > 0; j--)
    for (let i = 1; i <= g.N; i++) {
      const value = fields[view][g.index(i, j)]! * gain[view];
      const t = Math.min(1, Math.sqrt(Math.abs(value)));
      pixels[k++] = 8 + (value < 0 ? 247 * t : 220 * t ** 3);
      pixels[k++] = 17 + (value < 0 ? 100 : 225) * t;
      pixels[k++] = 35 + (value < 0 ? 70 * t : 220 * Math.sqrt(t));
      pixels[k++] = 255;
    }
}
