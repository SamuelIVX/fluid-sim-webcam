// The page owns one render loop. Rebuilding the tank never starts another one.

import { DeviceSupport } from "./app/deviceSupport";
import { FluidApp } from "./app/FluidApp";
import { fromHex } from "./app/gradient";
import { gradientEditor } from "./app/gradientEditor";
import { ModeHost } from "./app/ModeHost";
import { motionPreference } from "./app/motionPreference";
import { storage } from "./app/performance";
import { performancePanel } from "./app/performancePanel";
import { candidates, GraphicsUnavailable } from "./capabilities";
import { parity, vorticityLevels } from "./common/params";
import { sessionPanel } from "./record/panel";
import { defaults, FluidSimulation } from "./sim/FluidSimulation";
import { presets } from "./sim/modes/chemistry";
import { createRegistry } from "./sim/registry";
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
  retry = element<HTMLButtonElement>("retry");
const scheme = element<HTMLSelectElement>("scheme"),
  color = element<HTMLInputElement>("color"),
  simulation = element<HTMLSelectElement>("simulation");
const preset = element<HTMLSelectElement>("preset");
for (const p of presets) preset.add(new Option(p.name, p.name));
function syncSliderFeedback() {
  const settings = app.settings;
  element("warning").textContent =
    "maxDepth" in settings && settings.maxDepth === 9
      ? "Depth 9 exceeds the plant budget. Growth stops at 8."
      : "";
  if ("feed" in settings)
    preset.value =
      presets.find((p) => p.feed === settings.feed && p.kill === settings.kill)
        ?.name ?? "";
}
preset.onchange = () => {
  const choice = presets.find((p) => p.name === preset.value);
  if (!choice) return;
  app.parameter("feed", choice.feed);
  app.parameter("kill", choice.kill);
  sliders();
};
const registry = createRegistry();
for (const id of registry.ids)
  simulation.add(
    new Option(
      id === "lsystem"
        ? "L-system"
        : id === "grayscott"
          ? "Gray–Scott"
          : id.charAt(0).toUpperCase() + id.slice(1),
      id,
    ),
  );
const status = element("status"),
  tick = element("tick"),
  hand = element("use-hand"),
  mode = element("mode");
const support = new DeviceSupport(simulation, element("swarm-support"));
let retryMode: string | undefined;
let context: WebGL2RenderingContext | null = null;
let paused = false;
let ready = false,
  automatic = false,
  usingHand = false;
