// One selected source per session. Positions are grid edges and velocities are cells/s.
import { OneEuroPoint2D } from "../common/oneEuro";
import { PointerAdapter } from "./PointerAdapter";
import { normalizedToGrid, type Point } from "./transform";
import type { HandFrame, Landmark } from "./types";

export interface ControlSample {
  tSec: number;
  active: boolean;
  strokeStart: boolean;
  gridPos: Point;
  gridVel: Point;
  landmarks?: Landmark[];
}
type Source = "camera" | "pointer";

export class InputPipeline {
  private pointer = new PointerAdapter();
  private filters: OneEuroPoint2D[] = [];
  private handId?: number;
  private previous?: Point;
  private last = -Infinity;

  constructor(
    private n: number,
    private maxVel: number,
    private source: Source = "pointer",
    private point = 8,
    private startMs = 0,
  ) {
    if (
      !Number.isSafeInteger(n) ||
      n < 1 ||
      !Number.isFinite(startMs) ||
      !(maxVel > 0 && Number.isFinite(maxVel)) ||
      !Number.isInteger(point) ||
      point < 0 ||
      point >= 21
    )
      throw new RangeError("Invalid motion settings");
  }

  /** Call on source selection, suspension or tracker loss. Keep the stale-frame watermark. */
  reset(ms: number, source: Source = this.source): ControlSample {
    if (!Number.isFinite(ms)) throw new RangeError("Invalid reset time");
    this.source = source;
    this.pointer.release();
    this.filters = [];
    this.handId = undefined;
    this.previous = undefined;
    this.last = Math.max(this.startMs, this.last, ms);
    return {
      tSec: (this.last - this.startMs) / 1000,
      active: false,
      strokeStart: false,
      gridPos: { x: 0, y: 0 },
      gridVel: { x: 0, y: 0 },
    };
  }

  ingest(frame: HandFrame): ControlSample | undefined {
    const ms = frame.timestampMs;
    if (
      this.source !== "camera" ||
      !Number.isFinite(ms) ||
      ms < this.startMs ||
      ms <= this.last
    )
      return;
    const hand =
      this.handId === undefined
        ? frame.hands[0]
        : frame.hands.find((h) => h.id === this.handId);
    if (hand?.landmarks.length !== 21 || frame.stalled) return this.reset(ms);
    this.handId = hand.id;
    const landmarks = hand.landmarks.map((p, i) => {
      this.filters[i] ??= new OneEuroPoint2D();
      const xy = this.filters[i].update(p, (ms - this.last) / 1000);
      return { ...normalizedToGrid(xy, this.n, frame.mirrored), z: p.z };
    });
    const tip = landmarks[this.point];
    if (!tip) return this.reset(ms);
    return { ...this.motion(ms, { x: tip.x, y: tip.y }), landmarks };
  }

  pointerEvent(
    canvas: HTMLCanvasElement,
    e: PointerEvent,
  ): ControlSample | undefined {
    const ms = e.timeStamp;
    if (this.source !== "pointer" || !Number.isFinite(ms) || ms < this.startMs)
      return;
    // End events can share a timestamp with the last move.
    if (
      ms < this.last ||
      (ms === this.last &&
        (e.type === "pointerdown" || e.type === "pointermove"))
    )
      return;
    const pos = this.pointer.read(canvas, e);
    if (pos === undefined) return;
    if (!pos) return this.reset(ms);
    return this.motion(ms, normalizedToGrid(pos, this.n, false));
  }

  private motion(ms: number, gridPos: Point): ControlSample {
    const prev = this.previous;
    const dt = (ms - this.last) / 1000;
    this.previous = gridPos;
    this.last = ms;
    const x = prev ? (gridPos.x - prev.x) / dt : 0;
    const y = prev ? (gridPos.y - prev.y) / dt : 0;
    const scale = this.maxVel / Math.max(this.maxVel, Math.hypot(x, y));
    return {
      tSec: (ms - this.startMs) / 1000,
      active: true,
      strokeStart: !prev,
      gridPos,
      gridVel: { x: x * scale, y: y * scale },
    };
  }
}
