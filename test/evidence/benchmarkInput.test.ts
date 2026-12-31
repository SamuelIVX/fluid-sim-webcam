// This oracle advances integer residues, independently of the benchmark formula.
import { expect, test } from "vitest";
import {
  benchmarkInput,
  grids,
  inputSource,
} from "../../src/evidence/benchmarkInput";
import { runPerfSweep } from "../../src/evidence/perfHarness";

test("benchmarkInput matches every CPU and GPU event before comparing streams", async () => {
  expect(grids).toEqual([64, 128, 256, 512, 1024]);
  expect(inputSource).toEqual({
    kind: "seeded-impulse-stream",
    version: 1,
    seed: 17,
  });
  const streams = new Map<string, unknown[]>();
  await runPerfSweep(
    {
      revision: "abc",
      cpu: "M4",
      gpu: "Metal",
      memory: "16",
      browser: "Chrome",
      os: "macOS",
      driver: "Metal",
    },
    (backend, n) => {
      const received: unknown[] = [];
      streams.set(backend + n, received);
      return {
        precision: "Float32",
        step(event) {
          received.push(structuredClone(event));
        },
        dispose() {},
      };
    },
  );
  for (const n of grids) {
    const expected = [];
    let u = 17,
      v = 17;
    for (let tick = 0; tick < 360; tick++) {
      const x = (u + 0.5) / 64,
        y = (v + 0.5) / 64;
      const gridX = Math.floor(n * x),
        gridY = Math.floor(n * y);
      expected.push({
        tick,
        warmup: tick < 60,
        x,
        y,
        cpuIndex: gridX + 1 + (n + 2) * (gridY + 1),
        splats: [
          {
            gridX,
            gridY,
            dx: n / 128,
            dy: n / 256,
            color: [1, 0, 0],
            radius: 0.05,
          },
        ],
      });
      u = (u + 7) % 64;
      v = (v + 11) % 64;
    }
    for (const backend of ["cpu", "gpu"]) {
      const actual = streams.get(backend + n);
      expect(actual?.[1]).toEqual(expected[1]);
      expect(actual).toEqual(expected);
    }
    expect(streams.get(`cpu${n}`)).toEqual(streams.get(`gpu${n}`));
  }
});
test("rest, isolated center, circular motion and alternating swipes are distinct", () => {
  expect(benchmarkInput(128, "rest").flatMap((e) => e.splats)).toHaveLength(0);
  expect(benchmarkInput(128, "center").flatMap((e) => e.splats)).toEqual([
    { gridX: 64, gridY: 64, dx: 1, dy: 0.5, radius: 0.05, color: [1, 0, 0] },
  ]);
  const circle = benchmarkInput(128, "circle");
  expect(circle[13]?.x).toBeCloseTo(0.5);
  expect(circle[13]?.y).toBeCloseTo(0.82);
  expect(circle[103]?.x).toBeCloseTo(0.82);
  expect(circle[103]?.y).toBeCloseTo(0.5);
  expect(circle[0]?.x).toBeCloseTo(0.5 + 0.32 * Math.cos((17 * Math.PI) / 60));
  expect(circle[0]?.y).toBeCloseTo(0.5 + 0.32 * Math.sin((17 * Math.PI) / 60));
  const swipe = benchmarkInput(128, "swipes");
  expect(swipe[7]).toMatchObject({ x: 0.5 / 13, y: 0.35 });
  expect(swipe[19]).toMatchObject({ x: 12.5 / 13, y: 0.65 });
  expect(swipe[20]).toMatchObject({ x: 11.5 / 13, y: 0.65 });
});
