// Frozen Spec 16 single-frame VP9 writer from b195e46 for paired hardware comparisons.
import type { GridConfig } from "../../src/gpu/steps";
import type { Sink } from "../../src/record/media";
import type { Frames } from "../../src/record/OfflineRenderer";
export async function baseline(
  canvas: HTMLCanvasElement,
  grid: GridConfig,
  file: Sink,
  signal: AbortSignal,
): Promise<Frames> {
  const config: VideoEncoderConfig = {
    codec: "vp09.00.51.08",
    width: grid.canvasW,
    height: grid.canvasH,
    bitrate: 12000000,
    framerate: 60,
    latencyMode: "realtime",
  };
  if (
    typeof VideoEncoder === "undefined" ||
    !(await VideoEncoder.isConfigSupported(config)).supported
  )
    throw new Error("VP9 unavailable. Choose PNG frames.");
  const {
    EncodedVideoPacketSource,
    EncodedPacket,
    Output,
    WebMOutputFormat,
    StreamTarget,
  } = await import("mediabunny");
  const source = new EncodedVideoPacketSource("vp9");
  const output = new Output({
    format: new WebMOutputFormat(),
    target: new StreamTarget(
      new WritableStream({ write: (chunk) => file.write(chunk) }),
    ),
  });
  output.addVideoTrack(source, { frameRate: 60 });
  await output.start();
  let failure: unknown;
  let packet: Promise<void> | undefined;
  const encoder = new VideoEncoder({
    error(error) {
      failure = error;
    },
    output(chunk, metadata) {
      packet = source
        .add(EncodedPacket.fromEncodedChunk(chunk), metadata)
        .catch((error) => {
          failure = error;
        });
    },
  });
  const cancel = () => {
    if (encoder.state !== "closed") encoder.close();
  };
  signal.addEventListener("abort", cancel);
  const release = () => {
    signal.removeEventListener("abort", cancel);
    cancel();
  };
  try {
    encoder.configure(config);
  } catch (error) {
    release();
    await output.cancel();
    throw error;
  }
  return {
    async write(tick, timestamp, duration) {
      const frame = new VideoFrame(canvas, { timestamp, duration });
      try {
        encoder.encode(frame, { keyFrame: tick % 60 === 0 });
      } finally {
        frame.close();
      }
      // One outstanding frame. Flush before reusing the WebGL back buffer.
      await encoder.flush();
      await packet;
      if (failure) throw failure;
      if (!packet) throw new Error("VP9 dropped a frame. Choose PNG frames.");
      packet = undefined;
    },
    async finish() {
      release();
      await output.finalize();
      signal.throwIfAborted();
      await file.close();
    },
    async abort() {
      release();
      if (output.state === "started") {
        const closing = output.cancel();
        if (signal.aborted) void closing.catch(() => {});
        else await closing;
      }
    },
  };
}
