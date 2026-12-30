// Independent coefficients for unequal intervals, including a direction change.
import { expect, test } from "vitest";
import { OneEuroFilter, OneEuroPoint2D } from "../../src/common/oneEuro";

test("adaptiveCutoff smooths raw differences before adapting position", () => {
  const filter = new OneEuroFilter(1, 2, 1 / (2 * Math.PI));
  expect(filter.update(1, 0)).toBe(1);
  // dt=1 gives derivative alpha=1/2, speed=2, filtered speed=1.
  const first = 1 + 2 / (1 + 1 / (6 * Math.PI));
  expect(filter.update(3, 1)).toBeCloseTo(first, 8);
  // dt=0.5 gives alpha=1/3, speed=-4, filtered speed=-2/3.
  const second = first + (1 - first) / (1 + 3 / (7 * Math.PI));
  expect(filter.update(1, 0.5)).toBeCloseTo(second, 8);
});
test("the axes use independent filters with calibrated defaults", () => {
  const point = new OneEuroPoint2D();
  expect(point.update({ x: 1, y: 3 }, 0)).toEqual({ x: 1, y: 3 });
  const speed = 10 / (1 + 1 / (0.04 * Math.PI));
  const p = point.update({ x: 0, y: 3 }, 0.1);
  expect(p.x).toBeCloseTo(
    1 - 1 / (1 + 1 / (0.2 * Math.PI * (0.4 + 80 * speed))),
    10,
  );
  expect(p.y).toBe(3);
});
