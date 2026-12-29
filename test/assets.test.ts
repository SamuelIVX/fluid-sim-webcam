// Controlled encoded response sizes cover both transfer budgets before tracking ships.
import { expect, it } from "vitest";

type Transfer = { kind: "shell" | "tracking"; bytes: number };
function checkBudget(
  initial: Transfer[],
  deferred: Transfer[],
  ready: boolean,
): boolean {
  const sum = (items: Transfer[]) =>
    items.reduce((n, item) => n + item.bytes, 0);
  return (
    ready &&
    initial.every((item) => item.kind === "shell") &&
    [...initial, ...deferred].every(
      (item) => Number.isSafeInteger(item.bytes) && item.bytes >= 0,
    ) &&
    sum(initial) <= 500 * 1024 &&
    sum(deferred) <= 25 * 1024 * 1024
  );
}
const shell: Transfer = { kind: "shell", bytes: 512000 };
const model: Transfer = { kind: "tracking", bytes: 25000000 };
const worker: Transfer = { kind: "tracking", bytes: 1214400 };
const retry: Transfer = { kind: "tracking", bytes: 1 };
it("assetBudget accepts both limits exactly", () => {
  expect(checkBudget([shell], [model, worker], true)).toBe(true);
});
it("rejects a single extra byte independently in each phase", () => {
  expect(
    checkBudget([{ ...shell, bytes: shell.bytes + 1 }], [model], true),
  ).toBe(false);
  expect(checkBudget([shell], [model, worker, retry], true)).toBe(false);
});
it("rejects early tracking, incomplete transfers and missing readiness", () => {
  expect(checkBudget([retry], [model], true)).toBe(false);
  expect(checkBudget([shell], [{ ...worker, bytes: NaN }], true)).toBe(false);
  expect(checkBudget([shell], [model], false)).toBe(false);
});
