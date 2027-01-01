// Opt-in experiments only. Compare production to the frozen one-frame writer.
import { BlobSource, Input, VideoSampleSink, WEBM } from "mediabunny";
import { verifyClip } from "../../src/evidence/perfHarness";
import { playbackFactory } from "../../src/record/fluid";
import { type Sink, video } from "../../src/record/media";
import { OfflineRenderer, plan } from "../../src/record/OfflineRenderer";
import { deserialize } from "../../src/record/serialize";
import { createRegistry } from "../../src/sim/registry";
import { watchResources } from "./operators";
import { baseline } from "./vp9Baseline";

export type Variant = "baseline" | "quality" | "batch";
const size = 2048;
const selected = [39, 99, 159];

function surface(n: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = n;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("No 2D comparison surface");
  return ctx;
}
export async function exportStudy(
  text: string,
  variant: Variant,
  cancel?: "encode" | "write",
) {
  const r = deserialize(text);
  const live = {
    simN: r.liveGridN,
    canvasW: r.liveCanvas.w,
    canvasH: r.liveCanvas.h,
  };
  const options = {
    gridScale: 2,
    canvasScale: size / live.canvasW,
    tickRate: 60,
    output: "webm" as const,
  };
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) throw new Error("WebGL2 required");
  const resources = watchResources(gl);
  const abort = new AbortController();
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  const handle = await root.getFileHandle(name, { create: true });
  const file = await handle.createWritable();
  const references = new Map<number, ImageData>();
  const ctx = surface(size);
  const encode = VideoEncoder.prototype.encode;
  const configure = VideoEncoder.prototype.configure;
  // Change only the encoder hint on the original one-frame path.
  if (variant === "quality") {
    VideoEncoder.prototype.configure = function (config) {
      configure.call(this, { ...config, latencyMode: "quality" });
    };
  }
  let submitted = 0,
    closed = false;
  const encoders = new Set<VideoEncoder>();
  VideoEncoder.prototype.encode = function (frame, options) {
    encoders.add(this);
    encode.call(this, frame, options);
    submitted++;
    if (cancel === "encode" && submitted === 2)
      queueMicrotask(() => abort.abort());
  };
  const sink: Sink = {
    async write(chunk) {
      const writing = file.write(chunk);
      if (cancel === "write" && submitted > 0)
        queueMicrotask(() => abort.abort());
      await writing;
    },
    async close() {
      await file.close();
      closed = true;
    },
    abort: () => file.abort(),
  };
  const released = () =>
    resources().every((n) => n === 0) &&
    encoders.size === 1 &&
    [...encoders].every((e) => e.state === "closed");
  try {
    const start = performance.now();
    try {
      await new OfflineRenderer(2048, live).render(
        playbackFactory(createRegistry(), canvas, abort),
        r,
        options,
        async (grid) => {
          const writer = await (variant === "batch" ? video : baseline)(
            canvas,
            grid,
            sink,
            abort.signal,
          );
          return {
            ...writer,
            async write(tick, time, duration) {
              if (selected.includes(tick)) {
                ctx.drawImage(canvas, 0, 0);
                references.set(tick, ctx.getImageData(0, 0, size, size));
              }
              await writer.write(tick, time, duration);
            },
          };
        },
        abort.signal,
      );
    } catch (error) {
      if (
        !cancel ||
        !abort.signal.aborted ||
        closed ||
        !(error instanceof DOMException && error.name === "AbortError")
      )
        throw error;
      await file.abort();
      if (!released() || (await handle.getFile()).size !== 0)
        throw new Error("Cancellation leaked resources or output");
      return { cancel, submitted, released: true };
    }
    const renderMs = performance.now() - start;
    if (cancel || !released() || !closed || submitted !== 180)
      throw new Error("Invalid export lifecycle");
    const blob = await handle.getFile();
    const input = new Input({ formats: [WEBM], source: new BlobSource(blob) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("Missing VP9 track");
      const frames: number[] = [];
      const errors = [];
      const sheet = surface(768);
      for await (const sample of new VideoSampleSink(track).samples()) {
        try {
          if (sample.displayWidth !== size || sample.displayHeight !== size)
            throw new Error("Wrong frame size");
          const tick = frames.length;
          frames.push(sample.timestamp);
          const ref = references.get(tick);
          if (!ref) continue;
          const x = selected.indexOf(tick) * 256;
          ctx.putImageData(ref, 0, 0);
          sheet.drawImage(ctx.canvas, x, 0, 256, 256);
          sample.draw(ctx, 0, 0);
          sheet.drawImage(ctx.canvas, x, 256, 256, 256);
          const decoded = ctx.getImageData(0, 0, size, size);
          const sums = [0, 0, 0];
          for (let i = 0; i < decoded.data.length; i += 4)
            for (let c = 0; c < 3; c++) {
              const diff = Math.abs(
                Number(decoded.data[i + c]) - Number(ref.data[i + c]),
              );
              sums[c] = Number(sums[c]) + diff;
              decoded.data[i + c] = Math.min(255, diff * 8);
            }
          ctx.putImageData(decoded, 0, 0);
          sheet.drawImage(ctx.canvas, x, 512, 256, 256);
          errors.push({ tick, mae: sums.map((v) => v / (size * size)) });
        } finally {
          sample.close();
        }
      }
      const duration = await input.computeDuration();
      verifyClip(live.canvasW, size, 180, frames, duration);
      if (errors.length !== 3) throw new Error("Missing reference frames");
      return {
        variant,
        submitted,
        estimatedBytes: plan(r, options, 2048, live).bytes,
        frameLimit: variant === "batch" ? 3 : 1,
        size,
        renderMs,
        bytes: blob.size,
        frames,
        duration,
        errors,
        sheet: sheet.canvas.toDataURL(),
        released: true,
      };
    } finally {
      input.dispose();
    }
  } finally {
    VideoEncoder.prototype.configure = configure;
    VideoEncoder.prototype.encode = encode;
    await file.abort().catch(() => {});
    await root.removeEntry(name);
  }
}
