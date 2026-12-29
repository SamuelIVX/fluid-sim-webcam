// Exercise the production GPU page, including graceful capability failure.

import { expect, type Request, test } from "@playwright/test";
import { measure, withinBudget } from "../assetBudget";

test("GPU demo supports single stepping and returning to the CPU", async ({
  page,
}) => {
  const requests: Request[] = [];
  page.on("request", (r) => requests.push(r));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  expect(withinBudget(await measure(requests), [], true)).toBe(true);
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 2");
  await page.locator("#pause").click();
  await expect(page.locator("#tick")).not.toHaveText("Tick 2");
  await page.getByText("CPU demo", { exact: false }).click();
  await expect(page.locator("h1")).toHaveText("Ink flow");
});
test("missing float targets show a retry action", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(WebGL2RenderingContext.prototype, "getExtension", {
      value: () => null,
    });
  });
  await page.goto("./gpu.html");
  await expect(page.locator("#retry")).toBeVisible();
  await expect(page.locator("#pause")).toBeDisabled();
  await expect(page.locator("output")).toContainText("unavailable");
});
