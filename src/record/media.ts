// Stream each encoded frame to a transactional file. Only close it on complete success.
import type { GridConfig } from "../gpu/steps";
import { byteLimit, type Frames } from "./OfflineRenderer";
export type Sink = Pick<
  FileSystemWritableFileStream,
  "write" | "close" | "abort"
>;
export async function video(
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
