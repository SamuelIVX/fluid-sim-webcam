// Exercise the real Pages paths, including a narrow header and keyboard navigation.
import { expect, test } from "@playwright/test";

test("engine switch and icon work under the Pages base path", async ({
  page,
  request,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  for (const [current, destination] of [
    ["CPU", "WebGL2"],
    ["WebGL2", "CPU"],
  ] as const) {
    const nav = page.getByRole("navigation", { name: "Simulation engine" });
    await expect(nav.locator('[aria-current="page"]')).toHaveText(current);
    const link = nav.getByRole("link", { name: destination, exact: true });
    await expect(nav.getByRole("link")).toHaveCount(1);
    await expect(
      page.getByRole("link", { name: /project specifications|demo/i }),
    ).toHaveCount(0);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      "content",
      "#091519",
    );
    const icon = page.locator('link[rel="icon"]');
    await expect(icon).toHaveAttribute("href", "/fluid-sim-webcam/swirl.svg");
    const response = await request.get("./swirl.svg");
    expect(response.status()).toBe(200);
    expect(response.headers()["content-type"]).toContain("image/svg+xml");
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(320);
    await expect(page.locator("figure")).toBeInViewport({ ratio: 0.9 });
    await page.keyboard.press("Tab");
    await expect(link).toBeFocused();
    await expect(link).toHaveCSS("outline-style", "solid");
    await page.keyboard.press("Enter");
    await expect(nav.locator('[aria-current="page"]')).toHaveText(destination);
  }
  await page.goBack();
  await expect(page.locator("h1")).toHaveText("Ink studio");
});
