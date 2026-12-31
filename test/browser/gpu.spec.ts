// Exercise the production GPU page, including graceful capability failure.

import { expect, type Page, type Request, test } from "@playwright/test";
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
  await page.getByRole("link", { name: "CPU" }).click();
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
  await page.getByRole("link", { name: "CPU" }).click();
  await expect(page.locator("h1")).toHaveText("Ink flow");
});

async function restoreContext(page: Page) {
  await page.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const ext = canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!ext) throw new Error("Missing context loss extension");
    const lost = new Promise((resolve) =>
      canvas.addEventListener("webglcontextlost", resolve, { once: true }),
    );
    ext.loseContext();
    await lost;
    await new Promise((resolve) => setTimeout(resolve, 100));
    ext.restoreContext();
  });
  await expect(page.locator("#step")).toBeEnabled();
}

test("L-system depth warning survives reset and context recovery", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  const mode = page.locator("#simulation");
  const depth = page.locator("#maxDepth");
  const warning = page.locator("#warning");
  await mode.selectOption("lsystem");
  await depth.fill("9");
  await expect(warning).toContainText("Growth stops at 8");
  await page.locator("#clear").click();
  await expect(depth).toHaveValue("9");
  await expect(warning).toContainText("Growth stops at 8");
  await restoreContext(page);
  await expect(depth).toHaveValue("9");
  await expect(warning).toContainText("Growth stops at 8");
  await depth.fill("8");
  await expect(warning).toBeEmpty();
  await depth.fill("9");
  await mode.selectOption("fluid");
  await expect(warning).toBeEmpty();
});

test("a paused demo redraws tick zero on context restoration", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  await restoreContext(page);
  await expect(page.locator("#tick")).toHaveText("Tick 0");
  await expect(page.locator("#pause")).toHaveText("Resume");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
test("a failed switch to Physarum recovers on the first retry", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.evaluate(() => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    if (!gl) throw new Error("Missing WebGL2");
    const create = gl.createTransformFeedback.bind(gl);
    Object.defineProperty(gl, "createTransformFeedback", {
      configurable: true,
      value: () => {
        Object.defineProperty(gl, "createTransformFeedback", { value: create });
        return null;
      },
    });
  });
  await page.locator("#simulation").selectOption("physarum");
  await page.locator("#retry").click();
  await expect(page.locator("#retry")).toBeHidden();
  await expect(page.locator("#count")).toHaveValue("1000000");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
test("switching during context loss restores matching defaults", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const ext = canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!ext) throw new Error("Missing context loss extension");
    const lost = new Promise((resolve) =>
      canvas.addEventListener("webglcontextlost", resolve, { once: true }),
    );
    ext.loseContext();
    await lost;
    const menu = document.querySelector<HTMLSelectElement>("#simulation");
    if (!menu) throw new Error("Missing mode selector");
    menu.value = "physarum";
    menu.dispatchEvent(new Event("change"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    ext.restoreContext();
  });
  await expect(page.locator("#count")).toHaveValue("1000000");
  await expect(page.locator("#decay")).toHaveValue("90");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
