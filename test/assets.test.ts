// Reject early downloads, incomplete measurement and absent detector readiness.
import { expect, it } from "vitest";
import { type Transfer, withinBudget } from "./assetBudget";

const shell: Transfer = { kind: "shell", bytes: 512000 };
const model: Transfer = { kind: "tracking", bytes: 25000000 };
const worker: Transfer = { kind: "tracking", bytes: 1214400 };
const retry: Transfer = { kind: "tracking", bytes: 1 };
it("rejects early tracking, incomplete transfers and missing readiness", () => {
  expect(withinBudget([retry], [model], true)).toBe(false);
  expect(withinBudget([shell], [{ ...worker, bytes: NaN }], true)).toBe(false);
  expect(withinBudget([shell], [model], false)).toBe(false);
});
