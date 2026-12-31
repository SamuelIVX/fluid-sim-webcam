// Verify the source projection independently and check pixel orientation and labeling.
import { expect, test, vi } from "vitest";
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { captureFields, project } from "../../src/cpu/solver";
import { contactSheet } from "../../src/evidence/contactSheet";
import { panels, peak } from "../../src/evidence/FieldVisualizer";

const zero = new Float32Array(4);
const snapshot = {
  speed: zero,
  before: new Float32Array([-4, 4, 0, 1]),
  pressure: new Float32Array([9, 0, 0, 0]),
  after: new Float32Array([0, 0, -1, 0]),
  tick: 7,
};
test("projectionEvidence measures the isolated 40-sweep fixture", () => {
  const g = makeGrid();
  g.u[g.index(65, 65)] = 0.0025;
  project(g, g.u, g.v, { ...parity, iters: 40 });
  const { before, after } = captureFields(g);
  expect(peak(before)).toBeCloseTo(0.00125, 7);
  expect(peak(after)).toBeCloseTo(0.000757, 6);
  expect(peak(after)).toBeLessThan(peak(before));
});
test("panelLabels share one tick and signed divergence scale with bottom-left origin", () => {
  const fields = panels(snapshot, 2, 7);
  expect(fields.map((f) => f.label)).toEqual([
    "Speed · tick 7",
    "Divergence before · tick 7",
    "Pressure · tick 7",
    "Divergence after · tick 7",
  ]);
  expect(fields.map((f) => f.scale)).toEqual([0, 4, 9, 4]);
  expect(panels({ ...snapshot, before: zero }, 2, 7)[1]?.scale).toBe(1);
  expect(fields.map((f) => f.max)).toEqual([0, 4, 9, 1]);
  expect([...(fields[1]?.pixels ?? [])]).toEqual([
    10, 21, 39, 255, 132, 101, 56, 255, 40, 211, 255, 255, 255, 181, 73, 255,
  ]);
  expect(fields[0]?.pixels.slice(0, 4)).toEqual(
    new Uint8ClampedArray([10, 21, 39, 255]),
  );
  expect(fields[3]?.pixels.slice(0, 4)).toEqual(
    new Uint8ClampedArray([25, 116, 147, 255]),
  );
});
test("missingArtifact rejects invalid snapshots, inconsistent ticks and duplicate panels", () => {
  for (const data of [
    new Float32Array(),
    new Float32Array([NaN]),
    new Float32Array([Infinity]),
  ])
    expect(() => peak(data)).toThrow("Incomplete");
  expect(() => panels(undefined, 2, 7)).toThrow("Missing");
  expect(() => panels(snapshot, 2, 8)).toThrow("Missing");
  expect(() => panels(snapshot, 3, 7)).toThrow("dimensions");
  const fields = panels(snapshot, 2, 7);
  const canvas = { getContext: () => null } as unknown as HTMLCanvasElement;
  for (const set of [
    fields.concat(fields.slice(1)),
    fields.slice(1),
    fields.map((f) => ({ ...f, key: "speed" as const })),
    fields.map((f, i) => ({ ...f, tick: i })),
  ])
    expect(() => contactSheet(set, canvas)).toThrow("Incomplete");
  expect(() => contactSheet(fields, canvas)).toThrow("Canvas");
});
test("contactSheet lays out four images with matching labels and scale values", () => {
  const ctx = {
    fillRect: vi.fn(),
    fillText: vi.fn(),
    drawImage: vi.fn(),
    putImageData: vi.fn(),
  };
  const tile = {
    getContext: vi.fn((): typeof ctx | null => ctx),
    width: 0,
    height: 0,
  };
  const canvas = {
    ownerDocument: { createElement: vi.fn(() => tile) },
    getContext: vi.fn(() => ctx),
    toDataURL: vi.fn(() => "png"),
  } as unknown as HTMLCanvasElement;
  vi.stubGlobal(
    "ImageData",
    class {
      constructor(
        public pixels: Uint8ClampedArray,
        public width: number,
      ) {}
    },
  );
  try {
    expect(contactSheet(panels(snapshot, 2, 7), canvas)).toBe("png");
    expect(canvas.toDataURL).toHaveBeenCalledWith("image/png");
    expect(canvas.getContext).toHaveBeenCalledWith("2d");
    expect(canvas.ownerDocument.createElement).toHaveBeenCalledWith("canvas");
    expect(tile.getContext).toHaveBeenCalledWith("2d");
    expect([canvas.width, canvas.height, tile.width, tile.height]).toEqual([
      1200, 1392, 2, 2,
    ]);
    expect(ctx.drawImage.mock.calls.map((c) => c.slice(1))).toEqual([
      [48, 133, 536, 536],
      [616, 133, 536, 536],
      [48, 777, 536, 536],
      [616, 777, 536, 536],
    ]);
    expect(ctx.fillRect).toHaveBeenCalledWith(0, 0, 1200, 1392);
    expect(ctx.putImageData).toHaveBeenCalledTimes(4);
    expect(ctx.fillText.mock.calls).toMatchSnapshot();
    tile.getContext.mockReturnValueOnce(null);
    expect(() => contactSheet(panels(snapshot, 2, 7), canvas)).toThrow(
      "Canvas unavailable",
    );
  } finally {
    vi.unstubAllGlobals();
  }
});
