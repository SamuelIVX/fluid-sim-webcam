// Verify the production studio's local downloads and recovery paths.
import { readFile } from "node:fs/promises";
import { expect, type Page, test } from "@playwright/test";
import { validated } from "../../src/record/serialize";
import { clip } from "../record/fixture";

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(button).click(),
  ]);
  return JSON.parse(await readFile(await file.path(), "utf8"));
}
async function load(page: Page, data: unknown) {
  await page.setInputFiles("#motion-file", {
    name: "motion.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
}
test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("#session > summary").click();
});
test("diagnosticDownload is opt-in and reloads the recorded motion locally", async ({
  page,
}) => {
  await page.locator("#record").click();
  await expect(page.locator("#clear")).toBeDisabled();
  await page.locator("#radius").fill("1.5");
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page.locator("#record").click();
  const motion = validated(await download(page, "#save"));
  expect(motion.events).toContainEqual(
    expect.objectContaining({
      kind: "setting",
      key: "radiusFrac",
      value: 0.015,
    }),
  );
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.locator("#clip-tools summary").click();
  await expect(page.locator("#metadata")).not.toContainText("browser");
  await page.locator("#browser-info").check();
  await expect(page.locator("#metadata")).toContainText("browser");
  const info = await download(page, "#diagnostics");
  expect(info).toEqual({
    recording: motion,
    revision: expect.any(String),
    device: { browser: await page.evaluate(() => navigator.userAgent) },
  });
  expect(requests).toEqual([]);
  await load(page, info);
  await expect(page.locator("#session-status")).toContainText(
    `${motion.totalTicks} ticks`,
  );
});
test("invalid imports and cancelled replay leave the paused live tank intact", async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined }),
  );
  await load(page, clip(300));
  await load(page, { schemaVersion: 2 });
  const status = page.locator("#session-status");
  await expect(status).toContainText("schemaVersion");
  await page.locator("#webm").click();
  await expect(status).toContainText("Streaming file saves");
  await page.locator("#replay").click();
  await expect(page.locator("#progress")).toContainText("/ 300 frames");
  await page.locator("#cancel").click();
  await expect(status).toContainText("Cancelled");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  await load(page, clip());
  await page.locator("#replay").click();
  await expect(status).toContainText("Replay complete");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 2");
});
test("graphics loss seals the last completed tick", async ({ page }) => {
  await page.locator("#record").click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page
    .locator("canvas")
    .evaluate((c: HTMLCanvasElement) =>
      c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(),
    );
  await expect(page.locator("#record")).toBeDisabled();
  expect(validated(await download(page, "#save")).totalTicks).toBeGreaterThan(
    0,
  );
});
test("abortExport discards pending PNG writes on cancellation", async ({
  page,
}) => {
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: async () => ({
          async write() {
            document.body.dataset.written = "true";
            await new Promise<void>(() => {});
          },
          async close() {
            document.body.dataset.closed = "true";
          },
          async abort() {
            document.body.dataset.aborted = "true";
            await new Promise<void>(() => {});
          },
        }),
      }),
    });
  });
  await load(page, clip(120));
  await page.locator("#png").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-written", "true");
  await page.locator("#cancel").click();
  await expect(body).toHaveAttribute("data-aborted", "true");
  await expect(page.locator("#session-status")).toHaveText("Cancelled.");
  await expect(body).not.toHaveAttribute("data-closed", "true");
});
test("repeated replay preserves the live context and keyboard focus", async ({
  page,
}) => {
  await load(page, clip(2));
  const replay = page.locator("#replay");
  await expect(replay).toBeVisible();
  await replay.focus();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press("Enter");
    await expect(page.locator("#playback")).toBeHidden();
    await expect(page.locator("#session-status")).toHaveText(
      "Replay complete.",
    );
    await expect(replay).toBeFocused();
    await expect(page.locator("#record")).toBeEnabled();
  }
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
