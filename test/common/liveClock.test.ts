// Exercise fractional time, dropped ticks and actual suspension.
import { expect, test } from "vitest";
import { LiveClock } from "../../src/common/LiveClock";

test("liveClockBound", () => {
  const clock = new LiveClock();
  const ticks: number[] = [];
  const frame = (ms: number) => clock.advance(ms, (t) => ticks.push(t));
  frame(0);
  frame(8);
  frame(30008);
  expect(ticks).toEqual([0, 1, 2, 3, 4]);
  frame(30017);
  expect(ticks).toEqual([0, 1, 2, 3, 4, 5]);
  frame(30030);
  clock.suspend(true);
  frame(60030);
  frame(60100);
  clock.suspend(false);
  frame(60130);
  frame(60140);
  expect(ticks).toHaveLength(6);
  frame(60147);
  expect(ticks.at(-1)).toBe(6);
});
