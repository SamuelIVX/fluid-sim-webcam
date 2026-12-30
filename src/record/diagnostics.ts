// Device information is supplied explicitly by the user, never collected on import.
import type { MotionRecording } from "./serialize";
export function diagnostics(
  recording: MotionRecording,
  revision: string,
  device: { browser?: string; gpu?: string },
) {
  return {
    revision,
    device: { browser: device.browser, gpu: device.gpu },
    recording,
  };
}
