// Resource ownership gates run in software Chromium, with no performance threshold.
import { expect, test } from "@playwright/test";

test("disposeEveryCycle releases all modes, exports and failed initializations", async ({
  page,
}) => {
  await page.goto("./");
  const { modes, counts } = await page.evaluate(async () =>
    (await import("./lifecycle.ts" as string)).cycles(),
  );
  expect(modes).toEqual(["fluid", "grayscott", "physarum", "lsystem"]);
  expect(counts.Writer).toEqual({ created: 11, released: 11 });
  expect(counts.VideoEncoder.created).toBeGreaterThanOrEqual(10);
  for (const key of [
    "VideoFrame",
    "Program",
    "Texture",
    "Shader",
    "Framebuffer",
    "Buffer",
    "VertexArray",
    "TransformFeedback",
  ])
    expect(counts[key].created).toBeGreaterThan(0);
});

test("tracking stop and disposal release generated tracks and workers", async ({
  page,
}) => {
  await page.goto("./");
  const counts = await page.evaluate(async () =>
    (await import("./lifecycle.ts" as string)).cameraCycles(),
  );
  for (const key of ["Worker", "Track"])
    expect(counts[key]).toEqual({ created: 2, released: 2 });
});
