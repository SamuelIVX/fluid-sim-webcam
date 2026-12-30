// Read displayed pixels during the draw, before Chromium discards the back buffer.
import { expect, type Page, test } from "@playwright/test";

async function tank(page: Page) {
  await page.addInitScript(() => {
    const gl = WebGL2RenderingContext.prototype,
      draw = gl.drawArrays,
      bind = gl.bindFramebuffer;
    // Track the draw target without synchronizing every solver pass with the GPU.
    const offscreen = new WeakSet<WebGL2RenderingContext>();
    gl.bindFramebuffer = function (target, buffer) {
      bind.call(this, target, buffer);
      if (target === this.READ_FRAMEBUFFER) return;
      if (buffer) offscreen.add(this);
      else offscreen.delete(this);
    };
    gl.drawArrays = function (...args) {
      draw.apply(this, args);
      if (this.drawingBufferWidth !== 768 || offscreen.has(this)) return;
      const pixel = new Uint8Array(4);
      this.readPixels(384, 384, 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel);
      Reflect.set(window, "rgb", Array.from(pixel.slice(0, 3)));
      this.readPixels(576, 384, 1, 1, this.RGBA, this.UNSIGNED_BYTE, pixel);
      Reflect.set(window, "handRed", pixel[0]);
    };
  });
  await page.goto("./gpu.html");
  await page.locator("#clear").click();
  await page.locator("#scheme").selectOption("fixed");
  await page.locator("#radius").fill("3");
}
const red = (page: Page) =>
  page.evaluate(() => Reflect.get(window, "rgb")?.[0]);
async function draw(page: Page) {
  const canvas = page.locator("canvas");
  const rect = await canvas.boundingBox();
  if (!rect) throw new Error("Missing tank");
  const x = rect.x + rect.width / 2,
    y = rect.y + rect.height / 2;
  await page.mouse.move(x - rect.width * 0.04, y);
  await page.mouse.down();
  // Exercise a real drag across the probe, including on low-cadence renderers.
  await page.mouse.move(x, y, { steps: 6 });
  let offset = 1;
  await expect
    .poll(
      async () => {
        await page.mouse.move(x + offset, y);
        offset = -offset;
        return red(page);
      },
      { intervals: [50] },
    )
    .toBeGreaterThan(100);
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
        await expect
          .poll(() => page.evaluate(() => Reflect.get(window, "handRed")))
          .toBeGreaterThan(100);
        expect(await red(page)).toBe(0);
      }
      await draw(page);
      await page.locator("#camera").click();
    },
  );
}
