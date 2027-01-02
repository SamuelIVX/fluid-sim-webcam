// biome-ignore-all lint/style/noNonNullAssertion: stencil indices are bounded by the grid and its ghost cells.
// Small independent stencil fixtures plus the shared 128² residual.

import { expect, test } from "vitest";
import { LiveClock } from "../../src/common/LiveClock";
import { parity } from "../../src/common/params";
import { demoParams, drag, paint, pointerDrag } from "../../src/cpu/cpuDemo";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import {
  addSource,
  advect,
  computeCurl,
  confine,
  densStep,
  diffuse,
  divergence,
  project,
  setBnd,
  step,
  velStep,
} from "../../src/cpu/solver";
import { cpuCorner, samples } from "../cpu/corners";

test("independentGridLayouts", () => {
  const a = makeGrid(64),
    b = makeGrid();
  expect([a.N, b.N]).toEqual([64, 128]);
  const buffers = new Set();
  for (const g of [a, b]) {
    for (const f of Object.values(g))
      if (f instanceof Float32Array) {
        expect(f.length).toBe((g.N + 2) ** 2);
        expect(buffers.has(f.buffer)).toBe(false);
        buffers.add(f.buffer);
      }
    const indices = new Set();
    for (let j = 0; j <= g.N + 1; j++)
      for (let i = 0; i <= g.N + 1; i++) indices.add(g.index(i, j));
    expect(indices.size).toBe(g.u.length);
  }
});
test("badGrid", () => {
  const g = makeGrid(1);
  expect(() => makeGrid(0)).toThrow("Invalid grid size");
  for (const n of [-1, 2.5, Number.MAX_SAFE_INTEGER])
    expect(() => makeGrid(n)).toThrow(RangeError);
  g.ink[4] = 1;
  step(g, parity);
  expect(g.dye[4]).toBe(Math.fround(0.995));
});
test("badStep", () => {
  const g = makeGrid(3);
  g.du[6] = g.ink[6] = 1;
  const before = JSON.stringify(g);
  for (const invalid of [
    { dt: 1 },
    ...[-1, NaN, Infinity, 1e60].map((vorticityStrength) => ({
      vorticityStrength,
    })),
    { iters: 0 },
    { iters: 1.5 },
    { iters: Infinity },
    { solver: "other" as never },
    { visc: Infinity },
    { diff: Infinity },
    { visc: -1 },
    { diff: -1 },
    { decay: NaN },
    { decay: -1 },
    { decay: 1.1 },
  ]) {
    for (const run of [step, densStep]) {
      expect(() => run(g, { ...parity, ...invalid })).toThrow(
        "Invalid solver parameters",
      );
      expect(JSON.stringify(g)).toBe(before);
    }
  }
});
test("ghostCells", () => {
  const g = makeGrid(2);
  for (const [wall, expected] of [
    ["scalar", [1, 1, 2, 2, 1, 1, 2, 2, 3, 3, 4, 4, 3, 3, 4, 4]],
    ["u", [0, 1, 2, 0, -1, 1, 2, -2, -3, 3, 4, -4, 0, 3, 4, 0]],
    ["v", [0, -1, -2, 0, 1, 1, 2, 2, 3, 3, 4, 4, 0, -3, -4, 0]],
  ] as const) {
    g.u.set([1, 2], 5);
    g.u.set([3, 4], 9);
    setBnd(g, wall, g.u);
    expect([...g.u]).toEqual(expected);
  }
});
test("advectOneCellAndBound", () => {
  const g = makeGrid(5);
  g.dye[24] = 1;
  for (const [u, v, x] of [
    [60, 0, 0],
    [30, 0, 0.5],
    [30, 15, 0.375],
  ] as const) {
    g.u.fill(u);
    g.v.fill(v);
    advect(g, "scalar", g.dye0, g.dye, g.u, g.v, parity.dt);
    expect(g.dye0[24]).toBe(x);
    expect(g.dye0[25]).toBe(((1 - v / 60) * u) / 60);
    expect(g.dye0.every((n) => n >= 0 && n <= 1)).toBe(true);
  }
  for (let k = 0; k < 49; k++) g.dye[k] = k;
  for (const velocity of [-600, 600]) {
    g.u.fill(velocity);
    g.v.fill(velocity);
    advect(g, "scalar", g.dye0, g.dye, g.u, g.v, parity.dt);
    expect([...new Set(g.dye0)]).toEqual([velocity > 0 ? 4 : 44]);
  }
});
test("diffusionCopiesAndSpreads", () => {
  const g = makeGrid(5);
  g.dye[24] = 1;
  g.dye0.fill(10);
  diffuse(g, "scalar", g.dye0, g.dye, 0, parity);
  expect(g.dye0).toEqual(g.dye);
  expect(g.scratch.every((x) => x === 0)).toBe(true);
  diffuse(g, "scalar", g.dye0, g.dye, 1, parity);
  expect(g.dye0[23]).toBeGreaterThan(0);
  for (const k of [25, 17, 31]) expect(g.dye0[k]).toBe(g.dye0[23]);
});
// A two by two system with copied walls. Round independently at each write.
test("solverSelection", () => {
  const g = makeGrid(2);
  g.dye[5] = 1;
  for (const solver of ["jacobi", "gauss-seidel"] as const) {
    let x = [1, 0, 0, 0];
    for (let iters = 1; iters <= 30; iters++) {
      const y = solver === "jacobi" ? x.slice() : x;
      const walls = x.map((n) => 2 * n);
      for (let i = 0; i < 4; i++)
        y[i] = Math.fround(
          ((i === 0 ? 1 : 0) + 2 * (walls[i]! + x[i ^ 1]! + x[i ^ 2]!)) / 9,
        );
      x = y;
      diffuse(g, "scalar", g.dye0, g.dye, 30, { ...parity, solver, iters });
      expect([5, 6, 9, 10].map((k) => g.dye0[k])).toEqual(x);
    }
  }
});
test("projectionResidual", () => {
  const g = makeGrid();
  g.u[g.index(65, 65)] = 0.0025;
  g.pressure.fill(100);
  project(g, g.u, g.v, { ...parity, iters: 40 });
  divergence(g, g.u, g.v, g.scratch);
  const peak = (f: Float32Array) => Math.max(...f.map(Math.abs));
  console.log("float32 Jacobi 40", peak(g.div), peak(g.scratch));
  expect(peak(g.div)).toBeCloseTo(0.00125, 9);
  expect(peak(g.scratch)).toBeCloseTo(0.000757, 5);
});
test("fixedTicks", () => {
  function run(hz: number) {
    const g = makeGrid(5),
      clock = new LiveClock();
    for (let n = 0; n <= hz; n++)
      clock.advance((n * 1000) / hz, (t) => {
        g.du[24] = t / 10;
        g.dv[25] = 0.1;
        g.ink[24] = 1;
        expect(step(g, parity)).toBeUndefined();
      });
    expect(clock.tick).toBe(60);
    return Buffer.concat([g.u, g.v, g.dye].map((f) => Buffer.from(f.buffer)));
  }
  expect(run(30)).toEqual(run(60));
  const g = makeGrid(5);
  g.ink[24] = 1;
  for (let i = 0; i < 60; i++) step(g, { ...parity, decay: 1 });
  expect(g.dye.reduce((a, b) => a + b)).toBe(1);
});
test("addSource integrates once and reflects", () => {
  const g = makeGrid(2);
  g.u[5] = 2;
  g.du[5] = 3;
  addSource(g, "u", g.u, g.du);
  expect([...g.u]).toEqual([
    0, 5, 0, 0, -5, 5, 0, -0, -0, 0, 0, -0, 0, 0, 0, 0,
  ]);
  expect(g.du.every((n) => n === 0)).toBe(true);
});

