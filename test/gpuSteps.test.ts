// Verify the actual draw schedule without requiring a graphics driver.
import { expect, test } from "vitest";
import { parity } from "../src/common/params";
import { type Passes, runTick } from "../src/gpu/steps";
import { assertParity, calibratedRange, projection } from "./gpu/contract";

const input = {
  gridX: 1,
  gridY: 2,
  dx: 3,
  dy: 4,
  radius: 1,
  color: [1, 0, 0],
} as const;
function record(log: unknown[]): Passes {
  return {
    splat: (...args) => log.push(["splat", ...args]),
    diffuse: (...args) => log.push(["diffuse", ...args]),
    project: (...args) => log.push(["project", ...args]),
    prepareVelocity: (enabled) => log.push(["prepare", enabled]),
    confine: (gain) => log.push(["confine", gain]),
    advect: (...args) => log.push(["advect", ...args]),
  };
}
test("positive rates preserve operator order and use the same sweep count", () => {
  const log: unknown[] = [];
  runTick(record(log), 10, parity.dt, [input], {
    ...parity,
    iters: 7,
    visc: 3,
    diff: 6,
  });
  expect(log).toEqual([
    ["prepare", false],
    ["splat", "velocity", input],
    ["diffuse", "velocity", 5, 7],
    ["project", 7, false],
    ["advect", "velocity", 1 / 60, 1],
    ["project", 7, true],
    ["splat", "dye", input],
    ["diffuse", "dye", 10, 7],
    ["advect", "dye", 1 / 60, 0.995],
  ]);
});
test("zero rates skip only diffusion", () => {
  const log: unknown[] = [];
  runTick(record(log), 128, parity.dt, [], parity);
  expect(log).toEqual([
    ["prepare", false],
    ["project", 30, false],
    ["advect", "velocity", 1 / 60, 1],
    ["project", 30, true],
    ["advect", "dye", 1 / 60, 0.995],
  ]);
});
test("reject invalid settings before the first draw", () => {
  const log: unknown[] = [],
    passes = record(log);
  for (const bad of [
    { radius: 0 },
    { radius: Number.MIN_VALUE },
    { radius: -1 },
    { dx: 1e40 },
    { gridX: NaN },
    { gridY: NaN },
    { dy: Infinity },
    { color: [0, NaN, 1] as const },
  ]) {
    expect(() =>
      runTick(passes, 128, parity.dt, [input, { ...input, ...bad }], parity),
    ).toThrow("Invalid splat");
  }
  for (const bad of [{ diff: 4e35 }, { visc: 4e35 }])
    expect(() =>
      runTick(passes, 128, parity.dt, [], { ...parity, ...bad }),
    ).toThrow("GPU diffusion overflow");
  expect(() => runTick(passes, 128, 1, [], parity)).toThrow(
    "Expected fixed Jacobi tick",
  );
  expect(() =>
    runTick(passes, 128, parity.dt, [], { ...parity, solver: "gauss-seidel" }),
  ).toThrow("Expected fixed Jacobi tick");
  expect(() =>
    runTick(passes, 128, parity.dt, [], { ...parity, iters: 0 }),
  ).toThrow();
  expect(log).toEqual([]);
});

test("rejectMismatch before trajectory scoring", () => {
  const trace = [
    ...projection,
    "velocity advection",
    ...projection,
    "dye advection",
  ];
  assertParity(128, parity, trace, false);
  expect(() => assertParity(64, parity, trace, false)).toThrow("Grid");
  for (const p of [
    { dt: 1 },
    { solver: "gauss-seidel" as const },
    { iters: 29 },
    { decay: 1 },
    { diff: 1 },
    { visc: 1 },
  ]) {
    expect(() => assertParity(128, { ...parity, ...p }, trace, false)).toThrow(
      "Mismatch",
    );
  }
  expect(() => assertParity(128, parity, trace.reverse(), false)).toThrow(
    "order",
  );
});

test("confinement uses the fixed tick after advection and before projection", () => {
  const log: unknown[] = [];
  runTick(record(log), 128, parity.dt, [], { ...parity, vorticityStrength: 2 });
  expect(log).toEqual([
    ["prepare", true],
    ["project", 30, false],
    ["advect", "velocity", 1 / 60, 1],
    ["confine", 2 / 60],
    ["project", 30, true],
    ["advect", "dye", 1 / 60, 0.995],
  ]);
});

test("calibratedRange withholds all failed settings and stops at the first gap", () => {
  expect(calibratedRange([false, false, false, false, false, false])).toEqual([
    0,
  ]);
  expect(calibratedRange([true, false, true, true, true, true])).toEqual([0]);
  expect(calibratedRange([true, true, true, false, true, true])).toEqual([
    0, 0.25, 0.5,
  ]);
  expect(calibratedRange([true, true, true, true, true, true])).toEqual([
    0, 0.25, 0.5, 1, 2, 4,
  ]);
});
