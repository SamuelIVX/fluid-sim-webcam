// One isolated simulation per mode, one awaited output per recorded tick.
import { storage } from "../app/performance";
import { exportLimit } from "../capabilities";
import type { GridConfig } from "../gpu/steps";
import type { ControlSample } from "../tracking/InputPipeline";
import { tickRate } from "./limits";
import {
  includesMode,
  type ModeParameters,
  type MotionRecording,
  preflight,
  validated,
} from "./serialize";

export interface OfflineOpts {
  gridScale: number;
  canvasScale: number;
  jacobiIters?: number;
  tickRate: number;
  output: "preview" | "webm" | "png";
}
export interface Simulation {
  step(controls: ControlSample[], settings: ModeParameters, dt: number): void;
  dispose(): void;
}
export interface Factory {
  supports: (mode: string) => boolean;
  create(mode: string, seed: number, grid: GridConfig): Simulation;
}
export const byteLimit = 512 * 1024 * 1024;
// Dividing by the original width and scaling back can miss by one rounding step.
export function pixelsAtScale(value: number) {
  const nearest = Math.round(value);
  return Math.abs(value - nearest) <= Number.EPSILON * value ? nearest : value;
}
export function plan(
  r: MotionRecording,
  o: OfflineOpts,
  textureLimit: number,
  live: GridConfig & { physarum?: boolean },
) {
  if (o.tickRate !== tickRate) throw new Error("tickRate must be 60");
  if (
    o.jacobiIters !== undefined &&
    (!Number.isInteger(o.jacobiIters) || o.jacobiIters > 256)
  )
    throw new Error("Invalid jacobiIters");
  const grid = {
    simN: r.liveGridN * o.gridScale,
    canvasW: pixelsAtScale(r.liveCanvas.w * o.canvasScale),
    canvasH: pixelsAtScale(r.liveCanvas.h * o.canvasScale),
  };
  for (const [key, value] of Object.entries(grid)) {
    if (
      !Number.isInteger(value) ||
      value < 1 ||
      value > exportLimit(textureLimit)
    )
      throw new Error(
        `${key} exceeds device or 2048 limit. Choose a smaller integer size.`,
      );
  }
  const pixels = grid.canvasW * grid.canvasH;
  const bytes =
    storage(grid.simN, includesMode(r, "physarum"), r.schemaVersion === 6) +
    storage(live.simN, live.physarum) +
    16 * (pixels + live.canvasW * live.canvasH);
  if (bytes > byteLimit)
    throw new Error("Estimated working storage exceeds 512 MiB. Reduce scale.");
  const maxFrames = Math.min(120, Math.floor(byteLimit / (4 * pixels)));
  if (o.output === "png" && r.totalTicks > maxFrames)
    throw new Error(
      `PNG limit is ${maxFrames} frames. Choose a smaller canvas or shorter recording.`,
    );
  preflight(r, grid.simN, o.jacobiIters);
  return { grid, bytes };
}
export function stamp(tick: number, rate = tickRate) {
  return Math.round((tick * 1000000) / rate);
}
export function scaleControl(c: ControlSample, s: number): ControlSample {
  const scale = (p: { x: number; y: number }) => ({ x: p.x * s, y: p.y * s });
  return {
    active: c.active,
    tSec: c.tSec,
    strokeStart: c.strokeStart,
    gridPos: scale(c.gridPos),
    gridVel: scale(c.gridVel),
    ...(c.landmarks
      ? { landmarks: c.landmarks.map((p) => ({ ...scale(p), z: p.z })) }
      : {}),
  };
}
export interface Frames {
  write(tick: number, timestamp: number, duration: number): Promise<void>;
  finish(): Promise<void>;
  abort(): Promise<void>;
}
// Native file operations can stay pending even after their stream receives abort().
async function interruptible<T>(signal: AbortSignal, start: () => Promise<T>) {
  signal.throwIfAborted();
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
  });
  signal.addEventListener("abort", cancel);
  try {
    return await Promise.race([start(), cancelled]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
export class OfflineRenderer {
  constructor(
    private textureLimit: number,
    private live: GridConfig & { physarum?: boolean },
  ) {}
  async render(
    factory: Factory,
    recording: MotionRecording,
    o: OfflineOpts,
    open: (grid: GridConfig) => Promise<Frames>,
    signal: AbortSignal,
    progress?: (tick: number) => void,
  ) {
    const r = validated(recording, factory.supports);
    const { grid } = plan(r, o, this.textureLimit, this.live);
    const output = await interruptible(signal, async () => {
      const sink = await open(grid);
      // Opening can outlive the dialog. Release any encoder that arrived late.
      if (signal.aborted) await sink.abort();
      return sink;
    });
    let sim: Simulation | undefined;
    try {
      signal.throwIfAborted();
      let params = r.params;
      sim = factory.create(r.mode, r.seed, grid);
      let cursor = 0;
      for (let tick = 0; tick < r.totalTicks; tick++) {
        signal.throwIfAborted();
        const controls: ControlSample[] = [];
        while (true) {
          const e = r.events[cursor];
          if (!e || e.tick !== tick) break;
          cursor++;
          if (e.kind === "setting") params = { ...params, [e.key]: e.value };
          else if (e.kind === "mode") {
            sim.dispose();
            sim = undefined;
            params = e.params;
            sim = factory.create(e.mode, e.seed, grid);
          } else controls.push(scaleControl(e, grid.simN / r.liveGridN));
        }
        sim.step(
          controls,
          "iters" in params
            ? {
                ...params,
                iters: o.jacobiIters ?? params.iters,
                ...(params.vorticityStrength
                  ? {
                      vorticityStrength:
                        params.vorticityStrength * (grid.simN / r.liveGridN),
                    }
                  : {}),
              }
            : "count" in params
              ? {
                  ...params,
                  distance: params.distance * o.gridScale,
                  stepSize: params.stepSize * o.gridScale,
                }
              : params,
          1 / r.tickRate,
        );
        const time = stamp(tick, r.tickRate);
        await interruptible(signal, () =>
          output.write(tick, time, stamp(tick + 1, r.tickRate) - time),
        );
        progress?.(tick + 1);
      }
      await interruptible(signal, () => output.finish());
    } catch (error) {
      const cleanup = output.abort();
      if (signal.aborted) void cleanup.catch(() => {});
      else await cleanup;
      throw error;
    } finally {
      sim?.dispose();
    }
  }
}
