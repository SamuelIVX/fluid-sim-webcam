// Translate browser time to executed simulation ticks. Rendering never drains input.

import { LiveClock } from "../common/LiveClock";
import { parity } from "../common/params";
import type { GpuFluidSolver } from "../gpu/GpuFluidSolver";
import { Recorder } from "../record/Recorder";
import type { Parameters } from "../record/serialize";
import { type ControlSample, InputPipeline } from "../tracking/InputPipeline";
import type { HandFrame } from "../tracking/types";
import { brush, type SplatConfig, SplatController } from "./SplatController";

interface Hooks {
  accepted?: (tick: number, sample: ControlSample) => void;
  discontinuity?: (tick: number, dropped: number) => void;
  rejected?: (reason: string) => void;
}
export class FluidApp {
  readonly recorder = new Recorder();
  private parameters(): Parameters {
    return {
      ...this.config,
      fixedColor: [...this.config.fixedColor],
      iters: this.params.iters,
      decay: this.params.decay,
      visc: 0,
      diff: 0,
      solver: "jacobi",
    };
  }
  // The caller has just replaced the live solver with an empty tank.
  record(w: number, h: number, captureFps: number) {
    this.recorder.start({
      liveGridN: this.n,
      liveCanvas: { w, h },
      captureFps,
      seed: 0,
      mode: "fluid",
      params: this.parameters(),
    });
  }
  private clock = new LiveClock();
  private input: InputPipeline;
  private strokes: SplatController;
  private queue: ControlSample[] = [];
  private origin?: number;
  private cutoffSec = -Infinity;
  private paused = false;
  private restart = false;
  private config = brush;
  private params = { ...parity };
  constructor(
    private solver: Pick<GpuFluidSolver, "step" | "render">,
    private n: number,
    private hooks: Hooks = {},
  ) {
    this.input = new InputPipeline(n, 4 * n);
    this.strokes = new SplatController(n);
  }
  configure(config: SplatConfig, decay: number) {
    const radius = Math.fround(config.radiusFrac * this.n);
    if (!(radius > 0 && Number.isFinite(radius) && decay >= 0.98 && decay <= 1))
      throw new RangeError("Invalid radius or decay");
    const before = this.parameters();
    this.config = { ...config, fixedColor: [...config.fixedColor] };
    this.params = { ...parity, decay };
    if (this.recorder.active) {
      const next = this.parameters();
      for (const key of Object.keys(next) as (keyof Parameters)[]) {
        if (JSON.stringify(before[key]) !== JSON.stringify(next[key]))
          this.recorder.change(key, next[key]);
      }
    }
  }
  private enqueue(sample?: ControlSample) {
    if (!sample || this.paused) return;
    this.queue.push(sample);
  }
  source(ms: number, source: "pointer" | "camera") {
    this.enqueue(this.input.reset(ms, source));
  }
  hand(frame: HandFrame) {
    if (!this.paused && frame.timestampMs / 1000 >= this.cutoffSec)
      this.enqueue(this.input.ingest(frame));
  }
  pointer(canvas: HTMLCanvasElement, e: PointerEvent) {
    if (!this.paused) this.enqueue(this.input.pointerEvent(canvas, e));
  }
  private breakStroke(dropped: number) {
    this.strokes.reset();
    this.restart = true;
    if (this.recorder.active) this.recorder.interrupt();
    this.hooks.discontinuity?.(this.clock.tick, dropped);
  }
  suspend(paused: boolean, ms: number) {
    this.paused = paused;
    this.clock.suspend(paused);
    this.origin = undefined;
    this.queue = [];
    this.input.reset(ms);
    this.breakStroke(0);
  }
  private step = (tick: number) => {
    const splats = [];
    const pending: ControlSample[] = [];
    for (const sample of this.queue) {
      const tSec = sample.tSec - (this.origin ?? 0);
      // Match LiveClock rounding on exact tick boundaries.
      if (tSec * 60 + 1e-9 >= tick + 1) {
        pending.push(sample);
        continue;
      }
      const start = this.restart && sample.active;
      const control = {
        ...sample,
        tSec: Math.max(0, tSec),
        strokeStart: start || sample.strokeStart,
        gridVel: start ? { x: 0, y: 0 } : sample.gridVel,
      };
      try {
        splats.push(...this.strokes.fromSample(control, this.config));
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        this.strokes.reset();
        this.restart = true;
        this.hooks.rejected?.(String(error));
        continue;
      }
      this.restart = false;
      if (this.recorder.active) this.recorder.ingest(control);
      this.hooks.accepted?.(tick, control);
    }
    this.queue = pending;
    this.solver.step(parity.dt, splats, this.params);
    this.recorder.complete();
  };
  frame(ms: number) {
    if (this.paused) return;
    this.origin ??= ms / 1000 - this.clock.tick / 60;
    const before = this.clock.tick;
    this.clock.advance(ms, this.step, (dropped) => {
      this.origin = (this.origin ?? 0) + dropped / 60;
      // Drop only the expired intervals. A slow renderer can overrun every
      // frame, even when a pointer or detector just delivered a fresh point.
      this.cutoffSec = this.origin + this.clock.tick / 60;
      this.queue = this.queue.filter((sample) => sample.tSec >= this.cutoffSec);
      this.breakStroke(dropped);
    });
    if (before !== this.clock.tick) this.solver.render();
  }
}
