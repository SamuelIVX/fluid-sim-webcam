// Validate raw concentrations on Chromium, independently from display colors.
import { expect, test } from "@playwright/test";

test("chemicalStability and patternRegimes over 10000 chemical substeps", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).regimes(),
  );
  console.log(JSON.stringify(result));
  for (const { bins } of result as { bins: number[] }[]) {
    expect(bins.reduce((sum, count) => sum + count, 0)).toBe(4096);
    expect(bins.filter(Boolean).length).toBeGreaterThan(1);
  }
  expect(result[0].bins).not.toEqual(result[1].bins);
});

test("initializeChemistry and chemicalParity match the 5×5 reference", async ({
  page,
}) => {
  await page.goto("./");
  const { before, after } = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).chemicalParity(),
  );
  const half = Reflect.get(Math, "f16round");
  const index = (x: number, y: number) =>
    4 * (Math.min(4, Math.max(0, y)) * 5 + Math.min(4, Math.max(0, x)));
  for (let y = 0; y < 5; y++)
    for (let x = 0; x < 5; x++) {
      const i = index(x, y);
      const u = before[i],
        v = before[i + 1];
      expect([u, v]).toEqual(x === 2 && y === 2 ? [0.5, 0.25] : [1, 0]);
      const lap = (ch: number) =>
        before[index(x + 1, y) + ch] +
        before[index(x - 1, y) + ch] +
        before[index(x, y + 1) + ch] +
        before[index(x, y - 1) + ch] -
        4 * before[i + ch];
      const du = 0.16 * lap(0) - u * v * v + 0.037 * (1 - u);
      const dv = 0.08 * lap(1) + u * v * v - (0.037 + 0.06) * v;
      expect(Math.abs(after[i] - half(u + 0.25 * du))).toBeLessThanOrEqual(
        0.0001,
      );
      expect(Math.abs(after[i + 1] - half(v + 0.25 * dv))).toBeLessThanOrEqual(
        0.0001,
      );
    }
});
test("seedV, chemicalPointer, chemicalDisplay and unstableStep", async ({
  page,
}) => {
  await page.goto("./");
  const r = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).seedProbe(),
  );
  expect(r.center).not.toEqual(r.background);
  expect(r.unchanged).toBe(true);
  expect(r.seeded).toHaveLength(3);
  for (let i = 0; i < 3; i++) {
    expect(r.seeded[i]).toBeGreaterThan(0.2);
    expect(r.later[i]).toBeLessThan(r.seeded[i]);
  }
  expect(r.error).toContain("tick 3");
  expect(r.stopped).toBe(true);
});

test("chemicalLifecycle replays a hand-seeded mixed clip and releases every resource", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).modeLifecycle("grayscott"),
  );
  expect(result).toEqual({
    version: 2,
    events: ["mode", "control", "control", "setting", "setting", "mode"],
    matches: [true, true, true, true],
    before: [0, 0, 0],
    after: [0, 0, 0],
    live: [
      [7, 7, 7],
      [3, 3, 3],
      [3, 3, 3],
      [7, 7, 7],
    ],
  });
});
