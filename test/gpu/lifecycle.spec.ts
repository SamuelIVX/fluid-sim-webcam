// Resource ownership gates run in software Chromium, with no performance threshold.
import { expect, test } from "@playwright/test";

for (const disableBlend of [false, true])
  test(`disposeEveryCycle releases all supported modes and exports (disable blend: ${disableBlend})`, async ({
    page,
  }) => {
    await page.goto("./");
    const { modes, counts, blend } = await page.evaluate(
      async (disableBlend) => {
        if (disableBlend) {
          const proto = WebGL2RenderingContext.prototype;
          const original = proto.getExtension;
          proto.getExtension = function (
            this: WebGL2RenderingContext,
            name: string,
          ) {
            return name === "EXT_float_blend"
              ? null
              : Reflect.apply(original, this, [name]);
          } as typeof original;
        }
        return (await import("./lifecycle.ts" as string)).cycles();
      },
      disableBlend,
    );
    if (disableBlend) expect(blend).toBe(false);
    expect(modes).toEqual(
      blend
        ? ["fluid", "grayscott", "physarum", "lsystem"]
        : ["fluid", "grayscott", "lsystem"],
    );
    if (blend) expect(counts.TransformFeedback.created).toBeGreaterThan(0);
    else expect(counts.TransformFeedback.created).toBe(0);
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
