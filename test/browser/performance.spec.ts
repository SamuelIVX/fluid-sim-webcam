// The disclosure must remain private, optional and independent of playback.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

for (const [route, backend] of [
  ["./", "CPU"],
  ["./gpu.html", "WebGL2"],
] as const) {
  test(`privateSummary and visibilityReset on ${backend}`, async ({ page }) => {
    await page.setViewportSize({ width: 320, height: 840 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    const panel = page.locator("#performance"),
      toggle = panel.locator("summary"),
      title = panel.locator("strong");
    await expect(panel).not.toHaveAttribute("open", "");
    const requests: string[] = [];
    page.on("request", (r) => requests.push(r.url()));
    await toggle.press("Enter");
    await expect(title).toContainText("Unavailable");
    await expect(panel).toContainText(backend);
    await expect(panel).toContainText(
      backend === "CPU" ? "20 sweeps" : "30 sweeps",
    );
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await page.locator("#pause").click();
    await expect(title).toContainText("FPS");
    await page.evaluate(() =>
      document.dispatchEvent(new Event("visibilitychange")),
    );
    await expect(title).toContainText("0/300");
    await expect(title).toContainText("FPS");
    const [download] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#save-performance").click(),
    ]);
    const summary = JSON.parse(await readFile(await download.path(), "utf8"));
    expect(summary).toMatchObject({
      version: 1,
      workload: { backend },
      intervalMs: { median: expect.any(Number) },
      fps: expect.any(Number),
    });
    expect(JSON.stringify(summary)).not.toMatch(
      /renderer|landmark|timestamp|events|image|recording|userAgent|seed/i,
    );
    expect(requests).toEqual([]);
    await page.locator("#pause").click();
    await expect(title).toContainText("0/300");
    if (backend === "WebGL2") {
      await page.locator("#simulation").selectOption("grayscott");
      await expect(panel).toContainText("RG16F");
      await expect(panel).not.toContainText("sweeps");
    }
    await page.locator("#pause").click();
    await expect(title).toContainText("FPS");
    await toggle.press("Space");
    await expect(title).toBeHidden();
    const previous = await title.textContent();
    await page.waitForTimeout(550);
    expect(await title.textContent()).toBe(previous);
    await toggle.press("Enter");
    await page.locator("#reset-performance").click();
    await expect(title).toContainText("0/300");
  });
}

test("automatic refresh stays within four updates per second", async ({
  page,
}) => {
  await page.goto("./");
  await page.locator("#performance summary").click();
  const count = await page
    .locator("#performance strong")
    .evaluate(async (title) => {
      let changes = 0;
      const observer = new MutationObserver(() => changes++);
      observer.observe(title, { childList: true });
      await new Promise((resolve) => setTimeout(resolve, 940));
      observer.disconnect();
      return changes;
    });
  expect(count).toBeGreaterThan(0);
  expect(count).toBeLessThanOrEqual(4);
});
