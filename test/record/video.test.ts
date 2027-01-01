// Exercise WebCodecs and mux backpressure at the public Frames boundary.
import { afterEach, expect, test, vi } from "vitest";
import { video } from "../../src/record/media";
import { stamp } from "../../src/record/OfflineRenderer";

const mux = vi.hoisted(() => ({
  add: vi.fn(async (_packet: { timestamp: number }) => {}),
  cancel: vi.fn(async () => {}),
  finalize: vi.fn(async () => {}),
}));
vi.mock("mediabunny", () => ({
  EncodedVideoPacketSource: class {
    add = mux.add;
  },
  EncodedPacket: { fromEncodedChunk: (chunk: EncodedVideoChunk) => chunk },
  Output: class {
    state = "pending";
    addVideoTrack() {}
    async start() {
      this.state = "started";
    }
    finalize = mux.finalize;
    cancel = mux.cancel;
  },
  StreamTarget: class {},
  WebMOutputFormat: class {},
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

function setup() {
  const controller = new AbortController();
  const file = { write: vi.fn(), close: vi.fn(), abort: vi.fn() };
  const frames: ReturnType<typeof vi.fn>[] = [];
  const configure = vi.fn();
  const encode = vi.fn();
  const close = vi.fn();
  const flush = vi.fn(async (chunks: VideoFrameInit[]) => chunks);
  vi.stubGlobal(
    "VideoFrame",
    class {
      close = vi.fn();
      constructor(
        _canvas: unknown,
        readonly init: VideoFrameInit,
      ) {
        frames.push(this.close);
      }
    },
  );
  vi.stubGlobal(
    "VideoEncoder",
    class {
      static async isConfigSupported() {
        return { supported: true };
      }
      state = "configured";
      pending: VideoFrameInit[] = [];
      constructor(readonly callbacks: VideoEncoderInit) {}
      configure = configure;
      encode(frame: { init: VideoFrameInit }) {
        encode();
        this.pending.push(frame.init);
      }
      async flush() {
        for (const chunk of await flush(this.pending.splice(0)))
          this.callbacks.output(chunk as EncodedVideoChunk);
      }
      close() {
        this.state = "closed";
        close();
      }
    },
  );
  const open = () =>
    video(
      {} as HTMLCanvasElement,
      { simN: 64, canvasW: 64, canvasH: 64 },
      file,
      controller.signal,
    );
  return { open, configure, file, flush, close, encode, frames, controller };
}

const write = (writer: Awaited<ReturnType<typeof video>>, i: number) =>
  writer.write(i, stamp(i, 60), stamp(i + 1, 60) - stamp(i, 60));

test.each([1, 2, 3, 4, 5, 6])(
  "batchBoundaries drains %i frames exactly once",
  async (count) => {
    const { open, file, flush, frames, close } = setup();
    const writer = await open();
    for (let i = 0; i < count; i++) {
      await write(writer, i);
      expect(frames[i]).toHaveBeenCalledTimes(1);
      expect(flush).toHaveBeenCalledTimes(Math.floor((i + 1) / 3));
    }
    await writer.finish();
    expect(flush).toHaveBeenCalledTimes(Math.ceil(count / 3));
    expect(mux.add.mock.calls.map(([p]) => p.timestamp)).toEqual(
      [0, 16667, 33333, 50000, 66667, 83333].slice(0, count),
    );
    expect(file.close).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  },
);

test("slowMuxBackpressure holds the batch until all packet writes finish", async () => {
  const { open, file } = setup();
  const writer = await open();
  let resume = () => {};
  const waiting = new Promise<void>((resolve) => {
    resume = resolve;
  });
  let finishLast = () => {};
  const last = new Promise<void>((resolve) => {
    finishLast = resolve;
  });
  mux.add
    .mockReturnValueOnce(waiting)
    .mockResolvedValueOnce(undefined)
    .mockReturnValueOnce(last);
  await write(writer, 0);
  await write(writer, 1);
  let settled = false;
  const third = write(writer, 2).then(() => {
    settled = true;
  });
  await vi.waitFor(() => expect(mux.add).toHaveBeenCalledTimes(1));
  expect(file.close).not.toHaveBeenCalled();
  resume();
  await vi.waitFor(() => expect(mux.add).toHaveBeenCalledTimes(3));
  expect(settled).toBe(false);
  finishLast();
  await third;
  expect(mux.add).toHaveBeenCalledTimes(3);
  await writer.finish();
});

test.each(["missing", "extra", "duplicate", "reordered", "duration"])(
  "rejects %s VP9 output before commit",
  async (fault) => {
    const { open, flush, file } = setup();
    flush.mockImplementationOnce(async (chunks) => {
      if (fault === "missing") return chunks.slice(1);
      if (fault === "extra") return chunks.concat(chunks);
      if (fault === "duplicate")
        return [...chunks.slice(0, 1), ...chunks.slice(0, 1)];
      if (fault === "reordered") return chunks.reverse();
      return chunks.map((c) => ({ ...c, duration: 1 }));
    });
    const writer = await open();
    await write(writer, 0);
    await write(writer, 1);
    await expect(writer.finish()).rejects.toThrow(/VP9/);
    await writer.abort();
    expect(file.close).not.toHaveBeenCalled();
    expect(mux.add).not.toHaveBeenCalled();
  },
);

test.each(["encode", "flush", "mux", "finalize"])(
  "abortEveryStage during %s",
  async (stage) => {
    const { controller, open, encode, flush, close, frames, file } = setup();
    const abort = () => controller.abort();
    if (stage === "encode") encode.mockImplementationOnce(abort);
    if (stage === "flush")
      flush.mockImplementationOnce(async (chunks) => {
        abort();
        return chunks;
      });
    if (stage === "mux") mux.add.mockImplementationOnce(async () => abort());
    if (stage === "finalize")
      mux.finalize.mockImplementationOnce(async () => abort());
    const writer = await open();
    await expect(
      (async () => {
        await write(writer, 0);
        await writer.finish();
      })(),
    ).rejects.toMatchObject({ name: "AbortError" });
    await writer.abort();
    expect(frames[0]).toHaveBeenCalledTimes(1);
    expect(file.close).not.toHaveBeenCalled();
    expect(close).toHaveBeenCalledTimes(1);
  },
);

test.each(["configure", "encode", "flush", "mux", "finalize", "save"])(
  "preserves %s failure through cleanup",
  async (stage) => {
    const { open, configure, encode, flush, file, frames, close } = setup();
    const original = new Error(stage);
    const fail = () => {
      throw original;
    };
    if (stage === "configure") configure.mockImplementationOnce(fail);
    if (stage === "encode") encode.mockImplementationOnce(fail);
    if (stage === "flush") flush.mockRejectedValueOnce(original);
    if (stage === "mux") mux.add.mockRejectedValueOnce(original);
    if (stage === "finalize") mux.finalize.mockRejectedValueOnce(original);
    if (stage === "save") file.close.mockRejectedValueOnce(original);
    mux.cancel.mockRejectedValueOnce(new Error("cleanup"));
    const operation = async () => {
      const writer = await open();
      try {
        await write(writer, 0);
        await writer.finish();
      } catch (error) {
        await writer.abort();
        throw error;
      }
    };
    await expect(operation()).rejects.toBe(original);
    if (stage !== "configure") expect(frames[0]).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(file.close).toHaveBeenCalledTimes(stage === "save" ? 1 : 0);
  },
);
