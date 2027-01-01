// Terminating this worker also releases its detector and in-flight frame.
import { loadDetector } from "./detector";
import type { RequestFrame, Result } from "./types";

function send(message: Result) {
  postMessage(message);
}
loadDetector()
  .then((detector) => {
    self.onmessage = ({ data }: MessageEvent<RequestFrame>) => {
      const { image, timestampMs } = data;
      try {
        const start = data.measure ? performance.now() : undefined;
        const { landmarks } = detector.detectForVideo(image, timestampMs);
        const result: Result = { type: "result", timestampMs, landmarks };
        if (start !== undefined) result.inferenceMs = performance.now() - start;
        send(result);
      } catch {
        send({ type: "error" });
      } finally {
        image.close();
      }
    };
    send({ type: "ready" });
  })
  .catch(() => send({ type: "error" }));
