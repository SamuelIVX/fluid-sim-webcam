// Hardware-only comparison. Never import this main-thread detector into a demo.
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { parity } from "../../src/common/params";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { loadDetector } from "../../src/tracking/detector";
import { InferenceQueue } from "../../src/tracking/scheduling";
import type { RequestFrame, Result } from "../../src/tracking/types";

export async function compare(source: string, mode: "worker" | "main") {
  const photo = new Image();
  photo.src = source;
  await photo.decode();
  const surface = new OffscreenCanvas(640, 480);
  const ctx = surface.getContext("2d");
  if (!ctx) throw new Error("No capture surface");
  const solver = new GpuFluidSolver(document.createElement("canvas"), {
    simN: 512,
    canvasW: 1920,
    canvasH: 1080,
  });
  let worker: Worker | undefined;
  let detector: Awaited<ReturnType<typeof loadDetector>> | undefined;
  let count = 0,
    two = 0,
    started = Infinity,
    failure = "",
    frames = 0;
  const report = (reason: string) => {
    failure = reason;
  };
  const dispatch = ({ timestampMs, image }: RequestFrame) => {
    if (worker) worker.postMessage({ timestampMs, image }, [image]);
    else {
      try {
        if (!detector) throw new Error("Missing detector");
        queue.result(
          timestampMs,
          detector.detectForVideo(image, timestampMs).landmarks,
        );
      } finally {
        image.close();
      }
    }
  };
  const queue = new InferenceQueue(dispatch, {
    onFrame: (frame) => {
      if (frame.timestampMs >= started) {
        count++;
        if (frame.hands.length === 2) two++;
      }
    },
    onError: report,
    onInactive: () => {},
    onReady: () => {},
  });
  try {
    if (mode === "worker") {
      const w = new Worker(
        new URL("../../src/tracking/inference.worker.ts", import.meta.url),
        { type: "module" },
      );
      worker = w;
      await new Promise<void>((resolve, reject) => {
        const fail = () => {
          report("Benchmark worker failed");
          reject(new Error(failure));
        };
        w.onerror = fail;
        w.onmessage = ({ data }: MessageEvent<Result>) => {
          if (data.type === "ready") resolve();
          else if (data.type === "error") fail();
          else queue.result(data.timestampMs, data.landmarks);
        };
      });
    } else detector = await loadDetector({ wasmLoaderPath, wasmBinaryPath });
    const gl = solver.gl,
      pixel = new Uint8Array(4);
    started = performance.now() + 1000;
    let next = started - 1000;
    const intervals: number[] = [];
    let last = 0;
    while (performance.now() < started + 5000) {
      await new Promise(requestAnimationFrame);
      if (failure) throw new Error(failure);
      const now = performance.now();
      if (now >= started) {
        frames++;
        intervals.push(now - last);
      }
      last = now;
      if (now >= next) {
        next = Math.max(next + 1000 / 30, now + 1);
        queue.capture(now, now, () => {
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, 640, 480);
          ctx.drawImage(photo, 16 * Math.sin(now / 260), 70, 640, 340);
          return surface.transferToImageBitmap();
        });
      }
      solver.step(parity.dt, [], parity);
      solver.render();
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error("GPU frame failed");
    }
    if (failure) throw new Error(failure);
    const seconds = (performance.now() - started) / 1000;
    intervals.sort((a, b) => a - b);
    return {
      mode,
      seconds,
      frames,
      count,
      two,
      renderHz: frames / seconds,
      detectorHz: count / seconds,
      p95: intervals[Math.floor(intervals.length * 0.95)],
    };
  } finally {
    queue.stop();
    worker?.terminate();
    detector?.close();
    solver.dispose();
  }
}
