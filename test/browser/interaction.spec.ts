// Read displayed pixels during the draw, before Chromium discards the back buffer.
import { expect, type Page, test } from "@playwright/test";

async function tank(page: Page) {
  await page.addInitScript(() => {
    // Advance the studio on demand. Keep native input, video and worker clocks.
    // Continuous SwiftShader draws can otherwise advance or discard ticks while
    // Playwright is waiting for the renderer to return control.
    let pending: FrameRequestCallback[] = [];
    window.requestAnimationFrame = (callback) => pending.push(callback);
    function frame(ms: number) {
      const callbacks = pending;
      pending = [];
      for (const callback of callbacks) callback(ms);
    }
    let last = 0;
    let pointerTime = 0;
    window.addEventListener("pointermove", (event) => {
      if (event.buttons === 1 && event.target instanceof HTMLCanvasElement)
        pointerTime = event.timeStamp;
    });
    Object.assign(window, {
      paintTick() {
        // Use the drag timestamp even if the test driver resumes much later.
        const now = Math.max(last, pointerTime || performance.now());
        pointerTime = 0;
        frame(now);
        last = now + 1000 / 60;
        frame(last);
        const gl = document.querySelector("canvas")?.getContext("webgl2");
        if (!gl) throw new Error("Missing drawing context");
        const redAt = (x: number) => {
          const pixel = new Uint8Array(4);
          gl.readPixels(x, 384, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          return pixel[0];
        };
        return { center: redAt(384), hand: redAt(576) };
      },
    });
  });
  await page.goto("./gpu.html");
  await page.locator("#clear").click();
  await page.locator("#scheme").selectOption("fixed");
  await page.locator("#radius").fill("3");
}
const paintTick = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "paintTick")());
async function draw(page: Page) {
  const canvas = page.locator("canvas");
  const rect = await canvas.boundingBox();
  if (!rect) throw new Error("Missing tank");
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  await page.mouse.move(x - rect.width * 0.04, y);
  await page.mouse.down();
  await page.mouse.move(x, y, { steps: 6 });
  expect((await paintTick(page)).center).toBeGreaterThan(100);
  await page.mouse.up();
  await expect(page.locator("#mode")).toHaveText("Pointer");
}
for (const error of ["NotAllowedError", "NotFoundError"]) {
  test(`pointerFallback before opt-in and after ${error}`, async ({ page }) => {
    await page.addInitScript((name) => {
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => {
          throw new DOMException("test", name);
        },
      });
    }, error);
    await tank(page);
    await draw(page);
    await page.locator("#clear").click();
    await page.locator("#camera").click();
    await expect(page.locator("#camera-status")).toContainText(
      error === "NotFoundError" ? "No camera" : "denied",
    );
    await draw(page);
  });
}
for (const slow of [false, true]) {
  test(
    slow
      ? "pointerFallback during slow detection"
      : "a mirrored fingertip paints the canvas and dragging takes over",
    async ({ page }) => {
      await page.addInitScript(() => {
        Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
          value: async () => {
            const c = document.createElement("canvas");
            const ctx = c.getContext("2d");
            setInterval(() => ctx?.fillRect(0, 0, 100, 100), 33);
            return c.captureStream(30);
          },
        });
      });
      await page.route("**/inference.worker-*.js", (r) =>
        r.fulfill({
          contentType: "text/javascript",
          body: `
 postMessage({type:'ready'});
 onmessage=({data})=>{
 data.image.close();
 if(!${slow})postMessage({type:'result',timestampMs:data.timestampMs,landmarks:[Array(21).fill({x:.25,y:.5,z:0})]})
 }`,
        }),
      );
      await tank(page);
      await page.locator("#camera").click();
      await expect(page.locator("video")).toBeVisible();
      if (!slow) {
        await expect(page.locator("#mode")).toHaveText("Index finger");
        const pixels = await paintTick(page);
        expect(pixels.hand).toBeGreaterThan(100);
        expect(pixels.center).toBe(0);
        await page.locator("#decay").fill("99");
        await page
          .locator("canvas")
          .evaluate(async (canvas: HTMLCanvasElement) => {
            const ext = canvas
              .getContext("webgl2")
              ?.getExtension("WEBGL_lose_context");
            if (!ext) throw new Error("Missing context loss extension");
            const lost = new Promise((resolve) =>
              canvas.addEventListener("webglcontextlost", resolve, {
                once: true,
              }),
            );
            ext.loseContext();
            await lost;
            document.getElementById("retry")?.click();
            await new Promise((resolve) => setTimeout(resolve, 100));
            ext.restoreContext();
          });
        await expect(page.locator("#step")).toBeEnabled();
        await expect(page.locator("#radius")).toHaveValue("3");
        await expect(page.locator("#decay")).toHaveValue("99");
        await expect
          .poll(async () => (await paintTick(page)).hand)
          .toBeGreaterThan(100);
      }
      await draw(page);
      await page.locator("#camera").click();
    },
  );
}

for (const action of ["increase radius", "clear tank"]) {
  test(`dismiss a rejected stroke warning on ${action}`, async ({ page }) => {
    await tank(page);
    const radius = page.locator("#radius");
    await radius.fill("0.2");
    const box = await page.locator("canvas").boundingBox();
    if (!box) throw new Error("Missing tank");
    // A single diagonal jump at this radius requires more than 512 centers.
    await page.mouse.move(box.x + box.width * 0.1, box.y + box.height * 0.1);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * 0.9, box.y + box.height * 0.9);
    await page.mouse.up();
    await paintTick(page);
    const warning = page.locator("#warning");
    await expect(warning).toContainText("512-center");
    if (action === "increase radius") await radius.fill("1");
    else await page.locator("#clear").click();
    await expect(warning).toBeEmpty();
  });
}
