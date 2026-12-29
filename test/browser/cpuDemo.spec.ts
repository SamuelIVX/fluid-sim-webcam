// Exercise mouse input and frozen field comparisons on the built Pages app.
import { expect, test } from "@playwright/test";

test("dragging stirs a cleared tank and paused views share a tick", async ({
  page,
}) => {
  await page.goto("./");
  const canvas = page.locator("canvas");
  const pixels = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  await page.getByText("Clear", { exact: true }).click();
  const empty = await pixels();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Tank missing");
  const { x, y, width: w } = box;
  await page.mouse.move(x + w * 0.25, y + w * 0.5);
  await page.mouse.down();
  const start = Date.now();
  await page.mouse.move(x + w * 0.6, y + w * 0.3, { steps: 8 });
  await page.mouse.up();
  await expect.poll(pixels).not.toBe(empty);
  console.log("128² drag through first observed dye (ms)", Date.now() - start);
  const dye = await pixels();
  await expect.poll(pixels).not.toBe(dye);
  await page.getByText("Pause", { exact: true }).click();
  const tick = await page.locator("#tick").textContent();
  const frames = new Set();
  for (const view of ["dye", "speed", "before", "after", "pressure"]) {
    await page.locator("select").selectOption(view);
    frames.add(await pixels());
    expect(await page.locator("#tick").textContent()).toBe(tick);
  }
  expect(frames.size).toBe(5);
  await page.getByText("Resume", { exact: true }).click();
  await expect(page.locator("#tick")).not.toHaveText(String(tick));
});

test("reduced motion starts paused with keyboard controls", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto("./");
  await expect(page.getByText("Resume", { exact: true })).toBeVisible();
  await page.getByText("Clear", { exact: true }).press("Enter");
  await expect(page.locator("#tick")).toHaveText("Tick 0");
  await page.getByText("Stir", { exact: true }).press("Enter");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(360);
});

test("losing the primary button stops a captured stroke", async ({ page }) => {
  await page.goto("./");
  await page.getByText("Clear", { exact: true }).click();
  const canvas = page.locator("canvas");
  await canvas.hover();
  await page.mouse.down();
  const captured = await canvas.evaluate((c: HTMLCanvasElement) => {
    // Chromium uses pointer 1 for the mouse. A chorded release is a move.
    if (!c.hasPointerCapture(1)) throw new Error("Mouse capture missing");
    c.dispatchEvent(
      new PointerEvent("pointermove", {
        pointerId: 1,
        pointerType: "mouse",
        buttons: 2,
      }),
    );
    return c.hasPointerCapture(1);
  });
  await page.mouse.up();
  expect(captured).toBe(false);
});
