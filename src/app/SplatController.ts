// Convert continuous grid edges to the solver's zero-based cell centers.
import type { Splat } from "../gpu/steps";
import type { ControlSample } from "../tracking/InputPipeline";
import type { Point } from "../tracking/transform";

import { type Gradient, sampleGradient } from "./gradient";
export interface SplatConfig {
  forceGain: number;
  radiusFrac: number;
  maxDelta: number;
  colorScheme: "speed" | "fixed" | Gradient;
  fixedColor: Splat["color"];
}
export const brush: SplatConfig = {
  forceGain: 0.65,
  radiusFrac: 0.005,
  maxDelta: 1.2,
  colorScheme: "speed",
  fixedColor: [1, 0.12, 0.32],
};

export function centerCount(distance: number, radius: number) {
  if (!(radius > 0 && Number.isFinite(radius)))
    throw new RangeError("Invalid brush radius");
  const count = Math.max(1, Math.ceil(distance / radius));
  if (!Number.isFinite(count) || count > 512)
    throw new RangeError(
      "Stroke exceeds the 512-center limit. Increase the brush radius.",
    );
  return count;
}

export class SplatController {
  private previous?: Point;
  constructor(private n: number) {}
  reset() {
    this.previous = undefined;
  }
  fromSample(sample: ControlSample, c: SplatConfig): Splat[] {
    if (!sample.active) {
      this.reset();
      return [];
    }
    const end = sample.gridPos;
    const start = sample.strokeStart ? end : (this.previous ?? end);
    const x = end.x - start.x,
      y = end.y - start.y;
    const radius = c.radiusFrac * this.n;
    const count = centerCount(Math.hypot(x, y), radius);
    const { x: vx, y: vy } = sample.gridVel;
    const speed = Math.hypot(vx, vy);
    const gain =
      Math.min(c.forceGain, (c.maxDelta * this.n) / (speed || 1)) / count;
    const t = Math.min(1, speed / (2 * this.n));
    const rgb: Splat["color"] =
      c.colorScheme === "fixed"
        ? c.fixedColor
        : typeof c.colorScheme === "object"
          ? sampleGradient(c.colorScheme, t)
          : [0.03 + 0.94 * t, 0.65 + 0.35 * t, 1 - 0.45 * t];
    const color: Splat["color"] = [
      rgb[0] / count,
      rgb[1] / count,
      rgb[2] / count,
    ];
    this.previous = end;
    return Array.from({ length: count }, (_, i) => ({
      gridX: start.x + x * ((i + 1) / count) - 0.5,
      gridY: start.y + y * ((i + 1) / count) - 0.5,
      dx: vx * gain,
      dy: vy * gain,
      radius,
      color,
    }));
  }
}
