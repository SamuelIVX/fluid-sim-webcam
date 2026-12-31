// Independent half-cell weights. Direction changes the driving flow, never the field.
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { advect, setBnd } from "../../src/cpu/solver";
export const size = 8;
export const samples: {
  x: number;
  y: number;
  wall: string;
  dx: number;
  dy: number;
  expected: { u: number; v: number; scalar: number };
}[] = [];
for (const x of [0, size - 1])
  for (const y of [0, size - 1]) {
    for (const [wall, u, v] of [
      ["xy", 1, -0.5],
      ["x", 0, -2],
      ["y", 4, 0],
    ] as const) {
      samples.push({
        x,
        y,
        wall,
        expected: { u, v, scalar: 8 },
        dx: wall === "y" ? 0 : x === 0 ? 30 : -30,
        dy: wall === "x" ? 0 : y === 0 ? 30 : -30,
      });
    }
  }
export function cpuCorner({ x, y, dx, dy }: (typeof samples)[number]) {
  const g = makeGrid(size);
  const k = g.index(x + 1, y + 1);
  g.u[k] = dx;
  g.v[k] = dy;
  function sample(field: "u" | "v" | "scalar", value: number) {
    g.scratch[k] = value;
    setBnd(g, field, g.scratch);
    advect(g, field, g.dye, g.scratch, g.u, g.v, 1 / 60);
    return Number(g.dye[k]);
  }
  return { u: sample("u", 4), v: sample("v", -2), scalar: sample("scalar", 8) };
}