let n = 256;
let app: FluidApp;
// The host records requested modes before init, but settings belong to the last successful selection.
let settingsMode: string | undefined;
const editor = element<HTMLFieldSetElement>("gradient");
const gradient = gradientEditor(editor, ink);
function ink() {
  editor.hidden =
    scheme.value !== "gradient" || !ready || app.host.id !== "fluid";
  if (!ready || !("solver" in app.settings)) return;

  const { radiusFrac, maxDelta, forceGain, decay } = app.settings;
  app.configure(
    {
      radiusFrac,
      maxDelta,
      forceGain,
      colorScheme:
        scheme.value === "gradient"
          ? gradient()
          : scheme.value === "fixed"
            ? "fixed"
            : "speed",
      fixedColor: fromHex(color.value),
    },
    decay,
  );
}
scheme.oninput = ink;
color.oninput = () => {
  scheme.value = "fixed";
  ink();
};
function sliders() {
  const chemical = app.host.id === "grayscott";
  element("patterns").hidden = !chemical;
  const agents = app.host.id === "physarum";
  const plant = app.host.id === "lsystem";
  element("ink").hidden = app.host.id !== "fluid";
  element("guide").textContent = plant
    ? "Move up to grow more branches. Spread your thumb and index finger to widen them. Drag to change depth at the last angle."
    : agents
      ? "Drag or hold your fingertip near the trails to steer the swarm. Release to let it roam."
      : chemical
        ? "Drag or move your finger to seed a pattern. Adjust Feed and Kill to change how it grows."
        : "Drag to paint with a mouse, pen or touch. Choose an ink style below.";
  clear.textContent = app.host.id !== "fluid" ? "Reset" : "Clear";
  syncSliderFeedback();
  const panel = element("parameters");
  panel.replaceChildren();
  for (const spec of app.host.mode.paramSpec) {
    const label = document.createElement("label"),
      field = document.createElement("input"),
      value = document.createElement("span");
    const scale = spec.units === "fraction" ? 100 : 1;
    const suffix = scale === 100 ? "%" : spec.units === "cells" ? " cells" : "";
    const key = spec.key;
    field.type = "range";
    field.id = key === "radiusFrac" ? "radius" : key;
    label.htmlFor = field.id;
    label.textContent = spec.label;
    const levels = key === "vorticityStrength" ? vorticityLevels : undefined;
    field.min = String(spec.min * scale);
    field.max = String(levels ? levels.length - 1 : spec.max * scale);
    field.step = String(levels ? 1 : spec.step * scale);
    const initial = Number(Reflect.get(app.settings, key) ?? spec.default);
    field.value = String(levels ? levels.indexOf(initial) : initial * scale);
    const selected = () =>
      levels?.[field.valueAsNumber] ?? field.valueAsNumber / scale;
    function showValue() {
      value.textContent =
        (levels ? String(selected()) : field.value) +
        (spec.units === "cells" && field.valueAsNumber === 1
          ? " cell"
          : suffix);
      field.setAttribute("aria-valuetext", value.textContent);
    }
    field.oninput = () => {
      try {
        app.parameter(key, selected());
      } catch (error) {
        if (!plant || !(error instanceof RangeError)) throw error;
        field.value = String(Number(Reflect.get(app.settings, key)) * scale);
        element("warning").textContent = "Keep each minimum below its maximum.";
        return;
      }
      showValue();
      syncSliderFeedback();
    };
    showValue();
    panel.append(label, field, value);
  }
}
function select(use: boolean, ms: number) {
  automatic = false;
  usingHand = use;
  mode.textContent = use ? "Index finger" : "Pointer";
  hand.textContent = use ? "Use pointer" : "Use hand";
  app?.source(ms, use ? "camera" : "pointer");
}
const monitor = performancePanel(() => {
  const id = ready ? simulation.value : "";
  const settings = ready ? app.settings : undefined;

  return {
    backend: "WebGL2",
    mode: ready ? (simulation.selectedOptions[0]?.text ?? id) : "Unavailable",
    grid: n,
    precision:
      id === "fluid"
        ? `Jacobi · ${element("pressure-support").textContent} pressure`
        : id === "grayscott"
          ? "RG16F"
          : id === "physarum"
            ? "R32F"
            : id === "lsystem"
              ? "Float32"
              : "Unavailable",
    capabilities: `Float targets · ${element("float-support").dataset.state}. Blending · ${element("blend-support").dataset.state}.`,
    storageBytes: ready
      ? storage(n, id === "physarum") + 16 * canvas.width * canvas.height
      : null,
    sweeps: settings && "iters" in settings ? settings.iters : undefined,
    agents: settings && "count" in settings ? settings.count : undefined,
  };
});
trackingPanel(() => monitor.current, {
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
const sessions = sessionPanel(registry, {
  canvas,
  failures: support.failures,
  metrics: () => monitor.current,
  grid: () => n,
  physarum: () => app.host.id === "physarum",
  fresh() {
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
  monitor.reset();
  app?.suspend(!ready || paused || busy || document.hidden, performance.now());
  preset.disabled = pause.disabled = !ready;
  simulation.disabled =
    busy || !app || support.failures.size === simulation.length;
  editor.disabled = scheme.disabled = color.disabled = !ready;
  if (ready) retry.disabled = busy || sessions.recording;
  for (const field of document.querySelectorAll<HTMLInputElement>(
    "#parameters input",
  ))
    field.disabled = !ready;
  single.disabled = clear.disabled = !ready || sessions.recording;
  sessions.paused(paused);
  pause.textContent = paused ? "Resume" : "Pause";
}
function show() {
  app.host.render();
  tick.textContent = `Tick ${app.host.tick}`;
}
function state(
  event: "lost" | "failed" | "ready",
  error?: unknown,
  notice = "",
) {
  ready = event === "ready";
  sessions.graphics(ready);
  retry.hidden = ready && !retryMode;
  retry.textContent = ready && retryMode ? "Retry mode" : "Retry";
  retry.disabled = event === "lost";
  status.textContent = ready
    ? `${notice}WebGL2 · ${simulation.selectedOptions[0]?.text}.${support.warningText}`
    : event === "lost"
      ? "Graphics context lost. Waiting for recovery."
      : "WebGL2 unavailable. Try again or open the CPU demo.";
  if (error) console.error(error);
  if (event === "failed") {
    app?.stop(performance.now());
    if (error instanceof RangeError) status.textContent = error.message;
    if (error instanceof GraphicsUnavailable)
      status.textContent = `WebGL2 unavailable. ${error.message} Retry or open the CPU demo.`;
  }
  if (ready) {
    settingsMode = app.host.id;
    sliders();
    ink();
  }
  sync();
}
function frame(ms: number) {
  sessions.checkLimit();
  if (ready && !busy && !paused && !document.hidden) {
    try {
      const before = app.host.tick;
      app.frame(ms, monitor.current);
      if (before !== app.host.tick) tick.textContent = `Tick ${app.host.tick}`;
    } catch (error) {
      runtimeFailure(error);
    }
  }
  requestAnimationFrame(frame);
}
retry.onclick = () => initialize(false, retryMode ?? simulation.value);
pause.onclick = () => {
  paused = !paused;
  sync();
};
single.onclick = () => {
  paused = true;
  sync();
  try {
    app.host.step(parity.dt, [], app.settings);
    show();
  } catch (error) {
    runtimeFailure(error);
  }
};
document.addEventListener("visibilitychange", sync);

function lost() {
  support.lost();
  state("lost");
  app?.stop(performance.now());
}
function runtimeFailure(error: unknown) {
  if (context?.isContextLost()) return lost();
  if (!(error instanceof GraphicsUnavailable)) return state("failed", error);
  const requested = simulation.value;
  support.reject(requested, error.message);
  selectMode(requested, false);
}

function selectMode(
  requested: string,
  initial: boolean,
  previous?: FluidApp["settings"],
) {
  retryMode = undefined;
  try {
    for (const id of candidates(requested, registry.ids, support.failures)) {
      if (context?.isContextLost()) return lost();
      if (id !== requested) {
        // Finish the current clip before a replacement can record a mode event.
        sessions.graphics(false);
        app.suspend(true, performance.now());
      }
      try {
        const restored = id === requested ? previous : undefined;
        app.select(
          id,
          0,
          restored ??
            (id === "fluid" && scheme.value === "gradient"
              ? {
                  ...defaults,
                  colorScheme: gradient(),
                  fixedColor: fromHex(color.value),
                }
              : undefined),
        );
        if (initial && id === requested) app.host.intro();
        // Some modes allocate geometry only on their first draw.
        show();
        if (context && context.getError() !== context.NO_ERROR)
          throw new GraphicsUnavailable("First draw failed");
        if (context?.isContextLost()) return lost();
      } catch (error) {
        if (context?.isContextLost()) return lost();
        if (!(error instanceof GraphicsUnavailable)) throw error;
        support.reject(id, error.message);
        continue;
      }
      simulation.value = id;
      const active = app.host.mode;
      support.accept(
        id,
        active instanceof FluidSimulation
          ? active.pressurePrecision
          : undefined,
      );
      if (usingHand) app.source(performance.now(), "camera");
      let notice = initial ? "" : "Tank reset. ";
      if (id !== requested) {
        retryMode = requested;
        notice = `${support.failures.get(requested)} Switched modes and reset the tank. `;
      }
      state("ready", undefined, notice);
      return;
    }
    throw new GraphicsUnavailable("No compatible simulation could start.");
  } catch (error) {
    if (context?.isContextLost()) return lost();
    state("failed", error);
  }
}
function initialize(initial: boolean, requested = simulation.value) {
  if (!canvas) return;
  try {
    context = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
    });
    if (context?.isContextLost()) return lost();
    support.inspect(context);
    if (context?.isContextLost()) return lost();
    if (!context)
      throw new GraphicsUnavailable("This browser could not create a context.");
    const info = context.getExtension("WEBGL_debug_renderer_info");
    n =
      info &&
      /swiftshader|llvmpipe/i.test(
        context.getParameter(info.UNMASKED_RENDERER_WEBGL),
      )
        ? 128
        : 256;
    element("resolution").textContent = `${n} × ${n}`;
    const previous = settingsMode === requested ? app?.settings : undefined;
    settingsMode = undefined;
    app?.stop(performance.now());
    app = new FluidApp(
      new ModeHost(registry, context, { simN: n, canvasW: 768, canvasH: 768 }),
      {
        rejected: (reason) => {
          element("warning").textContent = reason;
        },
      },
    );
    selectMode(requested, initial, previous);
  } catch (error) {
    state("failed", error);
  }
}
simulation.onchange = () => {
  if (context?.isContextLost() || !app || busy) return;
  selectMode(simulation.value, false);
};
canvas.addEventListener("webglcontextlost", (event) => {
  event.preventDefault();
  lost();
});
canvas.addEventListener("webglcontextrestored", () => initialize(false));
clear.onclick = () => initialize(false);
motionPreference((reduce) => {
  if (!reduce) return;
  paused = true;
  sessions.cancelPreview();
  sync();
});
initialize(true);
requestAnimationFrame(frame);
