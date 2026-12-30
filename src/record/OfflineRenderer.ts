// One isolated simulation per mode, one awaited output per recorded tick.
import type { GridConfig } from "../gpu/steps";
import type { ControlSample } from "../tracking/InputPipeline";
import {
  type MotionRecording,
  type Parameters,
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
  step(controls: ControlSample[], settings: Parameters): void;
  dispose(): void;
}
export interface Factory {
  supports: (mode: string) => boolean;
  create(mode: string, seed: number, grid: GridConfig): Simulation;
}
export const byteLimit = 512 * 1024 * 1024;
export function plan(
  r: MotionRecording,
  o: OfflineOpts,
  textureLimit: number,
  live: GridConfig,
) {
  if (o.tickRate !== 60) throw new Error("tickRate must be 60");
  if (
    o.jacobiIters !== undefined &&
    (!Number.isInteger(o.jacobiIters) || o.jacobiIters > 256)
  )
    throw new Error("Invalid jacobiIters");
  const grid = {
    simN: r.liveGridN * o.gridScale,
    canvasW: r.liveCanvas.w * o.canvasScale,
    canvasH: r.liveCanvas.h * o.canvasScale,
  };
  for (const [key, value] of Object.entries(grid)) {
    if (
      !Number.isInteger(value) ||
      value < 1 ||
      value > Math.min(2048, textureLimit)
    )
      throw new Error(
        `${key} exceeds device or 2048 limit. Choose a smaller integer size.`,
      );
  }
  const pixels = grid.canvasW * grid.canvasH;
  // Pairs for velocity, dye and pressure plus divergence. Reserve 4 RGBA buffers per canvas.
  const bytes =
    40 * (grid.simN ** 2 + live.simN ** 2) +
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
export function stamp(tick: number) {
  return Math.round((tick * 1000000) / 60);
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
// A native write may never settle even after its stream receives abort().
async function writeFrame(output: Frames, tick: number, signal: AbortSignal) {
  signal.throwIfAborted();
  let cancel!: () => void;
  const cancelled = new Promise<never>((_, reject) => {
    cancel = () => reject(signal.reason);
  });
  signal.addEventListener("abort", cancel);
  try {
    const time = stamp(tick);
    await Promise.race([
      output.write(tick, time, stamp(tick + 1) - time),
      cancelled,
    ]);
  } finally {
    signal.removeEventListener("abort", cancel);
  }
}
export class OfflineRenderer {
  constructor(
    private textureLimit: number,
    private live: GridConfig,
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
    signal.throwIfAborted();
    const output = await open(grid);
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
        sim.step(controls, { ...params, iters: o.jacobiIters ?? params.iters });
        await writeFrame(output, tick, signal);
        progress?.(tick + 1);
      }
      signal.throwIfAborted();
      await output.finish();
    } catch (error) {
      await output.abort();
      throw error;
    } finally {
      sim?.dispose();
    }
  }
}
