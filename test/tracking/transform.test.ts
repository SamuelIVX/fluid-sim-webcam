// Compare the two-stage path and the direct path on non-square displays.
import { expect, test } from "vitest";
import {
  canvasToGrid,
  normalizedToCanvas,
  normalizedToGrid,
} from "../../src/tracking/transform";

test("mapCorners mirrors only camera x and flips y once", () => {
  expect(normalizedToGrid({ x: 0.25, y: 0 }, 128, true)).toEqual({
    x: 96,
    y: 128,
  });
  expect(normalizedToGrid({ x: 0, y: 1 }, 128, false)).toEqual({ x: 0, y: 0 });
  expect(normalizedToGrid({ x: 1, y: 0 }, 128, false)).toEqual({
    x: 128,
    y: 128,
  });
});
test("uniformScale cancels the two canvas dimensions independently", () => {
  for (const size of [
    { width: 1600, height: 900 },
    { width: 320, height: 640 },
  ]) {
    const p = { x: 0.25, y: 0.75 };
    const canvas = normalizedToCanvas(p, size, true);
    expect(canvas).toEqual({ x: 0.75 * size.width, y: 0.75 * size.height });
    expect(canvasToGrid(canvas, size, 128)).toEqual({ x: 96, y: 32 });
    expect(canvasToGrid(normalizedToCanvas(p, size, false), size, 128)).toEqual(
      { x: 32, y: 32 },
    );
  }
});
