// Drain at most three VP9 frames at once into a transactional file. Only close it on complete success.
import type { GridConfig } from "../gpu/steps";
import { byteLimit, type Frames } from "./OfflineRenderer";
export type Sink = Pick<
  FileSystemWritableFileStream,
  "write" | "close" | "abort"
>;
export function vp9Config(width: number, height: number): VideoEncoderConfig {
  return {
    codec: "vp09.00.51.08",
    width,
    height,
    bitrate: 12000000,
    framerate: 60,
    latencyMode: "realtime",
  };
}
export async function video(
  canvas: HTMLCanvasElement,
  grid: GridConfig,
  file: Sink,
  signal: AbortSignal,
): Promise<Frames> {
  const config = vp9Config(grid.canvasW, grid.canvasH);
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
  const expected: { timestamp: number; duration: number }[] = [];
  const packets: {
    chunk: EncodedVideoChunk;
    metadata?: EncodedVideoChunkMetadata;
  }[] = [];
  let failure: Error | undefined;
  const encoder = new VideoEncoder({
    error(error) {
      failure ??= error;
    },
    output(chunk, metadata) {
      const frame = expected[packets.length];
      if (
        !frame ||
        chunk.timestamp !== frame.timestamp ||
        (chunk.duration != null && chunk.duration !== frame.duration)
      ) {
        failure ??= new Error(
          "Unexpected VP9 frame timing. Choose PNG frames.",
        );
        return;
      }
      packets.push({ chunk, metadata });
    },
  });
  function check() {
    if (failure) throw failure;
    signal.throwIfAborted();
  }
  async function drain() {
    check();
    if (!expected.length) return;
    try {
      await encoder.flush();
    } catch (error) {
      throw failure ?? error;
    }
    check();
    if (packets.length !== expected.length)
      throw new Error("VP9 dropped a frame. Choose PNG frames.");
    for (const { chunk, metadata } of packets) {
      await source.add(EncodedPacket.fromEncodedChunk(chunk), metadata);
      check();
    }
    packets.length = expected.length = 0;
  }
  const cancel = () => {
    if (encoder.state !== "closed") encoder.close();
  };
  signal.addEventListener("abort", cancel);
  const release = () => {
    signal.removeEventListener("abort", cancel);
    cancel();
  };
  async function abort() {
    release();
    if (output.state !== "started") return;
    // A failed mux cleanup must not hide the original encoder or write error.
    const closing = output.cancel().catch(() => {});
    if (!signal.aborted) await closing;
  }
  try {
    check();
    encoder.configure(config);
    await output.start();
    check();
  } catch (error) {
    await abort();
    throw failure ?? error;
  }
  return {
    async write(tick, timestamp, duration) {
      check();
      const frame = new VideoFrame(canvas, { timestamp, duration });
      expected.push({ timestamp, duration });
      try {
        encoder.encode(frame, { keyFrame: tick % 60 === 0 });
      } finally {
        frame.close();
      }
      // The renderer awaits each write. Hold the third until all packets are muxed.
      if (expected.length === 3) await drain();
    },
    async finish() {
      await drain();
      release();
      await output.finalize();
      signal.throwIfAborted();
      await file.close();
    },
    abort,
  };
}
export async function png(
  canvas: HTMLCanvasElement,
  file: Sink,
  signal: AbortSignal,
): Promise<Frames> {
  const { Zip, ZipPassThrough, strToU8 } = await import("fflate");
  let size = 0;
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  const manifest: { name: string; timestamp: number; duration: number }[] = [];
  const zip = new Zip((error, data) => {
    if (error) throw error;
    size += data.byteLength;
    if (size > byteLimit) throw new Error("PNG archive exceeds 512 MiB");
    chunks.push(data.slice());
  });
  async function drain() {
    for (const chunk of chunks) {
      signal.throwIfAborted();
      await file.write(chunk);
    }
    chunks.length = 0;
  }
  function add(name: string, bytes: Uint8Array) {
    const entry = new ZipPassThrough(name);
    zip.add(entry);
    entry.push(bytes, true);
  }
  return {
    async write(tick, timestamp, duration) {
      const name = `${String(tick).padStart(6, "0")}.png`;
      const blob = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) =>
          b ? resolve(b) : reject(new Error("PNG encoding failed")),
        ),
      );
      const bytes = new Uint8Array(await blob.arrayBuffer());
      signal.throwIfAborted();
      add(name, bytes);
      manifest.push({ name, timestamp, duration });
      await drain();
    },
    async finish() {
      add(
        "timing.json",
        strToU8(JSON.stringify({ unit: "microseconds", frames: manifest })),
      );
      zip.end();
      await drain();
      signal.throwIfAborted();
      await file.close();
    },
    async abort() {
      zip.terminate();
    },
  };
}
