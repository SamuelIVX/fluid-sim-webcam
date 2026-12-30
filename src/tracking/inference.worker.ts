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
        const { landmarks } = detector.detectForVideo(image, timestampMs);
        send({ type: "result", timestampMs, landmarks });
      } catch {
        send({ type: "error" });
      } finally {
        image.close();
      }
    };
    send({ type: "ready" });
  })
  .catch(() => send({ type: "error" }));
