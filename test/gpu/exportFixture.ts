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
