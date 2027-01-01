// One active transfer and at most one owned bitmap, replaced by newer input.
import { Identities } from "./identity";
import type { HandTrackerEvents, Landmark, RequestFrame } from "./types";

export class InferenceQueue {
  private identities = new Identities();
  private mediaTime = -Infinity;
  private timestamp = -Infinity;
  private active?: number;
  private pending?: RequestFrame;
  private deadline?: ReturnType<typeof setTimeout>;
  private silence?: ReturnType<typeof setTimeout>;
  private stopped = false;
  private lost = false;
  private cutoff = -Infinity;
  constructor(
    private send: (frame: RequestFrame) => void,
    private events: HandTrackerEvents,
  ) {
    this.armLoss();
  }
  private armLoss() {
    clearTimeout(this.silence);
    this.silence = setTimeout(() => {
      this.cutoff = performance.now();
      this.pending?.image.close();
      this.pending = undefined;
      this.inactive();
    }, 251);
  }
  inactive() {
    if (this.lost) return;
    this.lost = true;
    this.events.onInactive();
  }
  capture(mediaTime: number, timestampMs: number, image: () => ImageBitmap) {
    if (
      this.stopped ||
      !Number.isFinite(mediaTime) ||
      !Number.isFinite(timestampMs) ||
      mediaTime <= this.mediaTime ||
      timestampMs <= this.timestamp ||
      timestampMs <= this.cutoff
    )
      return;
    this.mediaTime = mediaTime;
    this.timestamp = timestampMs;
    const frame = { timestampMs, image: image() };
    if (this.active !== undefined) {
      this.pending?.image.close();
      this.pending = frame;
    } else this.dispatch(frame);
  }
  private dispatch(frame: RequestFrame) {
    this.active = frame.timestampMs;
    this.deadline = setTimeout(
      () => this.events.onError("Hand tracking timed out."),
      2000,
    );
    try {
      this.send(frame);
    } catch {
      frame.image.close();
      this.events.onError("Unable to send the camera frame.");
    }
  }
  result(timestampMs: number, landmarks: Landmark[][], inferenceMs?: number) {
    if (this.stopped || timestampMs !== this.active) return;
    clearTimeout(this.deadline);
    this.active = undefined;
    if (timestampMs > this.cutoff) {
      const frame = this.identities.frame(timestampMs, landmarks, this.lost);
      this.lost = false;
      this.armLoss();
      if (inferenceMs !== undefined) frame.inferenceMs = inferenceMs;
      this.events.onFrame(frame);
    }
    if (this.pending) {
      const next = this.pending;
      this.pending = undefined;
      this.dispatch(next);
    }
  }
  stop() {
    this.stopped = true;
    clearTimeout(this.silence);
    clearTimeout(this.deadline);
    this.pending?.image.close();
    this.pending = undefined;
  }
}
