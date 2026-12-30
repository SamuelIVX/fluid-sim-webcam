// Use the Vite fixture page to exercise native capture outside the canvas.
import { expect, test } from "@playwright/test";
import type { ControlSample } from "../../src/tracking/InputPipeline";

test("a drag outside the canvas stays captured until release", async ({
  page,
}) => {
  await page.goto("./");
  await page.evaluate(async () => {
    const { InputPipeline } = await import(
      "../../src/tracking/InputPipeline.ts" as string
    );
    const pipeline = new InputPipeline(128, 128);
    const canvas = document.createElement("canvas");
    canvas.style.cssText =
      "position:fixed;left:20px;top:40px;width:200px;height:100px";
    document.body.append(canvas);
    const samples: ControlSample[] = [];
    Object.assign(window, { samples });
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "lostpointercapture",
    ] as const) {
      canvas.addEventListener(type, (e) => {
        const sample = pipeline.pointerEvent(canvas, e);
        if (sample) samples.push(sample);
      });
    }
  });
  await page.mouse.move(120, 90);
  await page.mouse.down();
  await page.mouse.move(300, 20);
  await page.mouse.up();
  await page.mouse.move(100, 100);
  const samples = await page.evaluate(() => Reflect.get(window, "samples"));
  expect(samples).toMatchObject([
    { strokeStart: true, gridPos: { x: 64, y: 64 } },
    { strokeStart: false, gridPos: { x: 128, y: 128 } },
    { active: false, gridVel: { x: 0, y: 0 } },
  ]);
});