test("dragPlume", () => {
  const g = makeGrid(32);
  for (let i = 0; i < 10; i++) {
    drag(g, 10 + i, 10 + (i * i) / 20, 1, i / 10);
    step(g, demoParams);
  }
  for (let i = 0; i < 30; i++) step(g, demoParams);
  expect(g.dye.some((x) => x > 0)).toBe(true);
  let curl = 0;
  for (let j = 1; j <= 32; j++)
    for (let i = 1; i <= 32; i++) {
      const k = g.index(i, j);
      curl = Math.max(
        curl,
        Math.abs(g.v[k + 1]! - g.v[k - 1]! - g.u[k + 34]! + g.u[k - 34]!) / 2,
      );
    }
  expect(curl).toBeGreaterThan(0.01);
});
test("drag weights impulses in cells per second at walls", () => {
  const g = makeGrid(10);
  for (const x of [1, 5, 10])
    for (const y of [1, 5, 10]) {
      drag(g, x, y, 1, -2);
      drag(g, x, y, 1, -2);
      const k = g.index(x, y);
      expect([g.du[k], g.dv[k], g.ink[k]]).toEqual([120, -240, 2]);
    }
  // Even a stroke on the wall must leave ghost sources empty.
  for (const i of [1, 5, 10]) {
    for (const k of [
      g.index(0, i),
      g.index(11, i),
      g.index(i, 0),
      g.index(i, 11),
    ]) {
      expect([g.du[k], g.dv[k], g.ink[k]]).toEqual([0, 0, 0]);
    }
  }
  const h = makeGrid(10);
  drag(h, 5.2, 5.3, 1, -2);
  for (let j = 0; j < 12; j++)
    for (let i = 0; i < 12; i++) {
      const k = h.index(i, j);
      const w = Math.max(0, 1 - ((i - 5.2) ** 2 + (j - 5.3) ** 2) / 9);
      expect([h.du[k], h.dv[k], h.ink[k]]).toEqual([
        Math.fround(w * 60),
        Math.fround(-w * 120) || 0,
        Math.fround(w),
      ]);
    }
});
test("inspectFields", () => {
  const g = makeGrid(8);
  g.du[44] = 18;
  g.dv[55] = 20;
  g.ink[44] = 1;
  const fields = step(g, parity, true);
  const copy = structuredClone(fields);
  const advU = g.u.slice(),
    advV = g.v.slice();
  advect(g, "u", advU, g.u0, g.u0, g.v0, parity.dt);
  advect(g, "v", advV, g.v0, g.u0, g.v0, parity.dt);
  divergence(g, advU, advV, g.scratch);
  expect(fields.before).toEqual(g.scratch);
  expect(fields.before).toEqual(g.div);
  expect(fields.pressure).toEqual(g.pressure);
  divergence(g, g.u, g.v, g.div);
  expect(fields.after).toEqual(g.div);
  expect(fields.speed).toEqual(
    g.u.map((u, k) => Math.sqrt(u * u + g.v[k]! ** 2)),
  );
  expect(fields.dye).toEqual(g.dye);
  step(g, parity, true);
  expect(fields).toEqual(copy);
  for (const view of Object.keys(fields) as (keyof typeof fields)[]) {
    expect(fields[view].every(Number.isFinite)).toBe(true);
    const pixels = new Uint8ClampedArray(256);
    paint(g, fields, view, pixels);
    expect(new Set(pixels).size).toBeGreaterThan(4);
  }
});
test("signed heatmaps keep orientation, saturation and common divergence scale", () => {
  const g = makeGrid(2);
  const fields = step(g, parity, true);
  for (const [key, scale] of [
    ["speed", 0.02],
    ["pressure", 0.05],
    ["before", 0.3],
    ["after", 0.3],
    ["dye", 1],
  ] as const) {
    const pixels = new Uint8ClampedArray(16);
    fields[key][5] = -0.16 / scale;
    fields[key][6] = 4 / scale;
    fields[key][10] = 0.16 / scale;
    paint(g, fields, key, pixels);
    expect([...pixels]).toEqual([
      ...new Uint8ClampedArray([
        8, 17, 35, 255, 22, 107, 174, 255, 107, 57, 63, 255, 228, 242, 255, 255,
      ]),
    ]);
  }
});

