// The live tank is paused during preview and export. Only explicit downloads leave memory.
import type { FluidApp } from "../app/FluidApp";
import type { Registry } from "../sim/registry";
import { diagnostics } from "./diagnostics";
import { playbackFactory } from "./fluid";
import { png, video } from "./media";
import { type OfflineOpts, OfflineRenderer } from "./OfflineRenderer";
import { type MotionRecording, serialize, validated } from "./serialize";

function get<T extends HTMLElement = HTMLElement>(id: string) {
  const el = document.getElementById(id);
  if (!el) throw new Error(id);
  return el as T;
}
function download(json: string, name: string) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(
    new Blob([json], { type: "application/json" }),
  );
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
type Picker = (opts: {
  suggestedName: string;
}) => Promise<FileSystemFileHandle>;
export function sessionPanel(
  registry: Registry,
  live: {
    fresh: () => FluidApp;
    canvas: HTMLCanvasElement;
    grid: () => number;
    physarum: () => boolean;
    pause: (busy: boolean) => void;
  },
) {
  const record = get<HTMLButtonElement>("record"),
    load = get<HTMLButtonElement>("load"),
    file = get<HTMLInputElement>("motion-file");
  const tools = get("clip-tools"),
    status = get("session-status"),
    dialog = get<HTMLDialogElement>("playback"),
    progress = get("progress");
  const gl = () => live.canvas.getContext("webgl2");
  let ready = false;
  let saved: MotionRecording | undefined;
  let unsaved = false;
  let session: FluidApp | undefined;
  let job: AbortController | undefined;
  // New contexts per replay can evict the live tank before garbage collection.
  let playback: HTMLCanvasElement | undefined;
  // A native unload prompt also covers Back and leaves modified link clicks alone.
  function warnBeforeLeaving(event: BeforeUnloadEvent) {
    event.preventDefault();
    event.returnValue = true;
  }
  function syncLeaveWarning() {
    if (session || unsaved)
      window.addEventListener("beforeunload", warnBeforeLeaving);
    else window.removeEventListener("beforeunload", warnBeforeLeaving);
  }
  function update() {
    syncLeaveWarning();
    record.textContent = session ? "Stop recording" : "Record";
    record.setAttribute("aria-pressed", String(!!session));
    load.disabled = !!session;
    tools.hidden = !!session || !saved;
    status.textContent = session
      ? "Recording motion…"
      : saved
        ? `${saved.totalTicks} ticks · ${(saved.totalTicks / 60).toFixed(2)} s · ${saved.liveGridN}² grid`
        : "No motion loaded.";
  }
  function stop() {
    if (!session) return;
    const clip = session.recorder.stop();
    if (clip) {
      saved = clip;
      unsaved = true;
    }
    session = undefined;
    update();
    live.pause(false);
  }
  record.onclick = () => {
    if (session) {
      stop();
      return;
    }
    try {
      session = live.fresh();
      session.record(live.canvas.width, live.canvas.height, 30);
      live.pause(false);
      update();
    } catch (error) {
      status.textContent = String(error);
    }
  };
  load.onclick = () => file.click();
  file.onchange = async () => {
    const input = file.files?.[0];
    if (!input) return;
    file.value = "";
    load.disabled = record.disabled = true;
    try {
      const data = JSON.parse(await input.text());
      saved = validated(data?.recording ?? data, registry.supports);
      unsaved = false;
      update();
    } catch (error) {
      status.textContent = String(error);
    } finally {
      load.disabled = false;
      record.disabled = !ready;
    }
  };
  function saveMotion(json: string, name: string) {
    download(json, name);
    unsaved = false;
    syncLeaveWarning();
  }
  get("save").onclick = () => {
    if (saved) saveMotion(serialize(saved, registry.supports), "motion.json");
  };
  const browser = get<HTMLInputElement>("browser-info"),
    gpu = get<HTMLInputElement>("gpu-info");
  function metadata() {
    const ctx = gpu.checked ? gl() : null;
    const debug = gpu.checked && ctx?.getExtension("WEBGL_debug_renderer_info");
    const device = {
      browser: browser.checked ? navigator.userAgent : undefined,
      gpu: debug
        ? String(ctx?.getParameter(debug.UNMASKED_RENDERER_WEBGL))
        : undefined,
    };
    const revision = import.meta.env.REVISION;
    get("metadata").textContent = JSON.stringify(
      { revision, ...device },
      null,
      2,
    );
    return { revision, device };
  }
  browser.onchange = gpu.onchange = metadata;
  metadata();
  get("diagnostics").onclick = () => {
    const { revision, device } = metadata();
    if (saved)
      saveMotion(
        JSON.stringify(diagnostics(saved, revision, device)),
        "diagnostics.json",
      );
  };
  const cancel = () => job?.abort();
  dialog.oncancel = cancel;
  get("cancel").onclick = cancel;
  async function run(output: OfflineOpts["output"]) {
    if (!saved || job) return;
    const clip = saved;
    const controller = new AbortController();
    job = controller;
    const signal = controller.signal;
    let stream: FileSystemWritableFileStream | undefined;
    const abort = () => {
      void stream?.abort().catch(() => {});
    };
    signal.addEventListener("abort", abort);
    try {
      const preview = output === "preview";
      const picker = (window as Window & { showSaveFilePicker?: Picker })
        .showSaveFilePicker;
      if (!preview && !picker)
        throw new Error(
          "Streaming file saves are unavailable. Use desktop Chrome or save motion JSON.",
        );
      const size = Number(get<HTMLSelectElement>("canvas-size").value);
      const opts: OfflineOpts = {
        output,
        tickRate: 60,
        gridScale: Number(get<HTMLSelectElement>("grid-scale").value),
        canvasScale: size ? size / clip.liveCanvas.w : 1,
        jacobiIters:
          Number(get<HTMLSelectElement>("quality").value) || undefined,
      };
      const ctx = gl();
      if (!ctx || ctx.isContextLost())
        throw new Error("Restore graphics before exporting.");
      const renderer = new OfflineRenderer(
        ctx.getParameter(ctx.MAX_TEXTURE_SIZE),
        {
          simN: live.grid(),
          physarum: live.physarum(),
          canvasW: live.canvas.width,
          canvasH: live.canvas.height,
        },
      );
      if (!playback) {
        playback = document.createElement("canvas");
        playback.setAttribute("aria-label", "Recorded ink motion");
        playback.addEventListener("webglcontextlost", () => {
          playback = undefined;
        });
      }
      const canvas = playback;
      live.pause(true);
      progress.textContent = "Preparing…";
      dialog.showModal();
      get("screen").replaceChildren(canvas);
      let start = 0;
      await renderer.render(
        playbackFactory(registry, canvas, controller),
        clip,
        opts,
        async (grid) => {
          if (preview)
            return {
              async write(tick, time, duration) {
                if (!tick) start = performance.now();
                await new Promise((resolve) =>
                  setTimeout(
                    resolve,
                    Math.max(
                      0,
                      start + (time + duration) / 1000 - performance.now(),
                    ),
                  ),
                );
              },
              async finish() {},
              async abort() {},
            };
          const handle = await picker?.call(window, {
            suggestedName: output === "webm" ? "ink.webm" : "ink.zip",
          });
          if (!handle) throw new Error("No file selected");
          signal.throwIfAborted();
          stream = await handle.createWritable();
          if (signal.aborted) {
            abort();
            signal.throwIfAborted();
          }
          const sink =
            output === "webm"
              ? await video(canvas, grid, stream, signal)
              : await png(canvas, stream, signal);
          return sink;
        },
        signal,
        (done) => {
          progress.textContent = `${done} / ${clip.totalTicks} frames`;
        },
      );
      status.textContent = preview ? "Replay complete." : "Export complete.";
    } catch (error) {
      if (!signal.aborted) abort();
      status.textContent =
        error instanceof DOMException && error.name === "AbortError"
          ? "Cancelled."
          : String(error);
    } finally {
      signal.removeEventListener("abort", abort);
      dialog.close();
      get("screen").replaceChildren();
      if (playback) playback.width = playback.height = 1;
      job = undefined;
      live.pause(false);
    }
  }
  get("replay").onclick = () => run("preview");
  get("webm").onclick = () => run("webm");
  get("png").onclick = () => run("png");
  return {
    stop,
    graphics(available: boolean) {
      ready = available;
      record.disabled = !ready || (load.disabled && !session);
      if (!ready) {
        stop();
        cancel();
      }
    },
    get recording() {
      return !!session;
    },
  };
}
