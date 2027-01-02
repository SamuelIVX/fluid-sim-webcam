// Simulate a final dispatch failure at the end of the hardware comparison.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { compare } from "../gpu/trackingBenchmark";

const { close, dispose, detectForVideo, readPixels } = vi.hoisted(() => ({
  readPixels: vi.fn(),
  close: vi.fn(),
  detectForVideo: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock("../../src/gpu/GpuFluidSolver", () => ({
  GpuFluidSolver: class {
    gl = {
      getExtension: () => null,
      getParameter: () => "test",
      bindFramebuffer: vi.fn(),
      readPixels,
      getError: () => 0,
      NO_ERROR: 0,
      R32F: 0x822e,
      isContextLost: () => false,
    };
    buffers = {
      dye: { read: { size: 1 } },
      velocity: { read: { size: 1 } },
      pressure: { read: { format: this.gl.R32F } },
    };
    step = vi.fn();
    render = vi.fn();
    dispose = dispose;
  },
}));
vi.mock("../../src/tracking/detector", () => ({
  loadDetector: async () => ({
    close,
    detectForVideo,
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
let now = 0;
beforeEach(() => {
  now = 0;
  vi.clearAllMocks();
  vi.stubGlobal("navigator", { userAgent: "test" });
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    now += 40;
    cb(now);
  });
  vi.stubGlobal("document", { createElement: vi.fn() });
  vi.stubGlobal(
    "Image",
    class {
      decode = vi.fn();
    },
  );
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      getContext = () => ({ fillRect: vi.fn(), drawImage: vi.fn() });
      transferToImageBitmap = () => ({ close: vi.fn() });
    },
  );
});
test("elapsed time includes the last detection and excludes warmup", async () => {
  detectForVideo.mockImplementation(() => {
    if (now === 360 * 40) now += 1000;
    return { landmarks: [] };
  });
  expect(await compare("fixture", "main")).toMatchObject({
    settings: {
      solver: "jacobi",
      iters: 30,
      dt: 1 / 60,
      decay: 0.995,
      captureHz: 30,
    },
    precision: "R32F",
    seconds: 13,
    count: 300,
    inferenceMs: { samples: 300 },
  });
});
test("a failed final capture rejects benchmark metrics and releases resources", async () => {
  detectForVideo.mockImplementation(() => {
    if (now === 360 * 40) throw new Error("final frame");
    return { landmarks: [] };
  });
  await expect(compare("fixture", "main")).rejects.toThrow(
    "Unable to send the camera frame",
  );
  expect(close).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
});

test.each([0, 1])(
  "a nonfinite final field %i rejects timing and releases the solver",
  async (index) => {
    detectForVideo.mockReturnValue({ landmarks: [] });
    readPixels.mockImplementation((...args: unknown[]) => {
      if (readPixels.mock.calls.length === index + 1)
        (args[6] as Float32Array)[2] = NaN;
    });
    await expect(compare("fixture", "main")).rejects.toThrow(/Nonfinite/);
    expect(dispose).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
  },
);
