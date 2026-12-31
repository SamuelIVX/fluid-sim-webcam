// Browser-only checks require real render targets and readbacks.

import { expect, test } from "@playwright/test";
import { cpuCorner, samples } from "../cpu/corners";

test.beforeEach(async ({ page }) => {
  await page.goto("./");
});
test("probeFormats and isolated advection", async ({ page }) => {
  const errors = await page.evaluate(async () =>
    (await import("./fixtures.ts" as string)).advectionProbe(),
  );
  console.log(errors);
  for (const row of errors) expect(row.max).toBeLessThanOrEqual(0.001);
});
test("cpuGpuParity and stageTrace", async ({ page }) => {
  const { error, ...device } = await page.evaluate(async () =>
    (await import("./fixtures.ts" as string)).trajectory(),
  );
  console.log(device, error);

  expect(error).toBeLessThanOrEqual(0.02);
});
if (process.env.GPU_HARDWARE === "1") {
  test("gpuFrameBudget", async ({ page }) => {
    const result = await page.evaluate(async () =>
      (await import("./fixtures.ts" as string)).budget(),
    );
    console.log(result);
    expect(result.renderer).not.toMatch(/swiftshader/i);
    expect(result.frames).toBe(300);
    expect(result.median).toBeLessThanOrEqual(16.6);
  });
}
if (process.env.GPU_SOAK === "1") {
  test("gpuSoak", async ({ page }) => {
    test.setTimeout(1200000);
    page.on("console", (msg) => console.log(msg.text()));
    const report = await page.evaluate(async () =>
      (await import("./fixtures.ts" as string)).soak(),
    );
    console.log(report);
    expect(report.ticks).toBe(10000);
    expect(report.cycles).toHaveLength(10);
  });
}
test("gpuResidual, isolated divergence and diffusion, noFeedback and snapshotLifetime", async ({
  page,
}) => {
  const r = await page.evaluate(async () =>
    (await import("./operators.ts" as string)).operators(),
  );
  console.log(r);
  expect(r.error).toBeLessThanOrEqual(0.001);
  expect(r.diffusionError).toBeLessThanOrEqual(0.001);
  expect(r.before).toBeCloseTo(0.00125, 5);
  expect(r.after).toBeLessThan(r.before);
  expect(r.after).toBeLessThanOrEqual(0.01);
  expect(r).toMatchObject({
    feedback: true,
    retained: true,
    unchanged: true,
    tick: 1,
    consumed: true,
  });
});
test("upsample four-value fixture", async ({ page }) => {
  const error = await page.evaluate(async () =>
    (await import("./operators.ts" as string)).display(),
  );
  expect(error).toBeLessThanOrEqual(1 / 255);
});
for (const mode of ["fallback", "unsupported", "compile"] as const)
  test(`pressureFallback and failedInit ${mode}`, async ({ page }) => {
    const result = await page.evaluate(
      async (mode) =>
        (await import("./operators.ts" as string)).failedInit(mode),
      mode,
    );
    expect(result.leaked).toBe(false);
    if (mode === "fallback")
      expect(result).toMatchObject({ warnings: 1, fallback: true, error: "" });
    else
      expect(result.error).toContain(
        mode === "compile" ? "advect compile" : "Framebuffer",
      );
  });
test("restoreGraphics", async ({ page }) => {
  const result = await page.evaluate(async () =>
    (await import("./operators.ts" as string)).restore(),
  );
  expect(result).toEqual({
    events: ["ready", "lost", "ready"],
    stopped: true,
    reset: true,
    blank: true,
  });
});

test("gpuSoak reports the first overflowing intermediate texture", async ({
  page,
}) => {
  await expect(
    page.evaluate(async () =>
      (await import("./fixtures.ts" as string)).soak(65504),
    ),
  ).rejects.toThrow("tick 1 draw 0 velocity splat invalid");
});

test("trajectory rejects nonfinite dye even when velocity is valid", async ({
  page,
}) => {
  await expect(
    page.evaluate(async () => {
      const prototype = WebGL2RenderingContext.prototype;
      const original = prototype.shaderSource;
      prototype.shaderSource = function (shader, source) {
        // Leave the startup probe and velocity advection unchanged.
        const faulty = source.replace(
          "if (vectorField) result.xy",
          "if (!vectorField && decay < 1.0) result.g = uintBitsToFloat(0x7fc00000u); if (vectorField) result.xy",
        );
        original.call(this, shader, faulty);
      };
      return (await import("./fixtures.ts" as string)).trajectory();
    }),
  ).rejects.toThrow("tick 1 dye advection");
});

test("gaussianRadius, dyeDecay and displayRgb", async ({ page }) => {
  const r = await page.evaluate(async () =>
    (await import("./operators.ts" as string)).ink(),
  );
  expect(r.peak).toBe(1);
  expect(r.edge).toBeCloseTo(Math.exp(-1), 3);
  expect(Math.abs(r.decayed - 0.995)).toBeLessThanOrEqual(0.001);
  expect(r.kept).toBe(r.decayed);
  for (const [i, level] of [127.5, 127.5, 63.75, 255].entries())
    expect(Math.abs(r.pixel[i] - level)).toBeLessThanOrEqual(1);
});

test("tickAssignment matches dye and velocity fields at 30 and 60 Hz", async ({
  page,
}) => {
  expect(
    await page.evaluate(async () =>
      (await import("./operators.ts" as string)).schedules(),
    ),
  ).toBe(true);
});
test("switchResources keeps one set of live WebGL targets through switches and resize", async ({
  page,
}) => {
  const { snapshots, remaining } = await page.evaluate(async () =>
    (await import("./operators.ts" as string)).switchResources(),
  );
  expect(snapshots).toHaveLength(5);
  for (const counts of snapshots) expect(counts).toEqual([7, 7, 7]);
  expect(remaining).toEqual([0, 0, 0]);
});

test("diagonalCornerParity verifies both precisions against the oracle and CPU", async ({
  page,
}) => {
  const results = await page.evaluate(async () =>
    (
      (await import("./operators.ts" as string)) as typeof import("./operators")
    ).cornerProbe(),
  );
  expect(results.map((r) => r.precision)).toEqual(["f16", "f32"]);
  for (const { precision, rows } of results) {
    expect(rows).toHaveLength(12);
    for (const [index, s] of samples.entries()) {
      const cpu = cpuCorner(s);
      const gpu = rows[index];
      if (!gpu) throw new Error("Missing sample");
      for (const field of ["u", "v", "scalar"] as const) {
        const label = `${precision} (${s.x},${s.y}) ${s.wall} ${field} sample ${index}`;
        expect(
          Math.abs(cpu[field] - s.expected[field]),
          `CPU f32 ${label}`,
        ).toBeLessThanOrEqual(0.001);
        expect(
          Math.abs(gpu[field] - s.expected[field]),
          `GPU ${label}`,
        ).toBeLessThanOrEqual(0.001);
        expect(
          Math.abs(cpu[field] - gpu[field]),
          `CPU/GPU ${label}`,
        ).toBeLessThanOrEqual(0.001);
      }
    }
  }
});
