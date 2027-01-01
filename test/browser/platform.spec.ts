// Opt-in compatibility smoke. Keep synthetic permission denial distinct from camera access.
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { validated } from "../../src/record/serialize";

if (process.env.PLATFORM_STUDY === "firefox") {
  test.use({ browserName: "firefox", launchOptions: { args: [] } });
  test("deviceMatrix Firefox capability and fallback", async ({
    page,
    browser,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addInitScript(() => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          throw new DOMException("Synthetic denial", "NotAllowedError");
        },
      });
    });
    await page.goto("./");
    await page.locator("#stir").click();
    await expect(page.locator("#tick")).toHaveText("Tick 2");
    await page.locator("#camera").click();
    await expect(page.locator("#camera-status")).toContainText("denied");
    await page.locator("nav a").click();
    await expect(page.locator("#status")).not.toHaveText("Checking WebGL2…");
    const features = await page.evaluate(async () => {
      const gl = document.querySelector("canvas")?.getContext("webgl2");
      const debug = gl?.getExtension("WEBGL_debug_renderer_info");
      return {
        gpu:
          gl?.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER) ??
          null,
        blend: !!gl?.getExtension("EXT_float_blend"),
        picker: "showSaveFilePicker" in window,
        vp9:
          typeof VideoEncoder !== "undefined" &&
          (
            await VideoEncoder.isConfigSupported({
              codec: "vp09.00.51.08",
              width: 2048,
              height: 2048,
              framerate: 60,
              bitrate: 12000000,
            })
          ).supported,
      };
    });
    const report = {
      browser: browser.version(),
      ...features,
      graphics: await page.locator("#status").innerText(),
      modes: [] as string[],
      physarumUnavailable: null as string | null,
    };
    if (await page.locator("#pause").isDisabled()) {
      await expect(page.locator("#retry")).toBeVisible();
      await page.locator("nav a").click();
      await expect(page.locator("#stir")).toBeEnabled();
      console.log(JSON.stringify(report));
      return;
    }
    for (const id of ["grayscott", "physarum", "lsystem", "fluid"]) {
      if (
        id === "physarum" &&
        (await page
          .locator('#simulation option[value="physarum"]')
          .isDisabled())
      ) {
        const reason = page.locator("#swarm-support");
        await expect(reason).toBeVisible();
        await expect(reason).toContainText("Physarum unavailable.");
        report.physarumUnavailable = await reason.innerText();
        continue;
      }
      await page.locator("#simulation").selectOption(id);
      await page.locator("#step").click();
      await expect(page.locator("#pause")).toBeEnabled();
      report.modes.push(id);
    }
    await page.locator("#session > summary").click();
    await page.locator("#record").click();
    await page.locator("#pause").click();
    const canvas = page.locator("figure canvas");
    await canvas.hover();
    await page.mouse.down();
    await canvas.hover({ position: { x: 85, y: 115 } });
    await page.mouse.up();
    await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
    await page.locator("#record").click();
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.locator("#save").click(),
    ]);
    const data = validated(
      JSON.parse(await readFile(await file.path(), "utf8")),
    );
    expect(data.events.some((e) => e.kind === "control" && e.active)).toBe(
      true,
    );
    await page.locator("#replay").click();
    await expect(page.locator("#session-status")).toContainText(
      "Replay complete",
      { timeout: 15000 },
    );
    if (!features.picker) {
      await page.locator("#webm").click();
      await expect(page.locator("#session-status")).toContainText(
        "save motion JSON",
      );
    }
    console.log(
      JSON.stringify({ ...report, ticks: data.totalTicks, replay: true }),
    );
  });
}
