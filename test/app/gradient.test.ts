// Check the brush before rasterization and the local file boundary independently.
import { expect, test, vi } from "vitest";
import {
  fromHex,
  type Gradient,
  palette,
  palettes,
  readPreset,
  sampleGradient,
  toHex,
  writePreset,
} from "../../src/app/gradient";
import { brush, SplatController } from "../../src/app/SplatController";
import { params, point } from "../record/fixture";
import { fluidHost } from "../sim/fluidHost";

const gradient: Gradient = {
  kind: "gradient",
  stops: [
    { position: 0, rgb: [0, 0, 0] },
    { position: 0.25, rgb: [1, 0, 0] },
    { position: 1, rgb: [1, 1, 1] },
  ],
};
test("the fluid adapter submits the explicit gradient to the solver", () => {
  const step = vi.fn();
  const host = fluidHost({ step, render: vi.fn() }, 64);
  const gray: Gradient = {
    kind: "gradient",
    stops: gradient.stops.filter((s) => s.position !== 0.25),
  };
  for (const [colorScheme, x, color] of [
    [gray, 64, [0.5, 0.5, 0.5]],
    [gradient, 80, [1, 0.5, 0.5]],
  ] as const) {
    host.step(1 / 60, [{ ...point, gridVel: { x, y: 0 } }], {
      ...params,
      colorScheme,
    });
    expect(step).toHaveBeenLastCalledWith(
      1 / 60,
      [expect.objectContaining({ color })],
      expect.anything(),
    );
  }
  host.stop();
});
test("sampleGradient uses positions, clamps speed and divides color over centers", () => {
  expect(() => sampleGradient({ ...gradient, stops: [] }, 0)).toThrow(
    "Missing gradient stops",
  );
  expect(sampleGradient(gradient, -1)).toEqual([0, 0, 0]);
  expect(sampleGradient(gradient, 0.125)).toEqual([0.5, 0, 0]);
  expect(sampleGradient(gradient, 0.25)).toEqual([1, 0, 0]);
  expect(sampleGradient(gradient, 0.625)).toEqual([1, 0.5, 0.5]);
  expect(sampleGradient(gradient, 2)).toEqual([1, 1, 1]);
  for (const n of [64, 256]) {
    const strokes = new SplatController(n);
    const config = { ...brush, colorScheme: gradient, radiusFrac: 1 / n };
    expect(strokes.fromSample(point, config)[0]?.color).toEqual([0, 0, 0]);
    const split = strokes.fromSample(
      {
        ...point,
        strokeStart: false,
        gridPos: { x: 20, y: 32 },
        gridVel: { x: 0.75 * n, y: -n },
      },
      config,
    );
    expect(split.map((s) => s.color)).toEqual(
      Array(4).fill([0.25, 0.125, 0.125]),
    );
    expect(
      strokes.fromSample({ ...point, gridVel: { x: 3 * n, y: 0 } }, config)[0]
        ?.color,
    ).toEqual([1, 1, 1]);
  }
});
test("palette channels and positions survive local JSON without metadata", async () => {
  expect(fromHex("#010aff")).toEqual([1 / 255, 10 / 255, 1]);
  expect(toHex([0, 0.5, 1])).toBe("#0080FF");
  for (const bad of [
    "",
    "ABCDEF",
    "#fff",
    "#AAGGFF",
    "#0000000",
    " #000000",
    "#000000 ",
  ])
    expect(() => fromHex(bad)).toThrow("color");
  expect(Object.keys(palettes)).toHaveLength(7);
  for (const name of Object.keys(palettes) as (keyof typeof palettes)[]) {
    const g = palette(name);
    expect(g.stops.map((s) => s.position)).toEqual([0, 0.5, 1]);
    expect(g.stops.map((s) => toHex(s.rgb))).toEqual(palettes[name]);
    const json = writePreset(g);
    expect(JSON.parse(json)).toEqual({ version: 1, stops: g.stops });
    expect(await readPreset(new Blob([json.padEnd(4096)]))).toEqual(g);
  }
});
test("presetAtomicity rejects oversized files before reading and invalid fields", async () => {
  const text = vi.fn();
  await expect(readPreset({ size: 4097, text })).rejects.toThrow("4 KiB");
  expect(text).not.toHaveBeenCalled();
  const { stops } = gradient;
  const [a, b, c] = stops;
  for (const bad of [
    [],
    [a],
    [b, c],
    [a, b],
    [a, b, b, c],
    [a, c, b, c],
    [a, { ...b, position: -1 }, c],
    [a, { ...b, extra: true }, c],
    ...[
      [1, 0],
      [1, 0, 0, 0],
      [1, -1, 0],
      [1, 1, 1.1],
      [1, NaN, 0],
    ].map((rgb) => [a, { ...b, rgb }, c]),
    Array.from({ length: 9 }, (_, i) => ({ ...a, position: i / 8 })),
  ]) {
    await expect(
      readPreset(new Blob([JSON.stringify({ version: 1, stops: bad })])),
    ).rejects.toThrow("stops");
  }
  for (const raw of [
    "",
    "{",
    JSON.stringify({ version: 2, stops }),
    JSON.stringify({ version: 1, stops, device: "x" }),
    writePreset(gradient).replace("0.25", "1e999"),
  ])
    await expect(readPreset(new Blob([raw]))).rejects.toThrow();
  for (const n of [2, 8]) {
    const g = {
      ...gradient,
      stops: Array.from({ length: n }, (_, i) => ({
        position: i / (n - 1),
        rgb: fromHex("#ABCDEF"),
      })),
    };
    expect(await readPreset(new Blob([writePreset(g)]))).toEqual(g);
  }
});
