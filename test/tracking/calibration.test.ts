// Replay saved detector output. Use the full signal energy at every lag, including the edges.
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { OneEuroFilter } from "../../src/common/oneEuro";

function centered(values: number[]) {
  const mean = values.reduce((a, b) => a + b) / values.length;
  return values.map((x) => x - mean);
}
function norm(values: number[]) {
  return Math.hypot(...values);
}
function jitter(raw: number[], filtered: number[]) {
  return norm(centered(filtered)) / norm(centered(raw));
}
function lag(raw: number[], filtered: number[], hz: number) {
  const x = centered(raw),
    y = centered(filtered);
  const scale = norm(x) * norm(y);
  const limit = Math.floor(hz / 4);
  let best = -Infinity,
    offset = 0;
  for (let shift = -limit; shift <= limit; shift++) {
    const score =
      x.reduce((sum, a, i) => sum + a * (y[i + shift] ?? 0), 0) / scale;
    if (
      score > best ||
      (score === best && Math.abs(shift) < Math.abs(offset))
    ) {
      best = score;
      offset = shift;
    }
  }
  expect(Number.isFinite(best)).toBe(true);
  return offset;
}
function delay(raw: number[], filtered: number[], sign: number) {
  const threshold = Math.max(...raw.map((v) => v * sign)) / 2;
  expect(threshold).toBeGreaterThan(0);
  const crossing = (v: number[]) => v.findIndex((x) => x * sign >= threshold);
  const end = crossing(filtered);
  expect(end).toBeGreaterThanOrEqual(0);
  return end - crossing(raw);
}

test.each([30, 60])(
  "filterCalibration stillJitter and swipeLag at %i Hz",
  (hz) => {
    const rows = readFileSync(
      new URL(`./fixtures/tip-${hz}.csv`, import.meta.url),
      "utf8",
    )
      .trim()
      .split("\n")
      .slice(1)
      .map((line) => {
        const [ms, x, y] = line.split(",");
        return { t: Number(ms) / 1000, x: Number(x), y: Number(y) };
      });
    expect(rows).toHaveLength(hz * 4);
    const dt = rows.map(({ t }, i) => t - (rows[i - 1]?.t ?? 0));
    for (const step of dt.slice(1)) expect(step).toBeCloseTo(1 / hz, 7);
    function run(axis: "x" | "y", start: number) {
      const filter = new OneEuroFilter();
      const raw = rows.slice(start, start + 2 * hz).map((r) => r[axis]);
      const filtered = raw.map((v, i) => filter.update(v, dt[i + start] ?? 0));
      return { raw, filtered };
    }
    function still(axis: "x" | "y") {
      const { raw, filtered } = run(axis, 0);
      return jitter(raw.slice(hz), filtered.slice(hz));
    }
    const velocity = (values: number[]) =>
      values
        .slice(1)
        .map((v, i) => (v - Number(values[i])) / Number(dt[2 * hz + i + 1]));
    const swipe = run("x", 2 * hz);
    const raw = velocity(swipe.raw),
      filtered = velocity(swipe.filtered);
    const x = still("x"),
      y = still("y"),
      offset = lag(raw, filtered, hz);
    console.log({
      hz,
      x,
      y,
      offset,
      onset: delay(raw, filtered, 1),
      reversal: delay(raw, filtered, -1),
    });
    expect(x).toBeLessThanOrEqual(0.25);
    expect(y).toBeLessThanOrEqual(0.25);
    expect(Math.abs(offset)).toBeLessThanOrEqual(1);
  },
);
