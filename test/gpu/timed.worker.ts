// Time the production worker's synchronous detector call without shipping instrumentation.
import { HandLandmarker } from "@mediapipe/tasks-vision";

const proto = HandLandmarker.prototype;
const detect = proto.detectForVideo;
proto.detectForVideo = function (image, timestamp, options) {
  const start = performance.now();
  const result = detect.call(this, image, timestamp, options);
  postMessage({
    type: "duration",
    timestamp,
    duration: performance.now() - start,
  });
  return result;
};
await import("../../src/tracking/inference.worker");
