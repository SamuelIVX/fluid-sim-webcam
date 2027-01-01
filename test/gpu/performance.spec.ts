// Opt-in physical GPU budget. Software rendering cannot qualify.
import { expect, test } from "@playwright/test";

test("observerParity measures three paired display runs", async ({ page }) => {
  test.skip(process.env.PERFORMANCE_BUDGET !== "1");
  await page.goto("./");
  await page.addStyleTag({ path: "src/style.css" });
  const { renderer, pairs } = await page.evaluate(async () =>
    (await import("./evidence.ts" as string)).observerOverhead(),
  );
  console.log(JSON.stringify({ renderer, pairs }));
  expect(renderer).not.toMatch(/swiftshader|llvmpipe/i);
  expect(pairs).toHaveLength(3);
  expect(
    pairs
      .map((pair: { percent: number }) => pair.percent)
      .sort((a: number, b: number) => a - b)[1],
  ).toBeLessThanOrEqual(5);
});
