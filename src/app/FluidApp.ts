// Translate browser time to executed simulation ticks. Rendering never drains input.

import * as v from "valibot";
import { LiveClock } from "../common/LiveClock";
import { parity, vorticityLevels } from "../common/params";
import { checkPlant, plantDefaults } from "../lsystem/pose";
import { Recorder } from "../record/Recorder";
import {
  type ModeParameters,
  type SettingKey,
  validateMode,
} from "../record/serialize";
import { defaults } from "../sim/FluidSimulation";
import { chemicalDefaults } from "../sim/modes/chemistry";
import { swarmDefaults } from "../sim/modes/swarm";
import type { GridConfig } from "../sim/Simulation";
import { type ControlSample, InputPipeline } from "../tracking/InputPipeline";
import type { HandFrame } from "../tracking/types";
import { gradientSchema } from "./gradient";
import type { ModeHost } from "./ModeHost";
import type { Metrics } from "./performance";
import type { SplatConfig } from "./SplatController";

interface Hooks {
  accepted?: (tick: number, sample: ControlSample) => void;
  discontinuity?: (tick: number, dropped: number) => void;
  rejected?: (reason: string) => void;
}
export class FluidApp {
  readonly recorder = new Recorder();
  private params: ModeParameters = structuredClone(defaults);
  private get n() {
    return this.host.grid.simN;
  }
  get settings() {
    return this.params;
  }
  select(id: string, seed: number, params?: ModeParameters) {
    if (params) validateMode(id, params, "initial");
    this.host.select(id, seed);
    this.params = structuredClone(
      params ??
        (id === "lsystem"
          ? plantDefaults
          : id === "grayscott"
            ? chemicalDefaults
            : id === "physarum"
              ? swarmDefaults
              : defaults),
    );
    if (!params)
      for (const spec of this.host.mode.paramSpec)
        if (spec.key !== "vorticityStrength")
          this.params = { ...this.params, [spec.key]: spec.default };
    this.queue = [];
    this.restart = true;
    if (this.recorder.active) this.recorder.mode(id, seed, this.params);
  }
  resize(grid: GridConfig, ms: number) {
    if (this.recorder.active) throw new Error("Stop recording before resizing");
    this.host.resize(grid);
    // Release pointer capture and retain the latest accepted timestamp across grids.
    const cutoff = this.input.reset(ms);
    this.input = new InputPipeline(this.n, 4 * this.n, this.selectedSource);
    this.input.reset(Math.max(ms, cutoff.tSec * 1000));
    this.queue = [];
    this.restart = true;
  }
  stop(ms: number) {
    this.suspend(true, ms);
    this.host.stop();
  }
  // The caller has just replaced the live solver with an empty tank.
  record(w: number, h: number, captureFps: number) {
    this.recorder.start({
      liveGridN: this.n,
      liveCanvas: { w, h },
      captureFps,
      seed: this.host.seed,
      mode: this.host.mode.id,
      params: this.params,
    });
  }
  private clock = new LiveClock();
  private input: InputPipeline;
  private selectedSource: "pointer" | "camera" = "pointer";
  private queue: ControlSample[] = [];
  private origin?: number;
  private cutoffSec = -Infinity;
  private paused = false;
  private restart = false;
  constructor(
    readonly host: ModeHost,
    private hooks: Hooks = {},
  ) {
    this.input = new InputPipeline(this.n, 4 * this.n);
  }
  parameter(key: string, value: number) {
    const spec = this.host.mode.paramSpec.find((p) => p.key === key);
    if (
      !spec ||
      !Number.isFinite(value) ||
      (key === "vorticityStrength" &&
        (!("solver" in this.params) || !vorticityLevels.includes(value))) ||
      (key === "count" && !Number.isInteger(value)) ||
      value < spec.min ||
      value > spec.max
    )
      throw new RangeError(`Invalid parameter: ${key}`);
    if (
      key === "vorticityStrength" &&
      value === 0 &&
      !("vorticityStrength" in this.params)
    )
      return;
    const next = { ...this.params, [key]: value };
    if ("minAngle" in next) checkPlant(next);
    this.update(next);
  }
  configure(config: SplatConfig, decay: number) {
    if (!("solver" in this.params))
      throw new Error("Ink controls require fluid");
    const radius = Math.fround(config.radiusFrac * this.n);
    if (!(radius > 0 && Number.isFinite(radius) && decay >= 0.98 && decay <= 1))
      throw new RangeError("Invalid radius or decay");
    this.update({
      ...this.params,
      forceGain: config.forceGain,
      radiusFrac: config.radiusFrac,
      maxDelta: config.maxDelta,
      colorScheme:
        typeof config.colorScheme === "object"
          ? v.parse(gradientSchema, config.colorScheme)
          : config.colorScheme,
      fixedColor: [...config.fixedColor],
      decay,
    });
  }
  private update(next: ModeParameters) {
    const before = this.params;
    this.params = next;
    if (this.recorder.active) {
      for (const key of Object.keys(next) as SettingKey[]) {
        const value = Reflect.get(next, key);
        if (JSON.stringify(Reflect.get(before, key)) !== JSON.stringify(value))
          this.recorder.change(key, value);
      }
    }
  }
  private enqueue(sample?: ControlSample) {
    if (!sample || this.paused) return;
    this.queue.push(sample);
  }
  source(ms: number, source: "pointer" | "camera") {
    this.selectedSource = source;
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
    this.host.clearInput();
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
  private captureMs?: number;
  private measuring = false;
  private step = (tick: number) => {
    const controls: ControlSample[] = [];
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
        this.host.accept(control, this.params);
        controls.push(control);
      } catch (error) {
        if (!(error instanceof RangeError)) throw error;
        // End the stroke in order, even when this tick already accepted a point.
        const reset: ControlSample = {
          tSec: control.tSec,
          active: false,
          strokeStart: false,
          gridPos: { x: 0, y: 0 },
          gridVel: { x: 0, y: 0 },
        };
        this.host.clearInput();
        controls.push(reset);
        if (this.recorder.active) this.recorder.ingest(reset);
        this.restart = true;
        this.hooks.rejected?.(String(error));
        continue;
      }
      this.restart = false;
      if (this.recorder.active) this.recorder.ingest(control);
      // Before rebasing, camera samples use the main-thread video callback clock.
      if (sample.landmarks && this.measuring)
        this.captureMs = sample.tSec * 1000;
      this.hooks.accepted?.(tick, control);
    }
    this.queue = pending;
    this.host.step(parity.dt, controls, this.params);
    this.recorder.complete();
  };
  frame(ms: number, metrics?: Metrics) {
    if (this.paused) return;
    this.measuring = !!metrics;
    this.captureMs = undefined;
    let skipped = 0;
    this.origin ??= ms / 1000 - this.clock.tick / 60;
    const before = this.clock.tick;
    this.clock.advance(ms, this.step, (dropped) => {
      skipped = dropped;
      this.origin = (this.origin ?? 0) + dropped / 60;
      // Drop only the expired intervals. A slow renderer can overrun every
      // frame, even when a pointer or detector just delivered a fresh point.
      this.cutoffSec = this.origin + this.clock.tick / 60;
      this.queue = this.queue.filter((sample) => sample.tSec >= this.cutoffSec);
      this.breakStroke(dropped);
    });
    if (before !== this.clock.tick) {
      this.host.render();
      if (this.captureMs !== undefined)
        metrics?.submit(this.captureMs, performance.now());
    }
    metrics?.frame(ms, this.clock.tick - before, skipped);
  }
}
