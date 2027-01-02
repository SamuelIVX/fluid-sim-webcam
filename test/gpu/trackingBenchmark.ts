// Hardware-only comparison. Never import this main-thread detector into a demo.
import wasmLoaderPath from "@mediapipe/tasks-vision/vision_wasm_internal.js?url";
import wasmBinaryPath from "@mediapipe/tasks-vision/vision_wasm_internal.wasm?url";
import { FluidApp } from "../../src/app/FluidApp";
import { parity } from "../../src/common/params";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { loadDetector } from "../../src/tracking/detector";
import { InferenceQueue } from "../../src/tracking/scheduling";
import type { RequestFrame, Result } from "../../src/tracking/types";
import { fluidHost } from "../sim/fluidHost";
import { verifyFields } from "./contract";

export async function compare(source: string, mode: "worker" | "main" | "off") {
  const photo = new Image();
  photo.src = source;
  await photo.decode();
  const captureHz = 30;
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
        next = Math.max(next + 1000 / captureHz, now + 1);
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
      const samplesUs = values.map((ms) => Math.round(ms * 1000));
      values.sort((a, b) => a - b);
      const at = (q: number) => values[Math.ceil(values.length * q) - 1];
      return {
        median: at(0.5),
        p95: at(0.95),
        p99: at(0.99),
        samples: values.length,
        samplesUs,
      };
    }
    const gl = solver.gl;
    verifyFields(gl, {
      dye: solver.buffers.dye.read,
      velocity: solver.buffers.velocity.read,
    });
    if (!("solver" in app.settings))
      throw new Error("Expected fluid tracking settings");
    const { fixedColor, colorScheme, ...settings } = app.settings;
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    return {
      renderer: gl.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER),
      precision:
        solver.buffers.pressure.read.format === gl.R32F ? "R32F" : "R16F",
      settings: {
        ...settings,
        colorScheme:
          typeof colorScheme === "string"
            ? colorScheme
            : JSON.stringify(colorScheme),
        fixedColor: fixedColor.join(","),
        dt: parity.dt,
        captureHz,
        width: surface.width,
        height: surface.height,
      },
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

// A generated track and a deterministic worker exercise the real camera and
// queue lifecycle. No user media or detector data enters this experiment.
export async function workerRecoveryStudy() {
  const { HandTracker } = await import("../../src/tracking/HandTracker");
  const video = document.createElement("video");
  video.muted = true;
  document.body.append(video);
  const source = document.createElement("canvas");
  source.width = 640;
  source.height = 480;
  const ctx = source.getContext("2d");
  if (!ctx) throw new Error("Missing synthetic source");
  let paused = false,
    delay = 10,
    terminated = 0;
  const timer = setInterval(() => {
    if (paused) return;
    ctx.fillStyle = performance.now() % 100 < 50 ? "blue" : "black";
    ctx.fillRect(0, 0, 640, 480);
  }, 33);
  const tracks: MediaStreamTrack[] = [];
  const NativeWorker = window.Worker;
  const urls: string[] = [];
  const devices = navigator.mediaDevices;
  const original = Object.getOwnPropertyDescriptor(devices, "getUserMedia");
  Object.defineProperty(devices, "getUserMedia", {
    configurable: true,
    value: async () => {
      const stream = source.captureStream(30);
      tracks.push(...stream.getTracks());
      return stream;
    },
  });
  window.Worker = class extends NativeWorker {
    constructor() {
      const url = URL.createObjectURL(
        new Blob(
          [
            `
 postMessage({type:'ready'});
 onmessage=({data})=>{
 data.image.close();
 setTimeout(()=>postMessage({type:'result',timestampMs:data.timestampMs,landmarks:[]}),${delay});
 }`,
          ],
          { type: "text/javascript" },
        ),
      );
      urls.push(url);
      super(url);
    }
    override terminate() {
      terminated++;
      super.terminate();
    }
  };
  const sleep = (ms: number) =>
    new Promise((resolve) => setTimeout(resolve, ms));
  const runs = [];
  let losses: number[] = [],
    errors: string[] = [];
  let results = 0,
    stale = 0,
    stopped = false,
    ready = 0,
    cutoff = -Infinity,
    failedAt = 0;
  const tracker = new HandTracker(video, {
    onReady() {
      ready = performance.now();
    },
    onFrame(frame) {
      if (stopped || frame.timestampMs <= cutoff) stale++;
      results++;
    },
    onInactive() {
      cutoff = performance.now();
      losses.push(Math.round(cutoff - ready));
    },
    onError(error) {
      failedAt = performance.now();
      errors.push(error);
    },
  });
  try {
    for (const scenario of [
      "normal",
      "capture-gap",
      "constrained",
      "blocked",
      "manual-retry",
    ]) {
      delay =
        scenario === "blocked" ? 2500 : scenario === "constrained" ? 350 : 10;
      losses = [];
      errors = [];
      results = stale = ready = failedAt = 0;
      stopped = false;
      cutoff = -Infinity;
      const before = terminated;
      await tracker.start();
      for (let i = 0; i < 100 && !ready && !errors.length; i++) await sleep(50);
      if (!ready) throw new Error("Synthetic worker did not start");
      await sleep(1000);
      paused = scenario === "capture-gap";
      await sleep(650);
      const beforeResume = results;
      paused = false;
      await sleep(1350);
      const elapsedMs = Math.round((failedAt || performance.now()) - ready);
      stopped = true;
      if (scenario !== "blocked") tracker.stop();
      await sleep(100);
      const released = tracks.at(-1)?.readyState === "ended";
      if (
        !released ||
        terminated - before !== 1 ||
        stale ||
        errors.join() !==
          (scenario === "blocked" ? "Hand tracking timed out." : "")
      )
        throw new Error(`Recovery failure: ${scenario} ${errors.join()}`);
      if (scenario !== "blocked" && !results)
        throw new Error("No synthetic result");
      if (
        scenario === "capture-gap" &&
        (!losses.length || results <= beforeResume)
      )
        throw new Error("Capture did not recover after the gap");
      runs.push({
        scenario,
        delay,
        elapsedMs,
        results,
        beforeResume,
        losses,
        errors,
        released,
        terminated: terminated - before,
        stale,
      });
    }
    return runs;
  } finally {
    tracker.dispose();
    clearInterval(timer);
    for (const track of tracks) track.stop();
    video.remove();
    window.Worker = NativeWorker;
    for (const url of urls) URL.revokeObjectURL(url);
    if (original) Object.defineProperty(devices, "getUserMedia", original);
    else Reflect.deleteProperty(devices, "getUserMedia");
  }
}
