// Check actual rasterization, bounded geometry, pose replay and resource ownership.
import { expect, test } from "@playwright/test";

test("plantLifecycle reproduces pose and slider changes across mode switches", async ({
  page,
}) => {
  await page.goto("./");
  const r = await page.evaluate(async () =>
    (await import("./chemistry.ts" as string)).modeLifecycle("lsystem"),
  );
  expect(r.version).toBe(4);
  expect(r.matches).toEqual([true, true, true, true, true]);
  expect(r.events).toEqual([
    "mode",
    "control",
    "control",
    "control",
    "setting",
    "setting",
    "mode",
  ]);
  const fluid = [7, 7, 7, 0, 0, 0],
    plant = [0, 0, 1, 1, 0, 1];
  expect(r.live).toEqual([fluid, plant, plant, plant, fluid]);
  expect(r.before).toEqual([0, 0, 0, 0, 0, 0]);
  expect(r.after).toEqual(r.before);
});
test("lineOutput fits a three-segment plant and caps the largest request", async ({
  page,
}) => {
  await page.goto("./");
  const result = await page.evaluate(async () => {
    const { LSystemSimulation } = await import(
      "../../src/sim/modes/LSystemSimulation.ts" as string
    );
    const { plantDefaults } = await import(
      "../../src/lsystem/pose.ts" as string
    );
    const gl = document
      .createElement("canvas")
      .getContext("webgl2", { antialias: false });
    if (!gl) throw new Error("Missing WebGL2");
    const counts: number[] = [];
    const draw = gl.drawArrays.bind(gl);
    gl.drawArrays = (type, start, count) => {
      if (type === gl.LINES) counts.push(count);
      draw(type, start, count);
    };
    const sim = new LSystemSimulation();
    sim.init(gl, { simN: 128, canvasW: 512, canvasH: 512 });
    try {
      const pixels = new Uint8Array(512 * 512 * 4);
      const results = [];
      for (const y of [0, 128]) {
        const start = performance.now();
        sim.step(1 / 60, {
          params: { ...plantDefaults, minDepth: 1, maxDepth: 9 },
          latest: { active: true, gridPos: { y } },
          controls: [],
        });
        sim.render(null);
        gl.readPixels(0, 0, 512, 512, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const elapsed = performance.now() - start;
        let bright = 0,
          border = 0;
        for (let i = 0; i < 512 * 512; i++)
          if (Number(pixels[i * 4 + 1]) > 100) {
            bright++;
            if (i % 512 < 5 || i % 512 > 506 || i < 512 * 5 || i >= 512 * 507)
              border++;
          }
        results.push({ bright, border, elapsed });
      }
      return { counts, results };
    } finally {
      sim.dispose();
    }
  });
  console.log(result);
  expect(result.counts).toEqual([6, 195840]);
  for (const frame of result.results) {
    expect(frame.bright).toBeGreaterThan(300);
    expect(frame.border).toBe(0);
  }
});