test("one sweep reflects projected corner velocity and consumes both components", () => {
  const g = makeGrid(3);
  g.du[18] = 4;
  g.dv[18] = 2;
  g.ink[18] = 1;
  step(g, { ...parity, iters: 1, decay: 0 });
  // At the top right, D = -3, left neighbor +2 and bottom neighbor +1.
  // First pressure is -D/4, then subtract the centered gradient.
  expect([g.u0[18], g.v0[18]]).toEqual([3.375, 1.5]);
  expect(g.u0[19]).toBe(-3.375);
  expect(g.v0[23]).toBe(-1.5);
  expect(g.u[19]).toBe(-g.u[18]!);
  expect(g.v[23]).toBe(-g.v[18]!);
  expect(g.dye.every((n) => n === 0)).toBe(true);
  expect([g.du[18], g.dv[18], g.ink[18]]).toEqual([0, 0, 0]);
});

test("pointer ink follows grid distance even for sparse or stationary events", () => {
  function ink(parts: number, dx: number, dy: number) {
    const g = makeGrid(24);
    for (let i = 1; i <= parts; i++)
      pointerDrag(g, 5 + i * dx, 5 + i * dy, dx, dy);
    return g.ink.reduce((sum, x) => sum + x, 0);
  }
  expect(ink(2, 0, 0)).toBe(0);
  const unit = ink(1, 1, 0);
  expect(unit).toBeGreaterThan(0);
  expect(ink(1, 6, 8)).toBeCloseTo(10 * unit, 4);
  expect(ink(2, 3, 4)).toBeCloseTo(10 * unit, 4);
  expect(ink(1, 0, -1)).toBeCloseTo(unit, 4);
});

