// Decode exports on Chromium. Keep the large hardware run outside routine CI.
import { expect, test } from "@playwright/test";

for (const format of ["png", "webm"] as const) {
  const large = process.env.EXPORT_2048 === "1" && format === "webm";
  test(`exportFrames ${format}`, async ({ page }) => {
    test.setTimeout(300000);
    await page.goto("./");
    const result = await page.evaluate(
      async ({ format, large }) =>
        (await import("./exportFixture.ts" as string)).renderFrames(
          format,
          large,
        ),
      { format, large },
    );
    const count = large ? 120 : 3;
    console.log({
      count: result.frames.length,
      duration: result.duration,
      bytes: result.bytes,
      ms: result.ms,
    });
    expect(result.frames).toHaveLength(count);
    expect(Math.abs(result.duration - count / 60)).toBeLessThanOrEqual(0.001);
    for (let k = 0; k < count; k++)
      expect(Math.abs(result.frames[k] - k / 60)).toBeLessThanOrEqual(0.001);
  });
}
test("gradientReplay preserves live fields and export pixels when the catalog changes", async ({
  page,
}) => {
  await page.goto("./");
  const { live, replays, frames } = await page.evaluate(async () =>
    (await import("./replay.ts" as string)).compareReplay(true),
  );
  expect(live).toHaveLength(5);
  expect(new Set(live).size).toBeGreaterThan(2);
  expect(replays).toEqual([live, live]);
  expect(new Set(frames[0]).size).toBeGreaterThan(2);
  expect(frames[1]).toEqual(frames[0]);
});
test("sameBackendReplay preserves every field hash across a pause and delayed replay", async ({
  page,
}) => {
  await page.goto("./");
  const { live, replays } = await page.evaluate(async () =>
    (await import("./replay.ts" as string)).compareReplay(),
  );
  expect(live).toHaveLength(5);
  expect(new Set(live).size).toBeGreaterThan(2);
  expect(replays).toEqual([live, live]);
});

test("v6Replay accepts a scaled force beyond the live slider maximum", async ({
  page,
}) => {
  await page.goto("./");
  const { strengths, replays } = await page.evaluate(async () =>
    (await import("./replay.ts" as string)).compareReplay(true, true, 2),
  );
  const scaled = [0.5, 8, 0, 0, 0];
  expect(strengths).toEqual([0.25, 4, 0, 0, 0, ...scaled, ...scaled]);
  expect(replays[0]).toEqual(replays[1]);
});

for (const source of ["2d", "webgl2"] as const)
  test(`decodedTickContent ${source} across complete and partial VP9 batches`, async ({
    page,
  }) => {
    await page.goto("./");
    const expected = [
      "100000",
      "010000",
      "001000",
      "000100",
      "000010",
      "000001",
    ];
    for (let count = 1; count <= 6; count++) {
      const frames = await page.evaluate(
        async ({ count, source }) =>
          (await import("./exportFixture.ts" as string)).decodedTickContent(
            count,
            source,
          ),
        { count, source },
      );
      expect(frames).toEqual(expected.slice(0, count));
    }
  });

test("v6Replay matches live hashes across precision switches and gradient edits", async ({
  page,
}) => {
  await page.goto("./");
  const { live, replays } = await page.evaluate(async () =>
    (await import("./replay.ts" as string)).compareReplay(true, true),
  );
  expect(live).toHaveLength(5);
  expect(new Set(live).size).toBeGreaterThan(2);
  expect(replays).toEqual([live, live]);
});
