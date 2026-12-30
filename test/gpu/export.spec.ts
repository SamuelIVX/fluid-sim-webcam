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
    expect(result.duration).toBeCloseTo(count / 60, 2);
    for (let k = 0; k < count; k++)
      expect(result.frames[k]).toBeCloseTo(k / 60, 2);
  });
}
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
