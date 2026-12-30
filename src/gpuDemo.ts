// A deterministic grayscale workload independent of input and tracking.
import { LiveClock } from "./common/LiveClock";
import { parity } from "./common/params";
import { GpuFluidSolver } from "./gpu/GpuFluidSolver";

const canvas = document.querySelector("canvas");
const status = document.querySelector("output");
const pause = document.querySelector<HTMLButtonElement>("#pause");
const single = document.querySelector<HTMLButtonElement>("#step");
const retry = document.querySelector<HTMLButtonElement>("#retry");
const tick = document.querySelector("#tick");
if (!canvas || !status || !pause || !single || !retry || !tick)
  throw new Error("Missing GPU controls");
const clock = new LiveClock();
let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
let ready = false;
let solver: GpuFluidSolver;
const sync = () => {
  clock.suspend(!ready || paused || document.hidden);
  pause.disabled = single.disabled = !ready;
  pause.textContent = paused ? "Resume" : "Pause";
};
const state = (event: "lost" | "ready" | "failed", error?: unknown) => {
  ready = event === "ready";
  retry.hidden = ready;
  status.value = ready
    ? "WebGL2 · Float render targets verified."
    : event === "lost"
      ? "Graphics context lost. Waiting for recovery."
      : "WebGL2 unavailable. Try again or open the CPU demo.";
  if (error) console.error(error);
  sync();
  // The initial ready callback runs before the constructor returns.
  if (ready && solver) show();
};
function advance() {
  const a = solver.tick / 36;
  solver.step(
    parity.dt,
    [-1, 1].map((side) => ({
      gridX: 127.5 + side * 52 * Math.cos(a),
      gridY: 127.5 + 52 * Math.sin(a),
      dx: -side * 56 * Math.sin(a),
      dy: 56 * Math.cos(a),
      radius: 12,
      color: [0.3, 0.3, 0.3] as const,
    })),
    parity,
  );
}
const show = () => {
  solver.render();
  tick.textContent = `Tick ${solver.tick}`;
};
function frame(ms: number) {
  if (ready) {
    try {
      const before = solver.tick;
      clock.advance(ms, advance);
      if (before !== solver.tick) show();
    } catch (error) {
      state("failed", error);
    }
  }
  requestAnimationFrame(frame);
}
retry.onclick = () => location.reload();
pause.onclick = () => {
  paused = !paused;
  sync();
};
single.onclick = () => {
  paused = true;
  sync();
  advance();
  show();
};
document.addEventListener("visibilitychange", sync);
try {
  solver = new GpuFluidSolver(
    canvas,
    { simN: 256, canvasW: 768, canvasH: 768 },
    { status: state },
  );
  advance();
  show();
  requestAnimationFrame(frame);
} catch (error) {
  state("failed", error);
}
