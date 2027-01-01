// Use a local file and decode the complete output. Remove the fixture even on failure.

import { strFromU8, unzipSync } from "fflate";
import { BlobSource, Input, VideoSampleSink, WEBM } from "mediabunny";
import { playbackFactory } from "../../src/record/fluid";
import { png, video } from "../../src/record/media";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { swarmDefaults } from "../../src/sim/modes/swarm";
import { createRegistry } from "../../src/sim/registry";
import { clip } from "../record/fixture";
export async function renderFrames(
  format: "png" | "webm",
  large: boolean,
  mixed = false,
) {
  const registry = createRegistry();
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  const handle = await root.getFileHandle(name, { create: true });
  const file = await handle.createWritable();
  const canvas = document.createElement("canvas");
  const abort = new AbortController();
  const n = large ? 512 : 64,
    scale = large ? 4 : 1;
  const renderer = new OfflineRenderer(2048, {
    simN: 256,
    canvasW: 768,
    canvasH: 768,
  });
  const ticks = large ? 120 : 3;
  const recording = clip(ticks, n);
  if (mixed) {
    recording.schemaVersion = 3;
    recording.events.push({
      kind: "mode",
      mode: "physarum",
      params: { ...swarmDefaults, count: 4096 },
      tick: 1,
      sequence: 1,
      tSec: 1 / 60,
      seed: 17,
    });
  }
  const start = performance.now();
  try {
    await renderer.render(
      playbackFactory(registry, canvas, abort),
      recording,
      { gridScale: scale, canvasScale: scale, tickRate: 60, output: format },
      (grid) =>
        format === "webm"
          ? video(canvas, grid, file, abort.signal)
          : png(canvas, file, abort.signal),
      abort.signal,
    );
    const result = await handle.getFile();
    const frames: number[] = [];
    let duration = 0;
    if (format === "webm") {
      const input = new Input({
        formats: [WEBM],
        source: new BlobSource(result),
      });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (!track) throw new Error("Missing video track");
        duration = await input.computeDuration();
        for await (const frame of new VideoSampleSink(track).samples()) {
          try {
            if (
              frame.displayWidth !== n * scale ||
              frame.displayHeight !== n * scale
            )
              throw new Error("Unexpected frame dimensions");
            frames.push(frame.timestamp);
          } finally {
            frame.close();
          }
        }
      } finally {
        input.dispose();
      }
    } else {
      const data = unzipSync(new Uint8Array(await result.arrayBuffer()));
      const timing = data["timing.json"];
      if (!timing) throw new Error("No manifest");
      for (const item of JSON.parse(strFromU8(timing)).frames) {
        const bytes = data[item.name];
        if (!bytes) throw new Error("Missing frame");
        const image = await createImageBitmap(new Blob([bytes.slice()]));
        if (image.width !== n || image.height !== n)
          throw new Error("PNG dimensions");
        image.close();
        frames.push(item.timestamp / 1e6);
        duration = (item.timestamp + item.duration) / 1e6;
      }
    }
    return {
      frames,
      duration,
      bytes: result.size,
      ms: performance.now() - start,
    };
  } finally {
    await file.abort().catch(() => {});
    await root.removeEntry(name);
  }
}

// Give each tick a unique marker so duplicated canvas contents cannot pass timing checks.
export async function decodedTickContent(
  count: number,
  source: "2d" | "webgl2",
) {
  const canvas = document.createElement("canvas");
  canvas.width = 192;
  canvas.height = 32;
  const decoded = document.createElement("canvas");
  decoded.width = canvas.width;
  decoded.height = canvas.height;
  const ctx = decoded.getContext("2d", { willReadFrequently: true });
  const gl =
    source === "webgl2"
      ? canvas.getContext("webgl2", {
          alpha: false,
          antialias: false,
          depth: false,
        })
      : null;
  const brush = source === "2d" ? canvas.getContext("2d") : null;
  if (!ctx) throw new Error("Missing 2D context");
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  const handle = await root.getFileHandle(name, { create: true });
  const file = await handle.createWritable();
  try {
    const writer = await video(
      canvas,
      { simN: 64, canvasW: 192, canvasH: 32 },
      file,
      new AbortController().signal,
    );
    try {
      for (let tick = 0; tick < count; tick++) {
        if (gl) {
          gl.disable(gl.SCISSOR_TEST);
          gl.clearColor(0, 0, 0, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
          gl.enable(gl.SCISSOR_TEST);
          gl.scissor(tick * 32, 0, 32, 32);
          gl.clearColor(1, 1, 1, 1);
          gl.clear(gl.COLOR_BUFFER_BIT);
        } else if (brush) {
          brush.fillStyle = "black";
          brush.fillRect(0, 0, 192, 32);
          brush.fillStyle = "white";
          brush.fillRect(tick * 32, 0, 32, 32);
        } else throw new Error("Missing marker source");
        const time = Math.round((tick * 1e6) / 60);
        await writer.write(
          tick,
          time,
          Math.round(((tick + 1) * 1e6) / 60) - time,
        );
      }
      await writer.finish();
    } catch (error) {
      await writer.abort();
      throw error;
    }
    const input = new Input({
      formats: [WEBM],
      source: new BlobSource(await handle.getFile()),
    });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("Missing marker track");
      const frames: string[] = [];
      for await (const frame of new VideoSampleSink(track).samples()) {
        try {
          frame.draw(ctx, 0, 0);
          let bits = "";
          for (let x = 16; x < 192; x += 32) {
            const patch = ctx.getImageData(x - 2, 14, 4, 4).data;
            let luma = 0;
            for (let i = 0; i < patch.length; i += 4)
              luma +=
                0.2126 * Number(patch[i]) +
                0.7152 * Number(patch[i + 1]) +
                0.0722 * Number(patch[i + 2]);
            bits += luma / 16 >= 128 ? "1" : "0";
          }
          frames.push(bits);
        } finally {
          frame.close();
        }
      }
      return frames;
    } finally {
      input.dispose();
    }
  } finally {
    await file.abort().catch(() => {});
    await root.removeEntry(name);
  }
}
