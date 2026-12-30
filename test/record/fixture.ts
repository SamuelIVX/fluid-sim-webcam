// A stroke followed by idle ticks. No camera input is required.
import { brush } from "../../src/app/SplatController";
import type { MotionRecording, Parameters } from "../../src/record/serialize";
export const params: Parameters = {
  ...brush,
  fixedColor: [...brush.fixedColor],
  solver: "jacobi",
  visc: 0,
  diff: 0,
  iters: 30,
  decay: 0.995,
};
export const point = {
  kind: "control",
  tick: 0,
  tSec: 0,
  sequence: 0,
  active: true,
  strokeStart: true,
  gridPos: { x: 16, y: 32 },
  gridVel: { x: 0, y: 0 },
} as const;
export function clip(totalTicks = 3, n = 64): MotionRecording {
  return {
    schemaVersion: 1,
    tickRate: 60,
    captureFps: 30,
    liveGridN: n,
    liveCanvas: { w: n, h: n },
    totalTicks,
    mode: "fluid",
    seed: 17,
    params: { ...params },
    events: [{ ...point, gridPos: { x: n / 4, y: n / 2 } }],
  };
}
