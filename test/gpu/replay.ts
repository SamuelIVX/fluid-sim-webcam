// Sample actual GPU dye and velocity after each completed step without touching production draws.

import { FluidApp } from "../../src/app/FluidApp";
import { ModeHost } from "../../src/app/ModeHost";
import { brush } from "../../src/app/SplatController";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { read } from "../../src/gpu/gl";
import { playbackFactory } from "../../src/record/fluid";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { validated } from "../../src/record/serialize";
import { createRegistry } from "../../src/sim/registry";

export async function compareReplay() {
  const grid = { simN: 64, canvasW: 64, canvasH: 64 };
  const hashes: number[] = [];
  const step = GpuFluidSolver.prototype.step;
  GpuFluidSolver.prototype.step = function (...args) {
    step.apply(this, args);
    let hash = 2166136261;
    for (const field of [this.buffers.dye, this.buffers.velocity]) {
      const pixels = read(this.gl, field.read);
      for (const byte of new Uint8Array(pixels.buffer))
        hash = Math.imul(hash ^ byte, 16777619);
    }
    hashes.push(hash);
  };
  const gl = document
    .createElement("canvas")
    .getContext("webgl2", { alpha: false, antialias: false, depth: false });
  if (!gl) throw new Error("WebGL2 unavailable");
  const registry = createRegistry();
  const host = new ModeHost(registry, gl, grid);
  try {
    const app = new FluidApp(host);
    app.select("fluid", 0);
    app.record(64, 64, 30);
    app.frame(0);
    app.source(1, "camera");
    function hand(timestampMs: number, x: number) {
      app.hand({
        timestampMs,
        mirrored: true,
        stalled: false,
        hands: [{ id: 1, landmarks: Array(21).fill({ x, y: 0.55, z: 0.25 }) }],
      });
    }
    hand(5, 0.3);
    app.frame(17);
    app.configure({ ...brush, colorScheme: "fixed" }, 1);
    hand(20, 0.4);
    app.frame(34);
    app.suspend(true, 35);
    app.frame(30035);
    app.suspend(false, 30036);
    app.frame(30036);
    hand(30040, 0.8);
    app.frame(30053);
    app.frame(30087);
    const r = validated(app.recorder.stop());
    const live = hashes.splice(0);
    const replays = [];
    for (const delay of [0, 15]) {
      const abort = new AbortController();
      const factory = playbackFactory(
        registry,
        document.createElement("canvas"),
        abort,
      );
      await new OfflineRenderer(2048, grid).render(
        factory,
        r,
        { gridScale: 1, canvasScale: 1, tickRate: 60, output: "preview" },
        async () => ({
          async write() {
            await new Promise((resolve) => setTimeout(resolve, delay));
          },
          async abort() {},
          async finish() {},
        }),
        abort.signal,
      );
      replays.push(hashes.splice(0));
    }
    return { live, replays };
  } finally {
    host.stop();
    GpuFluidSolver.prototype.step = step;
  }
}