test("reject overflowing diffusion before consuming any input", () => {
  const g = makeGrid(8);
  g.du[44] = 2;
  g.ink[44] = 1;
  const original = JSON.stringify(g);
  for (const rate of [6e307, Number.MAX_VALUE]) {
    for (const run of [velStep, densStep, step]) {
      for (const invalid of [{ diff: rate }, { visc: rate }]) {
        expect(() => run(g, { ...parity, ...invalid })).toThrow(RangeError);
        expect(JSON.stringify(g)).toBe(original);
      }
    }
  }
  // The same rate still gives a finite denominator on a smaller grid.
  step(makeGrid(4), { ...parity, visc: 6e307, diff: 6e307 });
});

test("diagonalCornerParity on CPU", () => {
  expect(samples).toHaveLength(12);
  for (const s of samples) {
    const cpu = cpuCorner(s);
    for (const field of ["u", "v", "scalar"] as const) {
      const label = `CPU f32 (${s.x},${s.y}) ${s.wall} ${field}`;
      expect(
        Math.abs(cpu[field] - s.expected[field]),
        label,
      ).toBeLessThanOrEqual(0.001);
    }
  }
});

test("analyticCurl handles rigid rotation, reflected walls and zero gradients", () => {
  const g = makeGrid(8);
  for (const spin of [0, -2, 2]) {
    for (let j = 1; j <= 8; j++)
      for (let i = 1; i <= 8; i++) {
        const k = g.index(i, j);
        g.u[k] = 3 - spin * j;
        g.v[k] = -2 + spin * i;
      }
    setBnd(g, "u", g.u);
    setBnd(g, "v", g.v);
    const w = computeCurl(g);
    expect(w[g.index(3, 4)]).toBe(2 * spin);
    expect(w[g.index(1, 2)]).toBe(1.5 * spin);
    expect(w[g.index(1, 1)]).toBe(spin);
    expect(w[g.index(0, 0)]).toBe(spin);
    expect(w[g.index(9, 9)]).toBe(spin);
    const corner = g.index(8, 8);
    const delta = spin / Math.SQRT2;
    const expected = [g.u[corner]! - delta, g.v[corner]! + delta];
    const k = g.index(4, 4),
      u = g.u[k],
      v = g.v[k];
    confine(g, 1);
    expect(g.u[corner]).toBeCloseTo(expected[0]!, 5);
    expect(g.v[corner]).toBeCloseTo(expected[1]!, 5);
    expect([g.u[k], g.v[k]]).toEqual([u, v]);
    expect(g.u[g.index(0, 2)]).toBe(-g.u[g.index(1, 2)]!);
    expect(g.v[g.index(2, 0)]).toBe(-g.v[g.index(2, 1)]!);
  }
});
test("scaledConfinementForce rotates the magnitude gradient with the curl sign", () => {
  for (const scale of [1, 2, 4])
    for (const sign of [-1, 1]) {
      const g = makeGrid(128 * scale);
      for (let j = 1; j <= 8; j++)
        for (let i = 1; i <= 8; i++) {
          g.u[g.index(i, j)] = (-sign * j * j) / 2;
          g.v[g.index(i, j)] = (sign * i * i) / 2;
        }
      confine(g, parity.dt * scale);
      const k = g.index(3, 4),
        delta = (sign * scale * 7) / Math.sqrt(2) / 60;
      expect(g.u[k]).toBeCloseTo(-sign * 8 + delta, 5);
      expect(g.v[k]).toBeCloseTo(sign * 4.5 - delta, 5);
    }
});
test("disabledTrajectory skips scratch and positive force precedes projection", () => {
  const a = makeGrid(8),
    b = makeGrid(8),
    c = makeGrid(8);
  for (const g of [a, b, c]) g.du[44] = 2;
  velStep(a, parity);
  velStep(b, { ...parity, vorticityStrength: 0 });
  expect([a.u, a.v, a.pressure, a.div]).toEqual([b.u, b.v, b.pressure, b.div]);
  expect(b.curl).toBeUndefined();
  velStep(c, { ...parity, vorticityStrength: 2 });
  expect(c.curl?.some((x) => x !== 0)).toBe(true);
  expect(c.u).not.toEqual(a.u);
  // Reuse the first projection to check the exact gain and final pass order.
  const expected = makeGrid(8);
  advect(expected, "u", expected.u, c.u0, c.u0, c.v0, parity.dt);
  advect(expected, "v", expected.v, c.v0, c.u0, c.v0, parity.dt);
  confine(expected, 2 / 60);
  project(expected, expected.u, expected.v, parity);
  expect([c.u, c.v, c.div]).toEqual([expected.u, expected.v, expected.div]);
  const d = new Float32Array(c.div.length);
  divergence(c, c.u, c.v, d);
  expect(d).not.toEqual(c.div);
});
