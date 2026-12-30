// Stroke geometry is measured before rasterization in continuous grid units.
import { expect, test } from "vitest";
import {
  brush,
  centerCount,
  SplatController,
} from "../../src/app/SplatController";
import type { ControlSample } from "../../src/tracking/InputPipeline";

const sample: ControlSample = {
  tSec: 0,
  active: true,
  strokeStart: false,
  gridPos: { x: 0, y: 0 },
  gridVel: { x: 3, y: -4 },
};
test("boundedImpulse preserves direction below and above the cap", () => {
  const s = new SplatController(128);
  expect(s.fromSample(sample, brush)[0]).toMatchObject({
    gridX: -0.5,
    gridY: -0.5,
    radius: 0.64,
    dx: 3 * 0.65,
    dy: -4 * 0.65,
  });
  const capped = s.fromSample(
    { ...sample, gridVel: { x: 300, y: -400 } },
    brush,
  )[0];
  expect(capped?.dx).toBeCloseTo(128 * 1.2 * 0.6);
  expect(capped?.dy).toBeCloseTo(-128 * 1.2 * 0.8);
});
test("colorScheme brightens by speed in grid widths per second", () => {
  const s = new SplatController(128);
  expect(brush.colorScheme).toBe("speed");
  let last = 0;
  for (const speed of [0, 128, 256, 512]) {
    const input = { ...sample, gridVel: { x: speed, y: 0 } };
    const t = Math.min(1, speed / 256);
    const rgb = s.fromSample(input, brush)[0]?.color;
    if (!rgb) throw new Error("Missing color");
    const luminance = 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2];
    if (speed <= 256) expect(luminance).toBeGreaterThan(last);
    last = luminance;
    expect(rgb).toEqual([0.03 + 0.94 * t, 0.65 + 0.35 * t, 1 - 0.45 * t]);
    expect(
      s.fromSample(input, { ...brush, colorScheme: "fixed" })[0]?.color,
    ).toEqual(brush.fixedColor);
  }
});
test.each([128, 512])(
  "continuousStroke conserves color and impulse at %i",
  (n) => {
    const s = new SplatController(n);
    const first = s.fromSample(sample, brush)[0];
    const end = { x: 0.3 * n, y: 0.4 * n };
    const stroke = s.fromSample({ ...sample, gridPos: end }, brush);
    expect(stroke).toHaveLength(100);
    let x = 0,
      y = 0;
    for (const point of stroke) {
      expect(
        Math.hypot(point.gridX + 0.5 - x, point.gridY + 0.5 - y),
      ).toBeCloseTo(0.005 * n, 7);
      x = point.gridX + 0.5;
      y = point.gridY + 0.5;
    }
    expect({ x, y }).toEqual(end);
    for (const key of ["dx", "dy"] as const)
      expect(stroke.reduce((a, p) => a + p[key], 0)).toBeCloseTo(
        Number(first?.[key]),
        7,
      );
    for (const [i, v] of first?.color.entries() ?? []) {
      expect(stroke.reduce((a, p) => a + Number(p.color[i]), 0)).toBeCloseTo(
        v,
        7,
      );
    }
    expect(s.fromSample({ ...sample, strokeStart: true }, brush)).toHaveLength(
      1,
    );
  },
);
test("inactiveInput breaks the segment", () => {
  const s = new SplatController(128);
  s.fromSample(sample, brush);
  expect(s.fromSample({ ...sample, active: false }, brush)).toEqual([]);
  expect(
    s.fromSample({ ...sample, gridPos: { x: 100, y: 100 } }, brush),
  ).toHaveLength(1);
});
test.each([1, 4])("subdivisionLimit at %ix scale", (scale) => {
  const config = { ...brush, radiusFrac: 0.125 / 128 };
  const s = new SplatController(128 * scale);
  const at = (x: number) => ({ ...sample, gridPos: { x: x * scale, y: 0 } });
  s.fromSample(at(0), config);
  expect(s.fromSample(at(64), config)).toHaveLength(512);
  expect(() => s.fromSample(at(128.125), config)).toThrow("512-center");
  expect(() => s.fromSample(at(0), { ...config, radiusFrac: 1e-9 })).toThrow(
    "512-center",
  );
  expect(() => centerCount(NaN, 0.1)).toThrow("512-center");
  expect(centerCount(0, 0.2)).toBe(1);
  expect(centerCount(0.21, 0.2)).toBe(2);
});

test("preflight rejects invalid radii independently of live settings", () => {
  for (const r of [0, -1, NaN, Infinity])
    expect(() => centerCount(1, r)).toThrow("Invalid brush radius");
});
