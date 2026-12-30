// Stage changes until a successful step commits the entire tick.
import type { ControlSample } from "../tracking/InputPipeline";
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
export class Recorder {
  private current?: MotionRecording;
  private pending: MotionEvent[] = [];
  private gap = false;
  get active() {
    return !!this.current;
  }
  start(initial: Start) {
    this.current = {
      ...structuredClone(initial),
      schemaVersion: 1,
      tickRate: 60,
      totalTicks: 0,
      events: [],
    };
    this.pending = [];
    this.gap = false;
  }
  private time() {
    const r = this.current;
    if (!r) throw new Error("Start recording first");
    return {
      tick: r.totalTicks,
      sequence: r.events.length + this.pending.length,
      tSec: r.totalTicks / 60,
    };
  }
  change<K extends SettingKey>(
    key: K,
    value: K extends keyof Parameters ? Parameters[K] : number,
  ) {
    this.pending.push({
      ...this.time(),
      kind: "setting",
      key,
      value: structuredClone(value),
    });
  }
  mode(mode: string, seed: number, params: ModeParameters) {
    this.pending.push({
      ...this.time(),
      kind: "mode",
      mode,
      seed,
      params: structuredClone(params),
    });
  }
  interrupt() {
    this.gap = true;
  }
  private resume() {
    if (!this.gap) return;
    this.gap = false;
    this.pending.push({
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
    this.pending.push({
      ...this.time(),
      ...structuredClone(sample),
      kind: "control",
    });
  }
  complete() {
    if (!this.current) return;
    this.resume();
    for (const event of this.pending) this.current.events.push(event);
    this.current.totalTicks++;
    this.pending = [];
  }
  stop() {
    const r = this.current;
    this.current = undefined;
    this.pending = [];
    if (!r?.totalTicks) return;
    r.schemaVersion = recordingVersion(r);
    return r;
  }
}
