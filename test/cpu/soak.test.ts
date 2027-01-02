// biome-ignore-all lint/style/noNonNullAssertion: stencil indices are bounded by the grid and its ghost cells.
// Keep the full stress run separate from throughput and per-mutant tests.
import { expect, test } from "vitest";
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { step } from "../../src/cpu/solver";

function inspect(tick: number, name: string, values: Float32Array) {
  let peak = 0;
  for (const value of values) {
    if (
      !Number.isFinite(value) ||
      Math.abs(value) >= 65504 ||
      ((name === "dye" || name === "dye0") && (value < 0 || value > 52))
    )
      throw new Error(`tick ${tick} ${name} = ${value}`);
    peak = Math.max(peak, Math.abs(value));
  }
  return peak;
}
test("cpuSoak identifies the first invalid field", () => {
  for (const [name, value] of [
    ["pressure", NaN],
    ["u", -65504],
    ["dye", 53],
    ["dye0", -1],
  ] as const)
    expect(() => inspect(23, name, new Float32Array([0, value]))).toThrow(
      `tick 23 ${name}`,
    );
});
test.runIf(process.env.CPU_SOAK === "1")(
  "cpuSoak",
  () => {
    const g = makeGrid(64);
    const params = {
      ...parity,
      decay: 0.98,
      vorticityStrength: Number(process.env.STRENGTH ?? 0),
    };
    console.log("64² float32", params);
    const corners = [
      g.index(1, 1),
      g.index(1, 64),
      g.index(64, 64),
      g.index(64, 1),
    ];
    for (let cycle = 0; cycle < 10; cycle++) {
      const peak = { speed: 0, pressure: 0, before: 0, after: 0, totalDye: 0 };
      for (let t = 0; t < 1000; t++) {
        const tick = cycle * 1000 + t + 1;
        if (t < 800) {
          const k = corners[Math.floor(t / 200)]!;
          g.ink[k] = 1;
          g.du[k] = t < 400 ? 64 : -64;
        }
        const snapshot = step(g, params, true);
        for (const [name, f] of Object.entries(g))
          if (f instanceof Float32Array) inspect(tick, name, f);
        for (const name of ["speed", "pressure", "before", "after"] as const)
          peak[name] = Math.max(
            peak[name],
            inspect(tick, name, snapshot[name]),
          );
        let total = 0;
        for (let j = 1; j <= 64; j++)
          for (let i = 1; i <= 64; i++) total += g.dye[g.index(i, j)]!;
        peak.totalDye = Math.max(peak.totalDye, total);
      }
      console.log(cycle + 1, peak);
    }
  },
  180000,
);
