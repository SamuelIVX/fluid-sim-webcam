// Simulate a final dispatch failure at the end of the hardware comparison.
import { afterEach, expect, test, vi } from "vitest";
import { compare } from "../gpu/trackingBenchmark";

const { close, dispose } = vi.hoisted(() => ({
  close: vi.fn(),
  dispose: vi.fn(),
}));
vi.mock("../../src/gpu/GpuFluidSolver", () => ({
  GpuFluidSolver: class {
    gl = {
      readPixels: vi.fn(),
      getError: () => 0,
      NO_ERROR: 0,
      isContextLost: () => false,
    };
    step = vi.fn();
    render = vi.fn();
    dispose = dispose;
  },
}));
vi.mock("../../src/tracking/detector", () => ({
  loadDetector: async () => ({
    close,
    detectForVideo: vi
      .fn()
      .mockReturnValueOnce({ landmarks: [] })
      .mockImplementation(() => {
        throw new Error("final frame");
      }),
  }),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});
test("a failed final capture rejects benchmark metrics and releases resources", async () => {
  let now = 0;
  vi.spyOn(performance, "now").mockImplementation(() => now);
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    now += 3000;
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
  await expect(compare("fixture", "main")).rejects.toThrow(
    "Unable to send the camera frame",
  );
  expect(close).toHaveBeenCalledOnce();
  expect(dispose).toHaveBeenCalledOnce();
});
