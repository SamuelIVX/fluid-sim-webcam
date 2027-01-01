// Keep pointer controls independent. Import tracking code only after a deliberate click.
import type { Metrics } from "./app/performance";
import type { HandTracker } from "./tracking/HandTracker";

import type { HandFrame } from "./tracking/types";

export function trackingPanel(
  metrics: () => Metrics | undefined,
  controls?: {
    start: () => void;
    frame: (frame: HandFrame) => void;
    stop: () => void;
    inactive: () => void;
  },
) {
  const button = document.querySelector<HTMLButtonElement>("#camera");
  const message = document.querySelector("#camera-status");
  const preview = document.querySelector("video");
  if (!button || !message || !preview)
    throw new Error("Missing camera controls");
  let tracker: HandTracker | undefined;
  let enabled = false;
  let generation = 0;
  const stop = (reason = "Camera off.") => {
    generation++;
    metrics()?.stopTracking(performance.now());
    controls?.stop();
    enabled = false;
    tracker?.dispose();
    tracker = undefined;
    preview.hidden = true;
    button.textContent = "Enable camera";
    message.textContent = reason;
  };
  button.onclick = async () => {
    if (enabled) {
      stop();
      return;
    }
    if (!window.isSecureContext) {
      stop("Camera access requires HTTPS or localhost.");
      return;
    }
    enabled = true;
    controls?.start();
    const id = ++generation;
    button.textContent = "Stop camera";
    message.textContent = "Waiting for camera permission and the hand model…";
    try {
      const { HandTracker } = await import("./tracking/HandTracker");
      if (id !== generation) return;
      tracker = new HandTracker(preview, {
        measuring: () => !!metrics(),
        onReady: () => {
          preview.hidden = false;
          message.textContent = "Looking for hands…";
        },
        onFrame: (frame) => {
          metrics()?.result(
            performance.now(),
            frame.inferenceMs,
            frame.timestampMs,
          );
          controls?.frame(frame);
          const text = frame.hands.length
            ? `Tracking ${frame.hands.length === 1 ? "one hand" : "two hands"}`
            : "No hands detected.";
          if (message.textContent !== text) message.textContent = text;
        },
        onInactive: () => {
          metrics()?.stopTracking(performance.now());
          controls?.inactive();
          message.textContent = "Tracking paused. Waiting for a fresh frame…";
        },
        onError: (reason) => stop(`${reason} Mouse controls remain available.`),
      });
      await tracker.start();
    } catch {
      if (id === generation)
        stop("Tracking unavailable. Mouse controls remain available.");
    }
  };
  window.addEventListener("pagehide", () => stop());
}
