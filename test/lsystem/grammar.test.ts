// Generations replace the original symbols simultaneously.
import { expect, test, vi } from "vitest";
import {
  fitDepth,
  limits,
  PlantGrammar,
  rewrite,
} from "../../src/lsystem/grammar";

test("parallelExpansion preserves terminals and does not rewrite new symbols", () => {
  const g = new PlantGrammar();
  expect(g.get(1)).toBe("F+[[X]-X]-F[-FX]+X");
  expect(rewrite("FXf[+-]", { F: "X", X: "FF" })).toBe("XFFf[+-]");
  expect(g.get(2)).toBe(rewrite(g.get(1)));
  expect(g.get(3)).toHaveLength(379);
});
test("segmentCap allows exact bounds and preflights the next generation", () => {
  expect(limits).toEqual({ symbols: 1000000, segments: 200000 });
  expect(fitDepth(2, 1, { symbols: 89, segments: 18 })).toBe(2);
  expect(fitDepth(2, 1, { symbols: 88, segments: 18 })).toBe(1);
  expect(fitDepth(2, 1, { symbols: 89, segments: 17 })).toBe(1);
  expect(fitDepth(1, 1, { symbols: 18, segments: 3 })).toBe(1);
  expect(fitDepth(9, 2)).toBe(8);
  expect(fitDepth(1000000, 8)).toBe(8);
  const g = new PlantGrammar();
  const expand = vi.spyOn(g, "expand");
  expect(g.get(8)).toHaveLength(403751);
  expect(g.get(8).match(/F/g)).toHaveLength(97920);
  expect(g.get(1)).toHaveLength(18);
  expect(expand).toHaveBeenCalledOnce();
  expect(() => g.get(9)).toThrow("No depth");
  expect(() => fitDepth(3, 2, { symbols: 1, segments: 0 })).toThrow("No depth");
  for (const [n, min] of [
    [0, 1],
    [1, 0],
    [2, 3],
    [3, 1.5],
    [1.5, 1],
    [Infinity, 1],
  ] as const)
    expect(() => fitDepth(n, min)).toThrow("depth range");
});
