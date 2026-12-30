// Landmarks are raw, top-left detector coordinates. Mirroring is presentation only.
export interface Landmark {
  x: number;
  y: number;
  z: number;
}
export interface Hand {
  id: number;
  landmarks: Landmark[];
}
export interface HandFrame {
  timestampMs: number;
  hands: Hand[];
  mirrored: boolean;
  stalled: boolean;
}
export interface HandTrackerEvents {
  onFrame: (frame: HandFrame) => void;
  onInactive: () => void;
  onError: (message: string) => void;
  onReady: () => void;
}
export type RequestFrame = { image: ImageBitmap; timestampMs: number };
export type Result =
  | { type: "ready" }
  | { type: "error" }
  | { type: "result"; timestampMs: number; landmarks: Landmark[][] };
