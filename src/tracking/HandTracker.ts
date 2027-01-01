// Each start owns its camera, worker and deadlines. Old callbacks cannot reach a new session.
import { Camera, cameraError } from "./Camera";
import { InferenceQueue } from "./scheduling";
import type { HandTrackerEvents, Result } from "./types";

interface Session {
  camera: Camera;
  worker?: Worker;
  queue?: InferenceQueue;
  startup?: ReturnType<typeof setTimeout>;
}
export class HandTracker {
  private session?: Session;
  private disposed = false;
  constructor(
    private video: HTMLVideoElement,
    private events: HandTrackerEvents,
  ) {}
  get isReady() {
    return Boolean(this.session?.queue);
  }
  onFrame: HandTrackerEvents["onFrame"] = (frame) => this.events.onFrame(frame);
  // Opening the camera starts model loading. Only onReady enables inference.
  async start() {
    if (this.disposed || this.session) return;
    if (!window.isSecureContext) {
      this.events.onError("Camera access requires HTTPS or localhost.");
      return;
    }
    const session: Session = { camera: new Camera(this.video) };
    this.session = session;
    const fail = (message: string) => {
      if (this.session !== session) return;
      const queue = session.queue;
      this.stop();
      if (queue) queue.inactive();
      else this.events.onInactive();
      this.events.onError(message);
    };
    try {
      await session.camera.open(() => fail("Camera disconnected."));
    } catch (error) {
      fail(cameraError(error));
      return;
    }
    if (this.session !== session) return;
    try {
      const worker = new Worker(
        new URL("./inference.worker.ts", import.meta.url),
        { type: "module" },
      );
      session.worker = worker;
      const crash = () => fail("Hand tracking worker stopped.");
      worker.onerror = crash;
      worker.onmessageerror = crash;
      session.startup = setTimeout(
        () => fail("Hand model loading timed out."),
        30000,
      );
      worker.onmessage = ({ data }: MessageEvent<Result>) => {
        if (this.session !== session) return;
        if (data.type === "error") {
          fail(
            session.queue
              ? "Hand detection failed."
              : "Hand model could not load.",
          );
          return;
        }
        if (data.type === "result") {
          session.queue?.result(
            data.timestampMs,
            data.landmarks,
            data.inferenceMs,
          );
          return;
        }
        if (data.type !== "ready" || session.queue) return;
        clearTimeout(session.startup);
        const queue = new InferenceQueue(
          (frame) => {
            if (this.events.measuring?.()) frame.measure = true;
            worker.postMessage(frame, [frame.image]);
          },
          { ...this.events, onError: fail, onFrame: this.onFrame },
        );
        session.queue = queue;
        try {
          session.camera.watch((time, stamp, image) => {
            try {
              queue.capture(time, stamp, image);
            } catch {
              fail("Camera frame unavailable.");
            }
          });
          this.events.onReady();
        } catch {
          fail("Camera frame unavailable.");
        }
      };
    } catch {
      fail("Tracking worker unavailable.");
    }
  }
  stop() {
    const session = this.session;
    this.session = undefined;
    if (!session) return;
    clearTimeout(session.startup);
    session.queue?.stop();
    session.worker?.terminate();
    session.camera.stop();
  }
  dispose() {
    this.disposed = true;
    this.stop();
  }
}
