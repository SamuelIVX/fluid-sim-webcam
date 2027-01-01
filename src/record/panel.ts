// The live tank is paused during preview and export. Only explicit downloads leave memory.
import { report } from "../app/deviceSupport";
import { download } from "../app/download";
import type { FluidApp } from "../app/FluidApp";
import { exportRate, type Metrics } from "../app/performance";
import { capability } from "../capabilities";
import type { Registry } from "../sim/registry";
import { diagnostics } from "./diagnostics";
import { playbackFactory } from "./fluid";
import { png, video, vp9Config } from "./media";
import {
  type OfflineOpts,
  OfflineRenderer,
  pixelsAtScale,
} from "./OfflineRenderer";
import {
  includesMode,
  type MotionRecording,
  readMotion,
  serialize,
} from "./serialize";

function get<T extends HTMLElement = HTMLElement>(id: string) {
  const el = document.getElementById(id);
  if (!el) throw new Error(id);
  return el as T;
}
type Picker = (opts: {
  suggestedName: string;
}) => Promise<FileSystemFileHandle>;
export function sessionPanel(
  registry: Registry,
  live: {
    failures: ReadonlyMap<string, string>;
    fresh: () => FluidApp;
    canvas: HTMLCanvasElement;
    grid: () => number;
    metrics: () => Metrics | undefined;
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
    rate = get("export-rate"),
    progress = get("progress");
  const gl = () => live.canvas.getContext("webgl2");
  let ready = false;
  let saved: MotionRecording | undefined;
  let unsaved = false;
  let session: FluidApp | undefined;
  let previewing = false;
  let paused = false;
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
  const outputSize = get<HTMLSelectElement>("canvas-size");
  const picker = () =>
    (window as Window & { showSaveFilePicker?: Picker }).showSaveFilePicker;
  let generation = 0;
  let codec = capability(null, "Checking");
  function setCodec(result: typeof codec) {
    codec = result;
    report("codec", result);
  }
  async function inspectExport() {
    const token = ++generation;
    const camera =
      window.isSecureContext &&
      typeof navigator.mediaDevices?.getUserMedia === "function";
    report(
      "camera",
      capability(
        camera,
        camera
          ? "Available · permission required"
          : "Unavailable · use a pointer",
      ),
    );
    const canSave = typeof picker() === "function";
    report(
      "picker",
      capability(
        canSave,
        canSave ? "Available" : "Unavailable · save motion JSON",
      ),
    );
    if (!ready) {
      setCodec(capability(undefined, "Waiting for graphics"));
      return;
    }
    const original = saved?.liveCanvas ?? {
      w: live.canvas.width,
      h: live.canvas.height,
    };
    const width = Number(outputSize.value) || original.w;
    const height = pixelsAtScale(original.h * (width / original.w));
    const size = `${width} × ${height}`;
    setCodec(capability(null, `Checking ${size}…`));
    try {
      const ok =
        typeof VideoEncoder !== "undefined" &&
        !!(await VideoEncoder.isConfigSupported(vp9Config(width, height)))
          .supported;
      if (token === generation)
        setCodec(
          capability(ok, `${ok ? "Supported" : "Unavailable"} at ${size}`),
        );
    } catch {
      if (token === generation)
        setCodec(capability(undefined, `Could not check ${size}`));
    }
  }
  outputSize.onchange = () => void inspectExport();
  function update() {
    syncLeaveWarning();
    record.textContent = session ? "Stop recording" : "Record";
    record.setAttribute("aria-pressed", String(!!session));
    load.disabled = !!session;
    tools.hidden = !!session || !saved;
    status.textContent = session
      ? paused
        ? "Recording paused. Choose Resume to continue."
        : "Recording motion…"
      : saved
        ? `${saved.totalTicks} ticks · ${(saved.totalTicks / saved.tickRate).toFixed(2)} s · ${saved.liveGridN}² grid`
        : "No motion loaded.";
  }
  function stop() {
    if (!session) return;
    const { limit } = session.recorder;
    const clip = session.recorder.stop();
    if (clip) {
      saved = clip;
      unsaved = true;
    }
    session = undefined;
    update();
    void inspectExport();
    if (limit)
      status.textContent = `Recording stopped at the limit of ${limit}. ${clip ? "Save JSON to keep the completed ticks." : "No new ticks saved. Try a shorter stroke."}`;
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
    if (!input || load.disabled) return;
    file.value = "";
    load.disabled = record.disabled = true;
    try {
      saved = await readMotion(input, registry.supports);
      unsaved = false;
      update();
      void inspectExport();
    } catch (error) {
      status.textContent = `Cannot open motion JSON. ${error}. Choose a valid file within the limits.`;
    } finally {
      load.disabled = false;
      record.disabled = !ready;
    }
  };
  function saveMotion(json: () => string, name: string) {
    try {
      download(json(), name);
    } catch (error) {
      status.textContent = `Cannot download ${name}. ${error} Try Save JSON without diagnostics.`;
      return;
    }
    unsaved = false;
    syncLeaveWarning();
  }
  get("save").onclick = () => {
    const clip = saved;
    if (clip)
      saveMotion(() => serialize(clip, registry.supports), "motion.json");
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
    const clip = saved;
    if (clip)
      saveMotion(
        () => JSON.stringify(diagnostics(clip, revision, device)),
        "diagnostics.json",
      );
  };
  const cancel = () => job?.abort();
  const cancelButton = get<HTMLButtonElement>("cancel");
  dialog.oncancel = (event) => {
    event.preventDefault();
    if (!cancelButton.disabled) cancel();
  };
  cancelButton.onclick = cancel;
  async function run(output: OfflineOpts["output"]) {
    if (!saved || job) return;
    const clip = saved;
    const controller = new AbortController();
    job = controller;
    // A graphics loss can still abort the job after file close becomes irreversible.
    const render = new AbortController();
    const relay = () => render.abort(controller.signal.reason);
    controller.signal.addEventListener("abort", relay);
    const signal = render.signal;
    let committing = false;
    let stream: FileSystemWritableFileStream | undefined;
    const abort = () => {
      void stream?.abort().catch(() => {});
    };
    signal.addEventListener("abort", abort);
    try {
      const preview = output === "preview";
      previewing = preview;
      const choose = picker();
      if (!preview && typeof choose !== "function")
        throw new Error(
          "Streaming file saves are unavailable. Use desktop Chrome or save motion JSON.",
        );
      if (!ready)
        throw new Error("Restore graphics first or save motion JSON.");
      for (const [id, reason] of live.failures)
        if (includesMode(clip, id))
          throw new Error(
            `Cannot render ${id}. ${reason} Save motion JSON instead.`,
          );
      if (output === "webm" && codec.state === "unsupported")
        throw new Error(
          "VP9 unavailable. Choose PNG frames or save motion JSON.",
        );
      const size = Number(outputSize.value);
      const opts: OfflineOpts = {
        output,
        tickRate: clip.tickRate,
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
        playback.setAttribute("role", "img");
        playback.setAttribute("aria-label", "Recorded simulation");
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
      let exportStart: number | undefined;
      let exportWindow: Metrics | undefined;
      let baseline = 0;
      let lastRate = 0;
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
          const handle = await choose?.call(window, {
            suggestedName: output === "webm" ? "ink.webm" : "ink.zip",
          });
          if (!handle) throw new Error("No file selected");
          signal.throwIfAborted();
          const file = await handle.createWritable();
          stream = file;
          if (signal.aborted) {
            abort();
            signal.throwIfAborted();
          }
          exportWindow = live.metrics();
          if (exportWindow) {
            exportStart = performance.now();
            rate.textContent = "Rate and ETA unavailable";
          }
          if (output !== "webm") return png(canvas, file, signal);
          return video(
            canvas,
            grid,
            {
              write: (chunk) => file.write(chunk),
              abort: () => file.abort(),
              close() {
                signal.throwIfAborted();
                controller.signal.removeEventListener("abort", relay);
                committing = true;
                cancelButton.disabled = true;
                rate.textContent = "";
                progress.textContent = "Saving…";
                return file.close();
              },
            },
            signal,
          );
        },
        signal,
        (done) => {
          if (exportStart !== undefined) {
            const now = performance.now();
            if (exportWindow !== live.metrics() || document.hidden) {
              exportWindow = live.metrics();
              baseline = done;
              exportStart = now;
              rate.textContent = "Rate and ETA unavailable";
            } else if (now - lastRate >= 250) {
              lastRate = now;
              const estimate = exportRate(
                done - baseline,
                clip.totalTicks - baseline,
                now - exportStart,
              );
              if (estimate)
                rate.textContent = `${estimate.framesPerSecond.toFixed(1)} frames/s · ${Math.ceil(estimate.remainingSeconds)} s remaining`;
            }
          }
          progress.textContent = `${done} / ${clip.totalTicks} frames`;
        },
      );
      status.textContent = preview ? "Replay complete." : "Export complete.";
    } catch (error) {
      if (!committing && !signal.aborted) abort();
      status.textContent =
        !committing &&
        error instanceof DOMException &&
        error.name === "AbortError"
          ? "Cancelled."
          : String(error);
    } finally {
      controller.signal.removeEventListener("abort", relay);
      cancelButton.disabled = false;
      signal.removeEventListener("abort", abort);
      rate.textContent = "";
      dialog.close();
      get("screen").replaceChildren();
      if (playback) playback.width = playback.height = 1;
      previewing = false;
      job = undefined;
      live.pause(false);
    }
  }
  get("replay").onclick = () => run("preview");
  get("webm").onclick = () => run("webm");
  get("png").onclick = () => run("png");
  return {
    stop,
    cancelPreview() {
      if (previewing) cancel();
    },
    paused(value: boolean) {
      paused = value;
      if (session) update();
    },
    checkLimit() {
      if (session?.recorder.limit) stop();
    },
    graphics(available: boolean) {
      ready = available;
      void inspectExport();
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
