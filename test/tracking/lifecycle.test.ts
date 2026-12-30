// Exercise real capture and session ownership with controllable browser boundaries.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { HandTracker } from "../../src/tracking/HandTracker";
import type { Result } from "../../src/tracking/types";

class FakeWorker {
  static instances: FakeWorker[] = [];
  constructor(
    readonly url: URL,
    readonly options: WorkerOptions,
  ) {
    FakeWorker.instances.push(this);
  }
  postMessage = vi.fn();
  terminate = vi.fn();
  onmessage?: (event: { data: Result }) => void;
  onerror?: () => void;
  onmessageerror?: () => void;
  emit(data: Result) {
    this.onmessage?.({ data });
  }
}
function workerAt(index: number) {
  const worker = FakeWorker.instances[index];
  if (!worker) throw new Error("Worker was not started");
  return worker;
}
function track() {
  const videoTrack = { stop: vi.fn(), onended: null as (() => void) | null };
  const stream = {
    getTracks: () => [videoTrack],
    getVideoTracks: () => [videoTrack],
  };
  return { videoTrack, stream };
}
function setup() {
  const { stream, videoTrack } = track();
  const request = vi.fn().mockResolvedValue(stream);
  vi.stubGlobal("navigator", { mediaDevices: { getUserMedia: request } });
  const video = {
    srcObject: null,
    play: vi.fn().mockResolvedValue(undefined),
    videoWidth: 640,
    videoHeight: 480,
    requestVideoFrameCallback: vi.fn().mockReturnValue(83),
    cancelVideoFrameCallback: vi.fn(),
    readyState: 2,
    currentTime: 1,
  };
  const events = {
    onError: vi.fn(),
    onFrame: vi.fn(),
    onReady: vi.fn(),
    onInactive: vi.fn(),
  };
  const tracker = new HandTracker(video as unknown as HTMLVideoElement, events);
  return { request, video, videoTrack, stream, tracker, ...events };
}
const draw = vi.fn();
const bitmap = { close: vi.fn() };
beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("window", { isSecureContext: true });
  FakeWorker.instances = [];
  vi.stubGlobal("Worker", FakeWorker);
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor(
        public width: number,
        public height: number,
      ) {}
      getContext(kind: string) {
        if (kind !== "2d") return null;
        return { drawImage: draw };
      }
      transferToImageBitmap() {
        return bitmap;
      }
    },
  );
});
afterEach(() => {
  vi.clearAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

test("capture follows orientation changes without restarting", async () => {
  const { tracker, video } = setup();
  await tracker.start();
  const worker = workerAt(0);
  worker.emit({ type: "ready" });
  video.requestVideoFrameCallback.mock.calls[0]?.[0](10, { mediaTime: 1 });
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 640, 480);
  worker.emit({ type: "result", landmarks: [], timestampMs: 10 });
  video.videoWidth = 480;
  video.videoHeight = 640;
  video.requestVideoFrameCallback.mock.calls[1]?.[0](50, { mediaTime: 2 });
  expect(draw).toHaveBeenLastCalledWith(video, 0, 0, 480, 640);
  tracker.dispose();
});

test("readyBeforeInference and disposeCapture", async () => {
  const {
    tracker,
    request,
    video,
    stream,
    videoTrack,
    onFrame,
    onReady,
    onError,
  } = setup();
  const start = tracker.start();
  expect(FakeWorker.instances).toHaveLength(0);
  expect(tracker.isReady).toBe(false);
  await start;
  await tracker.start();
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith({
    audio: false,
    video: { width: { ideal: 640 }, height: { ideal: 480 } },
  });
  expect(video.srcObject).toBe(stream);
  expect(video.play).toHaveBeenCalledOnce();
  expect(video.requestVideoFrameCallback).not.toHaveBeenCalled();
  const worker = workerAt(0);
  expect(worker.url.pathname).toContain("inference.worker");
  expect(worker.options.type).toBe("module");
  worker.emit({ type: "ready" });
  worker.emit({ type: "ready" });
  expect(onReady).toHaveBeenCalledOnce();
  expect(tracker.isReady).toBe(true);
  const callback = video.requestVideoFrameCallback.mock.calls[0]?.[0];
  callback(75, { mediaTime: 1 });
  callback(90, { mediaTime: 1 });
  expect(draw).toHaveBeenCalledWith(video, 0, 0, 640, 480);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledWith(
    { image: bitmap, timestampMs: 75 },
    [bitmap],
  );
  worker.emit({ type: "result", landmarks: [], timestampMs: 75 });
  expect(onFrame).toHaveBeenCalledWith({
    timestampMs: 75,
    stalled: false,
    mirrored: true,
    hands: [],
  });
  tracker.dispose();
  tracker.dispose();
  await tracker.start();
  expect(tracker.isReady).toBe(false);
  expect(videoTrack.stop).toHaveBeenCalledOnce();
  expect(videoTrack.onended).toBeNull();
  expect(video.srcObject).toBeNull();
  expect(video.cancelVideoFrameCallback).toHaveBeenCalledWith(83);
  expect(worker.terminate).toHaveBeenCalledOnce();
  callback(100, { mediaTime: 2 });
  expect(video.requestVideoFrameCallback).toHaveBeenCalledTimes(3);
  expect(vi.getTimerCount()).toBe(0);
  expect(onError).not.toHaveBeenCalled();
  expect(request).toHaveBeenCalledOnce();
});
test("stop before permission resolves releases only the late stream", async () => {
  const { tracker, request, video, videoTrack, stream, onReady, onError } =
    setup();
  let resolve: (s: unknown) => void = () => {};
  request.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  const pending = tracker.start();
  tracker.stop();
  const fresh = track();
  request.mockResolvedValueOnce(fresh.stream);
  await tracker.start();
  resolve(stream);
  await pending;
  expect(video.srcObject).toBe(fresh.stream);
  expect(videoTrack.stop).toHaveBeenCalledOnce();
  expect(fresh.videoTrack.stop).not.toHaveBeenCalled();
  expect(FakeWorker.instances).toHaveLength(1);
  tracker.dispose();
  FakeWorker.instances[0]?.emit({ type: "ready" });
  expect(onReady).not.toHaveBeenCalled();
  expect(onError).not.toHaveBeenCalled();
});
test("workerFailure terminates a hung session once and ignores obsolete messages", async () => {
  const { tracker, video, videoTrack, onFrame, onInactive, onError, onReady } =
    setup();
  await tracker.start();
  const old = workerAt(0);
  old.emit({ type: "ready" });
  video.requestVideoFrameCallback.mock.calls[0]?.[0](0, { mediaTime: 1 });
  vi.advanceTimersByTime(2000);
  expect(old.terminate).toHaveBeenCalledOnce();
  expect(videoTrack.stop).toHaveBeenCalledOnce();
  expect(onInactive).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenCalledWith("Hand tracking timed out.");
  await tracker.start();
  old.emit({ type: "ready" });
  old.emit({ type: "result", timestampMs: 0, landmarks: [] });
  old.onerror?.();
  expect(onReady).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenCalledOnce();
  expect(onFrame).not.toHaveBeenCalled();
  const current = workerAt(1);
  current.emit({ type: "ready" });
  current.onerror?.();
  expect(current.terminate).toHaveBeenCalledOnce();
  expect(onError).toHaveBeenLastCalledWith("Hand tracking worker stopped.");
  expect(onInactive).toHaveBeenCalledTimes(2);
});
test("insecureContext", async () => {
  const { tracker, request, onError } = setup();
  vi.stubGlobal("window", { isSecureContext: false });
  await tracker.start();
  expect(request).not.toHaveBeenCalled();
  expect(onError).toHaveBeenCalledWith(
    "Camera access requires HTTPS or localhost.",
  );
});
test.each([
  [
    "NotAllowedError",
    "Camera permission denied. Allow camera access to retry.",
  ],
  ["NotFoundError", "No camera found. Connect a camera and try again."],
  [
    "NotReadableError",
    "Camera unavailable. Check whether another app is using it.",
  ],
])("cameraError %s", async (name, text) => {
  const { tracker, request, onError } = setup();
  request.mockRejectedValueOnce(new DOMException("", name));
  await tracker.start();
  expect(onError).toHaveBeenCalledWith(text);
  expect(FakeWorker.instances).toHaveLength(0);
});
test.each([
  "model",
  "startup",
  "inference",
  "disconnect",
  "message",
  "create",
  "surface",
  "transfer",
])("release on %s failure", async (mode) => {
  const { tracker, video, videoTrack, onError, onInactive } = setup();
  if (mode === "create") vi.stubGlobal("Worker", undefined);
  if (mode === "surface")
    vi.stubGlobal(
      "OffscreenCanvas",
      class {
        getContext() {
          return null;
        }
      },
    );
  await tracker.start();
  const w = FakeWorker.instances[0];
  switch (mode) {
    case "model":
      w?.emit({ type: "error" });
      break;
    case "startup":
      vi.advanceTimersByTime(29999);
      expect(onError).not.toHaveBeenCalled();
      vi.advanceTimersByTime(1);
      break;
    case "inference":
      w?.emit({ type: "ready" });
      w?.emit({ type: "error" });
      break;
    case "disconnect":
      videoTrack.onended?.();
      break;
    case "message":
      w?.onmessageerror?.();
      break;
    case "surface":
      w?.emit({ type: "ready" });
      break;
    case "transfer":
      w?.emit({ type: "ready" });
      draw.mockImplementationOnce(() => {
        throw new Error();
      });
      video.requestVideoFrameCallback.mock.calls[0]?.[0](1, { mediaTime: 2 });
      break;
  }
  expect(onError).toHaveBeenCalledWith(
    {
      model: "Hand model could not load.",
      startup: "Hand model loading timed out.",
      inference: "Hand detection failed.",
      disconnect: "Camera disconnected.",
      message: "Hand tracking worker stopped.",
      create: "Tracking worker unavailable.",
      surface: "Camera frame unavailable.",
      transfer: "Camera frame unavailable.",
    }[mode],
  );
  expect(onInactive).toHaveBeenCalledOnce();
  expect(videoTrack.stop).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
test("animation fallback deduplicates video time and cancels", async () => {
  const { tracker, video } = setup();
  Reflect.deleteProperty(video, "requestVideoFrameCallback");
  const raf = vi.fn().mockReturnValue(77);
  const cancel = vi.fn();
  vi.stubGlobal("requestAnimationFrame", raf);
  vi.stubGlobal("cancelAnimationFrame", cancel);
  await tracker.start();
  const worker = workerAt(0);
  worker.emit({ type: "ready" });
  const frame = raf.mock.calls[0]?.[0];
  video.readyState = 1;
  frame(1);
  video.readyState = 2;
  frame(2);
  frame(3);
  expect(raf).toHaveBeenCalledTimes(4);
  expect(worker.postMessage).toHaveBeenCalledOnce();
  expect(worker.postMessage).toHaveBeenCalledWith(
    { image: bitmap, timestampMs: 2 },
    [bitmap],
  );
  tracker.stop();
  expect(cancel).toHaveBeenCalledWith(77);
});

test("model completion cancels startup timeout and ignores early results", async () => {
  const { tracker, onError, onFrame, onInactive } = setup();
  await tracker.start();
  const worker = FakeWorker.instances[0];
  worker?.emit({ type: "result", timestampMs: 1, landmarks: [] });
  expect(onFrame).not.toHaveBeenCalled();
  worker?.emit({ type: "ready" });
  vi.advanceTimersByTime(30000);
  expect(onError).not.toHaveBeenCalled();
  expect(onInactive).toHaveBeenCalledOnce();
  tracker.dispose();
});
