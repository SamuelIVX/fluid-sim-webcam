// Differential tests for the WebGL2 swarm.
import { expect, test } from "@playwright/test";

test("addDeposits counts overlapping points before weighting", async ({
  page,
}) => {
  await page.goto("./");
  expect(
    await page.evaluate(async () =>
      (await import("./physarum.ts" as string)).deposits(),
    ),
  ).toEqual([
    [2, 1],
    [2049, 1024.5],
    [2000000, 1000000],
  ]);
});
test("swarmBudget measures 300 completed frames", async ({ page }) => {
  test.skip(process.env.SWARM_BUDGET !== "1");
  await page.goto("./");
  const stats = await page.evaluate(async () =>
    (await import("./physarum.ts" as string)).budget(),
  );
  console.log(stats);
  expect(stats.renderer).not.toMatch(/swiftshader|llvmpipe/i);
  expect(stats.count).toBe(1000000);
  expect(stats.frames).toBe(300);
  expect(stats.median).toBeLessThanOrEqual(33.33);
});
test("steerAndWrap, trailMass, handBias and pointerSteering", async ({
  page,
}) => {
  await page.goto("./");
  const r = await page.evaluate(async () =>
    (await import("./physarum.ts" as string)).fixtures(),
  );
  function compare(
    actual: [number, number, number],
    x: number,
    y: number,
    angle: number,
  ) {
    const tau = 2 * Math.PI;
    const wrap = (x: number) => (x + 16) % 16;
    expect(Math.abs(actual[0] - wrap(x + Math.cos(angle)))).toBeLessThanOrEqual(
      0.0001,
    );
    expect(Math.abs(actual[1] - wrap(y + Math.sin(angle)))).toBeLessThanOrEqual(
      0.0001,
    );
    expect(
      Math.abs(((actual[2] - angle + 3 * Math.PI) % tau) - Math.PI),
    ).toBeLessThanOrEqual(0.0001);
  }
  compare(r.seams[0], 15.5, 8, 0);
  compare(r.seams[1], 8, 15.5, Math.PI / 2);
  compare(r.seams[2], 0.5, 8, Math.PI);
  compare(r.seams[3], 8, 0.5, Math.PI * 1.5);
  expect([r.edgeX[0], r.edgeY[1]]).toEqual([0, 0]);
  expect([r.countX, r.countY]).toEqual([1, 1]);
  expect(r.sensor[2]).toBeCloseTo(Math.PI, 4);
  compare(r.left, 8.5, 8.5, Math.PI / 4);
  compare(r.right, 8.5, 8.5, -Math.PI / 4);
  function hash(x: number) {
    x = Math.imul(x ^ (x >>> 16), 0x7feb352d);
    x = Math.imul(x ^ (x >>> 15), 0x846ca68b);
    return x ^ (x >>> 16);
  }
  compare(
    r.tie,
    8.5,
    8.5,
    ((hash(hash(42) ^ hash(7)) & 1 ? 1 : -1) * Math.PI) / 4,
  );
  compare(r.center, 8.5, 8.5, 0);
  expect(r.mass.filter(Boolean)).toHaveLength(9);
  expect(
    Math.abs(r.mass.reduce((a: number, b: number) => a + b, 0) - 0.9),
  ).toBeLessThan(0.002);
  expect(r.guided).toEqual(r.hand);
  expect(r.guided[1] + r.guided[4]).toBeGreaterThan(r.idle[1] + r.idle[4] + 1);
});
test("agentLifecycle replays mixed modes and releases feedback, buffers and targets", async ({
  page,
}) => {
  await page.goto("./");
  const r = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).modeLifecycle("physarum"),
  );
  expect(r.version).toBe(3);
  expect(r.matches).toEqual([true, true, true, true]);
  const fluid = [7, 7, 7, 0, 0, 0],
    swarm = [3, 3, 3, 2, 1, 1];
  expect(r.live).toEqual([fluid, swarm, swarm, fluid]);
  expect(r.before).toEqual([0, 0, 0, 0, 0, 0]);
  expect(r.after).toEqual(r.before);
});
test("export a switch from Fluid to Physarum and decode both formats", async ({
  page,
}) => {
  await page.goto("./");
  for (const format of ["png", "webm"] as const) {
    const result = await page.evaluate(
      async (format) =>
        (await import("./exportFixture.ts" as string)).renderFrames(
          format,
          false,
          true,
        ),
      format,
    );
    expect(result.frames).toHaveLength(3);
    expect(result.duration).toBeCloseTo(3 / 60, 2);
  }
});
