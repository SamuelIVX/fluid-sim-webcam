// Use a generated video track. No test requests a physical camera.
import { expect, type Request, test } from "@playwright/test";
import { measure, withinBudget } from "../assetBudget";
import { watchPolicy } from "./policy";

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    const tracks: MediaStreamTrack[] = [];
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        const c = document.createElement("canvas");
        c.width = 640;
        c.height = 480;
        const ctx = c.getContext("2d");
        const stream = c.captureStream(30);
        tracks.push(...stream.getTracks());
        let n = 0;
        const timer = setInterval(() => {
          if (!stream.active) {
            clearInterval(timer);
            return;
          }
          if (ctx) {
            ctx.fillStyle = n++ % 2 ? "#351" : "#012";
            ctx.fillRect(0, 0, c.width, c.height);
          }
        }, 33);
        return stream;
      },
    });
    Object.assign(window, { tracks });
  });
});
test("localCapture defers detector downloads, detects empty frames and releases the stream", async ({
  page,
}) => {
  const check = await watchPolicy(page);
  const requests: Request[] = [];
  page.on("request", (r) => requests.push(r));

  await page.goto("./");
  const tracks = () =>
    page.evaluate(() =>
      Reflect.get(window, "tracks").map(
        (track: MediaStreamTrack) => track.readyState,
      ),
    );
  expect(await tracks()).toEqual([]);
  const initial = await measure(requests.splice(0));
  expect(withinBudget(initial, [], true)).toBe(true);
  await page.locator("#performance summary").click();
  await page.locator("#camera").click();
  await expect(page.locator("#camera-status")).toHaveText(
    "No hands detected.",
    { timeout: 20000 },
  );
  await expect(page.locator("video")).toBeVisible();
  expect(await tracks()).toEqual(["live"]);
  await expect(page.locator("#performance")).toContainText("results/s");
  await page.locator("#camera").click();
  expect(await tracks()).toEqual(["ended"]);
  await expect(page.locator("#performance")).not.toContainText("results/s");
  await expect(page.locator("video")).toBeHidden();
  const timing = await page.evaluate(() =>
    performance.getEntriesByType("resource").map((e) => ({
      name: e.name,
      encodedBodySize: (e as PerformanceResourceTiming).encodedBodySize,
    })),
  );
  const deferred = await measure(requests, timing);
  console.log("Cold shell / detector bytes", initial, deferred);
  expect(withinBudget(initial, deferred, true)).toBe(true);
  for (const file of [
    "HandTracker-",
    "inference.worker-",
    "hand_landmarker.task",
    "vision_wasm_module_internal.js",
    "vision_wasm_module_internal.wasm",
  ])
    expect(requests.some((r) => r.url().includes(file))).toBe(true);
  for (const r of requests) {
    expect(r.method()).toBe("GET");
    expect(new URL(r.url()).origin).toBe(new URL(page.url()).origin);
    expect(r.postData()).toBeNull();
    expect(new URL(r.url()).search).toBe("");
  }
  expect(
    await page.evaluate(async () => [
      localStorage.length,
      sessionStorage.length,
      await indexedDB.databases(),
      await caches.keys(),
    ]),
  ).toEqual([0, 0, [], []]);
  check();
});

test("blocked inference stops capture, keeps pointer controls usable and permits retry", async ({
  page,
}) => {
  await page.route(
    "**/inference.worker-*.js",
    (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: 'postMessage({type:"ready"});onmessage=()=>{}',
      }),
    { times: 1 },
  );
  await page.goto("./");
  const button = page.locator("#camera");
  await button.click();
  await expect(page.locator("video")).toBeVisible();
  await page.getByText("Clear", { exact: true }).click();
  const canvas = page.locator("canvas");
  const pixels = () => canvas.evaluate((c: HTMLCanvasElement) => c.toDataURL());
  const blank = await pixels();
  await canvas.hover();
  await page.mouse.down();
  const box = await canvas.boundingBox();
  if (!box) throw new Error("Missing CPU canvas");
  await page.mouse.move(box.x + box.width * 0.7, box.y + box.height * 0.4, {
    steps: 5,
  });
  await page.mouse.up();
  await expect.poll(pixels).not.toBe(blank);
  await expect(page.locator("#camera-status")).toContainText("timed out");
  await expect(button).toHaveText("Enable camera");
  expect(
    await page.evaluate(() => Reflect.get(window, "tracks")[0].readyState),
  ).toBe("ended");
  await button.click();
  await expect(page.locator("#camera-status")).toHaveText(
    "No hands detected.",
    { timeout: 20000 },
  );
  await button.click();
});
test("model failure releases the camera and explains fallback", async ({
  page,
}) => {
  await page.route("**/hand_landmarker.task", (r) => r.abort());
  await page.goto("./");
  await page.locator("#camera").click();
  await expect(page.locator("#camera-status")).toContainText(
    "Hand model could not load.",
    { timeout: 15000 },
  );
  expect(
    await page.evaluate(() => Reflect.get(window, "tracks")[0].readyState),
  ).toBe("ended");
  await expect(page.locator("#camera")).toHaveText("Enable camera");
});
