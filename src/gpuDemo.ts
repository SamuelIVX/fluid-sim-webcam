// The page owns one render loop. Rebuilding the tank never starts another one.
import { FluidApp } from "./app/FluidApp";
import { brush } from "./app/SplatController";
import { parity } from "./common/params";
import { GpuFluidSolver, type Splat } from "./gpu/GpuFluidSolver";
import { sessionPanel } from "./record/panel";
import { trackingPanel } from "./trackingPanel";

function element<T extends HTMLElement>(id: string) {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing control ${id}`);
  return node as T;
}
const canvas = document.querySelector("canvas");
if (!canvas) throw new Error("Missing tank");
const pause = element<HTMLButtonElement>("pause"),
  single = element<HTMLButtonElement>("step"),
  clear = element<HTMLButtonElement>("clear"),
  retry = element("retry");
const scheme = element<HTMLSelectElement>("scheme"),
  color = element<HTMLInputElement>("color"),
  radius = element<HTMLInputElement>("radius"),
  decay = element<HTMLInputElement>("decay");
const status = element("status"),
  tick = element("tick"),
  hand = element("use-hand"),
  mode = element("mode");
let paused = matchMedia("(prefers-reduced-motion: reduce)").matches;
let ready = false,
  automatic = false,
  usingHand = false;
let n = 256;
let solver: GpuFluidSolver, app: FluidApp;
function settings() {
  const rgb = parseInt(color.value.slice(1), 16);
  element("width").textContent = `${radius.value}%`;
  element("keep").textContent = `${decay.value}%`;
  app.configure(
    {
      ...brush,
      radiusFrac: radius.valueAsNumber / 100,
      colorScheme: scheme.value === "fixed" ? "fixed" : "speed",
      fixedColor: [
        (rgb >> 16) / 255,
        ((rgb >> 8) & 255) / 255,
        (rgb & 255) / 255,
      ],
    },
    decay.valueAsNumber / 100,
  );
  element("warning").textContent = "";
}
for (const control of [scheme, color, radius, decay])
  control.oninput = () => {
    if (control === color) scheme.value = "fixed";
    if (ready) settings();
  };
function select(use: boolean, ms: number) {
  automatic = false;
  usingHand = use;
  mode.textContent = use ? "Index finger" : "Pointer";
  hand.textContent = use ? "Use pointer" : "Use hand";
  app?.source(ms, use ? "camera" : "pointer");
}
trackingPanel({
  start() {
    automatic = true;
    hand.hidden = false;
    hand.textContent = "Use pointer";
  },
  stop() {
    hand.hidden = true;
    if (usingHand) select(false, performance.now());
    automatic = false;
  },
  inactive() {
    if (usingHand) app?.source(performance.now(), "camera");
  },
  frame(frame) {
    if (automatic && frame.hands.length)
      select(true, frame.timestampMs - 0.001);
    if (ready && usingHand) app.hand(frame);
  },
});
hand.onclick = () => select(!(usingHand || automatic), performance.now());
for (const type of [
  "pointerdown",
  "pointermove",
  "pointerup",
  "pointercancel",
  "lostpointercapture",
] as const) {
  canvas.addEventListener(type, (e) => {
    if (!ready || paused) return;
    if (
      type === "pointerdown" &&
      e.isPrimary &&
      e.button === 0 &&
      (automatic || usingHand)
    ) {
      // A reset at the exact down timestamp would discard that first point.
      select(false, e.timeStamp - 0.001);
    }
    app.pointer(canvas, e);
  });
}
let busy = false;
const sessions = sessionPanel({
  canvas,
  grid: () => n,
  fresh() {
    paused = false;
    initialize(false);
    if (!ready) throw new Error("Could not start a fresh tank");
    return app;
  },
  pause(value) {
    busy = value;
    sync();
  },
});
function sync() {
  app?.suspend(!ready || paused || busy || document.hidden, performance.now());
  pause.disabled = !ready;
  single.disabled = clear.disabled = !ready || sessions.recording;
  pause.textContent = paused ? "Resume" : "Pause";
}
function show() {
  solver.render();
  tick.textContent = `Tick ${solver.tick}`;
}
function state(event: "lost" | "failed" | "ready", error?: unknown) {
  ready = event === "ready";
  sessions.graphics(ready);
  retry.hidden = ready;
  status.textContent = ready
    ? "WebGL2 · Float render targets verified."
    : event === "lost"
      ? "Graphics context lost. Waiting for recovery."
      : "WebGL2 unavailable. Try again or open the CPU demo.";
  if (error) console.error(error);
  if (ready && solver) {
    app = new FluidApp(solver, n, {
      rejected: (reason) => {
        element("warning").textContent = reason;
      },
    });
    settings();
    if (usingHand) app.source(performance.now(), "camera");
    show();
  }
  sync();
}
function frame(ms: number) {
  if (ready && !busy && !paused && !document.hidden) {
    try {
      const before = solver.tick;
      app.frame(ms);
      if (before !== solver.tick) tick.textContent = `Tick ${solver.tick}`;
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
  solver.step(parity.dt, [], { ...parity, decay: decay.valueAsNumber / 100 });
  show();
};
document.addEventListener("visibilitychange", sync);

// A single opening swirl leaves the tank free for the next stroke.
function seed(): Splat[] {
  return Array.from({ length: 24 }, (_, i) => {
    const a = (i * Math.PI) / 12,
      r = 60 + 14 * Math.sin(3 * a);
    return {
      gridX: ((128 + r * Math.cos(a)) * n) / 256 - 0.5,
      gridY: ((128 + r * Math.sin(a)) * n) / 256 - 0.5,
      dx: -145 * Math.sin(a),
      dy: 145 * Math.cos(a),
      radius: ((10 + 4 * Math.cos(3 * a)) * n) / 256,
      color: [0.48 + 0.46 * Math.cos(a), 0.44 + 0.4 * Math.sin(a), 0.9],
    };
  });
}
function initialize(initial: boolean) {
  if (!canvas) return;
  try {
    if (solver) {
      app.suspend(true, performance.now());
      solver.dispose();
    }
    // Software rasterizers can spend the entire next frame catching up at 256².
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
    });
    const info = gl?.getExtension("WEBGL_debug_renderer_info");
    if (
      gl &&
      info &&
      /swiftshader|llvmpipe/i.test(
        gl.getParameter(info.UNMASKED_RENDERER_WEBGL),
      )
    )
      n = 128;
    element("resolution").textContent = `${n} × ${n}`;
    let constructed = false;
    solver = new GpuFluidSolver(
      canvas,
      { simN: n, canvasW: 768, canvasH: 768 },
      {
        status: (event, error) => {
          if (constructed) state(event, error);
        },
      },
    );
    constructed = true;
    if (initial) solver.step(parity.dt, seed(), parity);
    state("ready");
  } catch (error) {
    state("failed", error);
  }
}
clear.onclick = () => initialize(false);
initialize(true);
requestAnimationFrame(frame);
