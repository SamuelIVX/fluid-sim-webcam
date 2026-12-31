// Use saved control data for both the diagnostic snapshot and the decoded offline clip.
import { BlobSource, Input, VideoSampleSink, WEBM } from "mediabunny";
import { SplatController } from "../../src/app/SplatController";
import { parity } from "../../src/common/params";
import { makeGrid } from "../../src/cpu/FluidGridCPU";
import { captureFields, project } from "../../src/cpu/solver";
import { contactSheet } from "../../src/evidence/contactSheet";
import { panels, peak } from "../../src/evidence/FieldVisualizer";
import { verifyClip } from "../../src/evidence/perfHarness";
import { GpuFluidSolver } from "../../src/gpu/GpuFluidSolver";
import { playbackFactory } from "../../src/record/fluid";
import { video } from "../../src/record/media";
import { OfflineRenderer, plan } from "../../src/record/OfflineRenderer";
import {
  deserialize,
  type MotionRecording,
  serialize,
} from "../../src/record/serialize";
import { createRegistry } from "../../src/sim/registry";
import { clip } from "../record/fixture";

export function design() {
  const n = 256,
    r = clip(180, n);
  r.liveCanvas = { w: 768, h: 768 };
  r.captureFps = 60;
  if (!("solver" in r.params)) throw new Error("Expected fluid");
  r.params.radiusFrac = 0.022;
  r.params.colorScheme = "fixed";
  r.params.fixedColor = [0.03, 0.64, 1];
  r.events = [];
  let previous = { x: 0, y: 0 };
  for (let tick = 0; tick < 156; tick++) {
    const t = (tick * 2 * Math.PI) / 156;
    const gridPos = {
      x: n * (0.5 + 0.31 * Math.sin(2 * t) + 0.08 * Math.cos(7 * t)),
      y: n * (0.5 + 0.32 * Math.cos(3 * t) + 0.07 * Math.sin(5 * t)),
    };
    const time = { tick, tSec: tick / 60 };
    if (tick === 52 || tick === 104)
      r.events.push({
        ...time,
        sequence: r.events.length,
        kind: "setting",
        key: "fixedColor",
        value: tick === 52 ? [1, 0.08, 0.24] : [1, 0.64, 0.03],
      });
    r.events.push({
      ...time,
      sequence: r.events.length,
      kind: "control",
      active: true,
      strokeStart: tick === 0,
      gridPos,
      gridVel: {
        x: tick ? (gridPos.x - previous.x) * 60 : 0,
        y: tick ? (gridPos.y - previous.y) * 60 : 0,
      },
    });
    previous = gridPos;
  }
  return serialize(r);
}
const canvas = () => document.createElement("canvas");
function projection() {
  const g = makeGrid(128);
  g.u[g.index(65, 65)] = 0.0025;
  project(g, g.u, g.v, { ...parity, iters: 40 });
  const cpu = captureFields(g);
  const s = new GpuFluidSolver(canvas(), {
    simN: 128,
    canvasW: 128,
    canvasH: 128,
  });
  try {
    s.splat("velocity", {
      gridX: 64,
      gridY: 64,
      dx: 0.0025,
      dy: 0,
      radius: 0.05,
      color: [0, 0, 0],
    });
    s.captureFields();
    s.project(40, true);
    const gpu = s.takeFields();
    if (!gpu) throw new Error("Missing projection");
    return [cpu, gpu].map((f) => ({
      before: peak(f.before),
      after: peak(f.after),
    }));
  } finally {
    s.dispose();
  }
}
function snapshot(r: MotionRecording) {
  const n = r.liveGridN;
  const solver = new GpuFluidSolver(canvas(), {
    simN: n,
    canvasW: 768,
    canvasH: 768,
  });
  const controller = new SplatController(n);
  const tick = 130;
  try {
    let settings = r.params;
    for (let k = 0; k < tick; k++) {
      const splats = [];
      for (const e of r.events) {
        if (e.tick !== k) continue;
        if (e.kind === "setting") settings = { ...settings, [e.key]: e.value };
        if (e.kind === "control" && "solver" in settings)
          splats.push(...controller.fromSample(e, settings));
      }
      if (k === tick - 1) solver.captureFields();
      solver.step(parity.dt, splats, parity);
    }
    const fields = panels(solver.takeFields(), n, tick);
    return {
      sheet: contactSheet(fields, canvas()),
      fields: fields.map(({ key, max, scale, tick }) => ({
        key,
        max,
        scale,
        tick,
      })),
    };
  } finally {
    solver.dispose();
  }
}
export async function art(text: string) {
  const r = deserialize(text);
  const residuals = projection();
  const { sheet, fields } = snapshot(r);
  const live = {
    simN: r.liveGridN,
    canvasW: r.liveCanvas.w,
    canvasH: r.liveCanvas.h,
  };
  const options = {
    gridScale: 2,
    canvasScale: 2048 / live.canvasW,
    tickRate: 60,
    output: "webm" as const,
  };
  const { grid, bytes } = plan(r, options, 2048, live);
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  const file = await (
    await root.getFileHandle(name, { create: true })
  ).createWritable();
  const surface = canvas(),
    abort = new AbortController();
  try {
    const start = performance.now();
    await new OfflineRenderer(2048, live).render(
      playbackFactory(createRegistry(), surface, abort),
      r,
      options,
      (g) => video(surface, g, file, abort.signal),
      abort.signal,
    );
    const renderMs = performance.now() - start;
    const blob = await (await root.getFileHandle(name)).getFile();
    const input = new Input({ formats: [WEBM], source: new BlobSource(blob) });
    const frames = [];
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track) throw new Error("Missing video");
      for await (const frame of new VideoSampleSink(track).samples()) {
        try {
          if (
            frame.displayWidth !== grid.canvasW ||
            frame.displayHeight !== grid.canvasH
          )
            throw new Error("Unexpected size");
          frames.push(frame.timestamp);
        } finally {
          frame.close();
        }
      }
      const duration = await input.computeDuration();
      verifyClip(live.canvasW, grid.canvasW, r.totalTicks, frames, duration);
      const url = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.onerror = reject;
        reader.readAsDataURL(blob);
      });
      return {
        url,
        sheet,
        fields,
        residuals,
        renderMs,
        frames,
        duration,
        bytes,
        live,
        grid,
      };
    } finally {
      input.dispose();
    }
  } finally {
    await file.abort().catch(() => {});
    await root.removeEntry(name);
  }
}
