// Wire the mouse-only CPU demo independently of WebGL support.

import { motionPreference } from "./app/motionPreference";
import { performancePanel } from "./app/performancePanel";
import { type GraphicsStatus, graphicsStatus } from "./capabilities";
import { LiveClock } from "./common/LiveClock";
import { demoParams, drag, paint, pointerDrag } from "./cpu/cpuDemo";
import { makeGrid } from "./cpu/FluidGridCPU";
import { captureFields, type Snapshot, step } from "./cpu/solver";
import { trackingPanel } from "./trackingPanel";

const messages: Record<GraphicsStatus, string> = {
  "no-webgl2":
    "WebGL2 unavailable. Check your browser’s hardware acceleration settings.",
  "no-float":
    "WebGL2 detected. The floating-point color buffer extension is unavailable.",
  available: "WebGL2 and floating-point color buffers detected.",
};
const gl = document.createElement("canvas").getContext("webgl2");
const status = graphicsStatus(
  Boolean(gl),
  Boolean(gl?.getExtension("EXT_color_buffer_float")),
);
const output = document.querySelector("output");
if (!output) throw new Error("Graphics status output missing");
output.dataset.status = status;
output.value = messages[status];

const canvas = document.querySelector("canvas");
const ctx = canvas?.getContext("2d");
const view = document.querySelector("select");
const pause = document.querySelector("#pause");
const stir = document.querySelector("#stir");
const clear = document.querySelector("#clear");
const scale = document.querySelector("#scale");
const counter = document.querySelector("#tick");
if (!canvas || !ctx || !view || !pause || !clear || !stir || !scale || !counter)
  throw new Error("Missing CPU demo controls");
let grid = makeGrid();
let clock = new LiveClock();
const monitor = performancePanel(() => ({
  backend: "CPU",
  mode: "Fluid",
  grid: grid.N,
  precision: "Float32 · Gauss–Seidel",
  capabilities: messages[status],
  // Twelve solver arrays, five field snapshots and the displayed RGBA image.
  storageBytes: grid.u.byteLength * 17 + image.data.byteLength,
  sweeps: demoParams.iters,
}));
trackingPanel(() => monitor.current);
const image = ctx.createImageData(grid.N, grid.N);
let fields: Snapshot;
let paused = false;
let previous: { x: number; y: number } | undefined;

const render = () => {
  const key = view.value as keyof Snapshot;
  paint(grid, fields, key, image.data);
  ctx.putImageData(image, 0, 0);
  counter.textContent = `Tick ${clock.tick}`;
  scale.textContent =
    key === "dye"
      ? "Brighter blue shows more dye."
      : key === "speed"
        ? "Brighter blue shows faster flow."
        : "Blue is positive. Coral is negative.";
};
function advance() {
  fields = step(grid, demoParams, true);
}
function swirl() {
  // A spiral stroke gives keyboard users a repeatable input.
  for (let i = 0; i < 180; i++) {
    const angle = i * 0.07,
      radius = 9 + i * 0.23;
    const x = Math.cos(angle),
      y = Math.sin(angle);
    drag(grid, 64.5 + x * radius, 64.5 + y * radius, -y * 0.42, x * 0.42);
  }
  advance();
  clock.tick++;
  render();
}
const sync = () => {
  monitor.reset();
  previous = undefined;
  clock.suspend(paused || document.hidden);
  pause.textContent = paused ? "Resume" : "Pause";
};
canvas.onpointerdown = (e) => {
  if (e.pointerType !== "mouse" || e.button !== 0 || paused) return;
  canvas.setPointerCapture(e.pointerId);
  previous = point(e);
};
const point = (e: PointerEvent) => {
  const rect = canvas.getBoundingClientRect();
  return {
    x: 0.5 + ((e.clientX - rect.left) * grid.N) / rect.width,
    y: 0.5 + ((rect.bottom - e.clientY) * grid.N) / rect.height,
  };
};
canvas.onpointermove = (e) => {
  if (!previous || !canvas.hasPointerCapture(e.pointerId)) return;
  if ((e.buttons & 1) === 0) {
    previous = undefined;
    canvas.releasePointerCapture(e.pointerId);
    return;
  }
  const { x, y } = point(e);
  pointerDrag(grid, x, y, x - previous.x, y - previous.y);
  previous = { x, y };
};
canvas.onlostpointercapture = () => {
  previous = undefined;
};
view.onchange = render;
pause.addEventListener("click", () => {
  paused = !paused;
  sync();
});
stir.addEventListener("click", swirl);
clear.addEventListener("click", () => {
  grid = makeGrid();
  clock = new LiveClock();
  sync();
  fields = captureFields(grid);
  render();
});
document.addEventListener("visibilitychange", sync);
function frame(ms: number) {
  const start = clock.tick;
  let dropped = 0;
  const metrics = monitor.current;
  clock.advance(
    ms,
    advance,
    metrics
      ? (count) => {
          dropped = count;
        }
      : undefined,
  );
  if (!paused && !document.hidden)
    metrics?.frame(ms, clock.tick - start, dropped);
  if (clock.tick !== start) render();
  requestAnimationFrame(frame);
}
motionPreference((reduce) => {
  if (!reduce) return;
  paused = true;
  sync();
});
sync();
swirl();
requestAnimationFrame(frame);
