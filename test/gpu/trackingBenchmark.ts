// Hardware-only comparison. Never import this main-thread detector into a demo.
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { FluidApp } from "../../src/app/FluidApp";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { loadDetector } from "../../src/tracking/detector";
import { InferenceQueue } from "../../src/tracking/scheduling";
import type { RequestFrame, Result } from "../../src/tracking/types";
import { fluidHost } from "../sim/fluidHost";

export async function compare(source: string, mode: "worker" | "main" | "off") {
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
  const resultMs: number[] = [],
    inferenceMs: number[] = [],
    submitMs: number[] = [];
  let dropped = 0,
    origin = 0,
    ticks = 0;
  const submitted: number[] = [];
  const app = new FluidApp(fluidHost(solver, 512), {
    discontinuity: (_, missed) => {
      origin += (missed * 1000) / 60;
      if (frames > 0) dropped += missed;
    },
    accepted: (_, control) => {
      const capture = origin + control.tSec * 1000;
      if (control.active && capture > started) submitted.push(capture);
    },
  });
  const report = (reason: string) => {
    failure = reason;
  };
  const dispatch = ({ timestampMs, image }: RequestFrame) => {
    if (worker) worker.postMessage({ timestampMs, image }, [image]);
    else {
      try {
        if (!detector) throw new Error("Missing detector");
        const start = performance.now();
        const result = detector.detectForVideo(image, timestampMs);
        if (timestampMs > started) inferenceMs.push(performance.now() - start);
        queue.result(timestampMs, result.landmarks);
      } finally {
        image.close();
      }
    }
  };
  const queue = new InferenceQueue(dispatch, {
    onFrame: (frame) => {
      app.hand(frame);
      if (frame.timestampMs > started) {
        resultMs.push(performance.now() - frame.timestampMs);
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
      const w = new Worker(new URL("./timed.worker.ts", import.meta.url), {
        type: "module",
      });
      worker = w;
      await new Promise<void>((resolve, reject) => {
        const fail = () => {
          report("Benchmark worker failed");
          reject(new Error(failure));
        };
        w.onerror = fail;
        w.onmessage = ({
          data,
        }: MessageEvent<
          Result | { type: "duration"; timestamp: number; duration: number }
        >) => {
          if (data.type === "duration") {
            if (data.timestamp > started) inferenceMs.push(data.duration);
            return;
          }
          if (data.type === "ready") resolve();
          else if (data.type === "error") fail();
          else queue.result(data.timestampMs, data.landmarks);
        };
      });
    } else if (mode === "main")
      detector = await loadDetector({ wasmLoaderPath, wasmBinaryPath });
    origin = performance.now();
    app.source(origin, "camera");
    app.frame(origin);
    let next = origin;
    const intervals: number[] = [];
    let last = origin;
    for (let i = 0; i < 360; i++) {
      await new Promise(requestAnimationFrame);
      if (failure) throw new Error(failure);
      const now = performance.now();
      if (i >= 60) {
        frames++;
        intervals.push(now - last);
      }
      last = now;
      if (mode !== "off" && now >= next) {
        next = Math.max(next + 1000 / 30, now + 1);
        queue.capture(now, now, () => {
          ctx.fillStyle = "#000";
          ctx.fillRect(0, 0, 640, 480);
          ctx.drawImage(photo, 16 * Math.sin(now / 260), 70, 640, 340);
          return surface.transferToImageBitmap();
        });
      }
      app.frame(now);
      for (const capture of submitted)
        submitMs.push(performance.now() - capture);
      submitted.length = 0;
      if (i === 59) {
        started = performance.now();
        ticks = solver.tick;
      }
    }
    if (failure) throw new Error(failure);
    const seconds = (performance.now() - started) / 1000;
    if (solver.gl.isContextLost()) throw new Error("GPU context lost");
    function stats(values: number[]) {
      if (!values.length) return null;
      values.sort((a, b) => a - b);
      const at = (q: number) => values[Math.ceil(values.length * q) - 1];
      return {
        median: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        samples: values.length,
      };
    }
    const gl = solver.gl;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      browser: navigator.userAgent,
      mode,
      seconds,
      frames,
      count,
      two,
      renderHz: frames / seconds,
      detectorHz: count / seconds,
      tickHz: (solver.tick - ticks) / seconds,
      dropped,
      intervalMs: stats(intervals),
      resultMs: stats(resultMs),
      inferenceMs: stats(inferenceMs),
      submitMs: stats(submitMs),
    };
  } finally {
    queue.stop();
    worker?.terminate();
    detector?.close();
    solver.dispose();
  }
}
