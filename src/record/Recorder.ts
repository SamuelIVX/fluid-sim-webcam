// Stage changes until a successful step commits the entire tick.
import type { ControlSample } from "../tracking/InputPipeline";
import {
  maxEvents,
  maxMotionBytes,
  maxTicks,
  tickRate,
  utf8Bytes,
} from "./limits";
import {
  type ModeParameters,
  type MotionEvent,
  type MotionRecording,
  type Parameters,
  recordingVersion,
  type SettingKey,
} from "./serialize";

type Start = Omit<
  MotionRecording,
  "schemaVersion" | "tickRate" | "totalTicks" | "events"
>;
function snapshot(params: ModeParameters) {
  const copy = structuredClone(params);
  if ("solver" in copy && copy.vorticityStrength === 0)
    delete copy.vorticityStrength;
  return copy;
}
export class Recorder {
  private current?: MotionRecording;
  private pending: MotionEvent[] = [];
  private gap = false;
  private gradient?: Parameters["colorScheme"];
  // Only the last editor value before a control or mode boundary affects the tick.
  private flushGradient() {
    if (!this.gradient) return;
    this.stage({
      ...this.time(),
      kind: "setting",
      key: "colorScheme",
      value: this.gradient,
    });
    this.gradient = undefined;
  }
  private bytes = 0;
  limit?: string;
  get active() {
    return !!this.current;
  }
  start(initial: Start) {
    this.current = {
      ...initial,
      liveCanvas: { ...initial.liveCanvas },
      params: snapshot(initial.params),
      schemaVersion: 1,
      tickRate,
      totalTicks: 0,
      events: [],
    };
    this.pending = [];
    this.gradient = undefined;
    this.gap = false;
    this.limit = undefined;
    // Reserve the widest final tick count. All supported versions have one digit.
    this.bytes = utf8Bytes(
      JSON.stringify({ ...this.current, totalTicks: maxTicks }),
    );
  }
  private time() {
    const r = this.current;
    if (!r) throw new Error("Start recording first");
    return {
      tick: r.totalTicks,
      sequence: r.events.length + this.pending.length,
      tSec: r.totalTicks / r.tickRate,
    };
  }
  private stage(event: MotionEvent) {
    if (this.limit) return;
    if (event.sequence >= maxEvents) {
      this.limit = `${maxEvents} events`;
      return;
    }
    this.bytes += utf8Bytes(JSON.stringify(event)) + (event.sequence ? 1 : 0);
    if (this.bytes > maxMotionBytes) {
      this.limit = `${maxMotionBytes} motion bytes`;
      return;
    }
    this.pending.push(event);
  }
  change<K extends SettingKey>(
    key: K,
    value: K extends keyof Parameters ? Parameters[K] : number,
  ) {
    if (key === "colorScheme") {
      if (!this.current) throw new Error("Start recording first");
      this.gradient =
        typeof value === "object" && !Array.isArray(value)
          ? structuredClone(value as Parameters["colorScheme"])
          : undefined;
      if (this.gradient) return;
    }
    this.stage({
      ...this.time(),
      kind: "setting",
      key,
      value: structuredClone(value),
    });
  }
  mode(mode: string, seed: number, params: ModeParameters) {
    this.flushGradient();
    this.stage({
      ...this.time(),
      kind: "mode",
      mode,
      seed,
      params: snapshot(params),
    });
  }
  interrupt() {
    this.gap = true;
  }
  private resume() {
    this.flushGradient();
    if (!this.gap) return;
    this.gap = false;
    this.stage({
      ...this.time(),
      kind: "control",
      active: false,
      strokeStart: false,
      gridPos: { x: 0, y: 0 },
      gridVel: { x: 0, y: 0 },
    });
  }
  ingest(sample: ControlSample) {
    this.resume();
    this.stage({
      ...structuredClone(sample),
      ...this.time(),
      tSec: sample.tSec,
      kind: "control",
    });
  }
  complete() {
    if (!this.current) return;
    this.resume();
    if (this.limit) return;
    for (const event of this.pending) this.current.events.push(event);
    this.current.totalTicks++;
    if (this.current.totalTicks === maxTicks) this.limit = `${maxTicks} ticks`;
    this.pending = [];
  }
  stop() {
    const r = this.current;
    this.current = undefined;
    this.gradient = undefined;
    this.pending = [];
    if (!r?.totalTicks) return;
    r.schemaVersion = recordingVersion(r);
    return r;
  }
}
