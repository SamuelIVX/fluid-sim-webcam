// Compare all endpoints including the restored branch root and heading.
import { expect, test } from "vitest";
import { turtle } from "../../src/lsystem/turtle";

test("branchStack restores position and heading, f moves without drawing", () => {
  const t = turtle("F[+F]F", 90);
  expect([...t.vertices].map((x) => Math.round(x))).toEqual([
    0, 0, 0, 1, 0, 1, -1, 1, 0, 1, 0, 2,
  ]);
  expect(t.centerX).toBeCloseTo(-0.5);
  expect(t.centerY).toBeCloseTo(1);
  expect(t.extent).toBeCloseTo(2);
  const wide = turtle("f[-F[-F]F]X", 90);
  expect([...wide.vertices].map((x) => Math.round(x))).toEqual([
    0, 1, 1, 1, 1, 1, 1, 0, 1, 1, 2, 1,
  ]);
  expect(turtle("ffF", 90).extent).toBeCloseTo(1);
  expect(turtle("-ffF", 90).extent).toBeCloseTo(1);
  expect(wide.extent).toBeCloseTo(2);
  expect(wide.centerY).toBeCloseTo(0.5);
  expect(wide.centerX).toBeCloseTo(1);
});
test("invalidGrammar fails before drawing and exact capacity is accepted", () => {
  for (const commands of ["F[", "F]", "F][", "[[F]"])
    expect(() => turtle(commands, 25)).toThrow("brackets");
  for (const commands of ["", "f", "F".repeat(200001)])
    expect(() => turtle(commands, 25)).toThrow("segment count");
  expect(() => turtle("F", NaN)).toThrow("geometry");
  expect(() => turtle(`F${"X".repeat(1000000)}`, 25)).toThrow("geometry");
  expect(
    turtle("F".repeat(200000) + "X".repeat(800000), 20).vertices.length,
  ).toBe(800000);
});
