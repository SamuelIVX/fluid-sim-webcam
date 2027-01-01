// Opt in with a local copy of the pinned MediaPipe two-hand fixture.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const fixture = process.env.HAND_FIXTURE;
if (fixture && process.env.GPU_HARDWARE === "1") {
  for (const mode of ["off", "worker", "main"] as const)
    test(`tracking comparison ${mode}`, async ({ page }) => {
      const data = await readFile(fixture);
      expect(createHash("sha256").update(data).digest("hex")).toBe(
        "4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f",
      );
      await page.goto("./");
      const result = await page.evaluate(
        async ({ source, mode }) =>
          (await import("./trackingBenchmark.ts" as string)).compare(
            source,
            mode,
          ),
        { source: `data:image/jpeg;base64,${data.toString("base64")}`, mode },
      );
      console.log(JSON.stringify(result));
      expect(result.renderer).not.toMatch(/swiftshader/i);
      expect(result.frames).toBe(300);
      if (mode !== "off") {
        expect(result.two).toBeGreaterThan(0);
        expect(result.inferenceMs?.samples).toBeGreaterThan(0);
        expect(result.submitMs?.samples).toBeGreaterThan(0);
      }
    });
}

if (process.env.GPU_HARDWARE === "1" && process.env.RECOVERY_STUDY === "1") {
  test.use({
    launchOptions: {
      ignoreDefaultArgs: [
        "--disable-backgrounding-occluded-windows",
        "--disable-background-timer-throttling",
        "--disable-renderer-backgrounding",
      ],
    },
  });
  test("workerRecoveryStudy across a hidden Chrome tab", async ({ page }) => {
    await page.goto("./");
    await page.evaluate(async () => {
      const { HandTracker } = (await import(
        "../../src/tracking/HandTracker.ts" as string
      )) as typeof import("../../src/tracking/HandTracker");
      const source = document.createElement("canvas");
      source.width = 640;
      source.height = 480;
      const ctx = source.getContext("2d");
      if (!ctx) throw new Error("No generator");
      const video = document.createElement("video");
      video.muted = true;
      document.body.append(video);
      const stream = source.captureStream(30);
      Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
        value: async () => stream,
      });
      const timer = setInterval(() => ctx.fillRect(0, 0, 640, 480), 33);
      const visibility: string[] = [],
        errors: string[] = [],
        losses: number[] = [];
      let ready = 0,
        count = 0,
        stale = 0,
        cutoff = -Infinity;
      document.addEventListener("visibilitychange", () =>
        visibility.push(document.visibilityState),
      );
      const tracker = new HandTracker(video, {
        onReady() {
          ready = performance.now();
        },
        onFrame(frame) {
          if (frame.timestampMs <= cutoff) stale++;
          count++;
        },
        onInactive() {
          cutoff = performance.now();
          losses.push(Math.round(cutoff - ready));
        },
        onError(message) {
          errors.push(message);
        },
      });
      Object.assign(window, {
        count: () => count,
        finish() {
          const elapsedMs = Math.round(performance.now() - ready);
          tracker.dispose();
          clearInterval(timer);
          return {
            visibility,
            elapsedMs,
            count,
            stale,
            errors,
            losses,
            released: !stream.active,
          };
        },
      });
      await tracker.start();
    });
    const count = () =>
      page.evaluate(() => Number(Reflect.get(window, "count")()));
    await expect.poll(count, { timeout: 30000 }).toBeGreaterThanOrEqual(30);
    const before = await count();
    const other = await page.context().newPage();
    try {
      await other.bringToFront();
      await new Promise((resolve) => setTimeout(resolve, 1200));
    } finally {
      await other.close();
      await page.bringToFront();
    }
    const returned = await count();
    await expect.poll(count, { timeout: 8000 }).toBeGreaterThan(returned + 30);
    const result = await page.evaluate(() => Reflect.get(window, "finish")());
    console.log(JSON.stringify({ before, returned, ...result }));
    expect(result).toMatchObject({
      errors: [],
      released: true,
      stale: 0,
    });
    test.skip(
      !result.visibility.includes("hidden"),
      "No hidden event observed. Exclude this pairing from visibility comparisons.",
    );
    expect(result.visibility).toEqual(["hidden", "visible"]);
  });
}
