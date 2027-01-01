// Reuse one WebGL context. Check ownership before creating each new workload.
import { ModeHost } from "../../src/app/ModeHost";
import { playbackFactory } from "../../src/record/fluid";
import { video } from "../../src/record/media";
import { OfflineRenderer } from "../../src/record/OfflineRenderer";
import { probeSwarm } from "../../src/sim/modes/PhysarumSimulation";
import { createRegistry } from "../../src/sim/registry";
import { clip } from "../record/fixture";
import { idle, ownership, watchOwnership } from "./ownership";

export async function cycles() {
  watchOwnership();
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias: false,
    depth: false,
  });
  if (!gl) throw new Error("Missing WebGL2");
  const registry = createRegistry();
  const grid = { simN: 64, canvasW: 64, canvasH: 64 };
  const host = new ModeHost(registry, gl, grid);
  if (gl.getExtension("EXT_float_blend")) probeSwarm(gl);
  const modes = registry.ids.filter(
    (id) => id !== "physarum" || gl.getExtension("EXT_float_blend"),
  );
  for (let i = 0; i < 20; i++) {
    for (const mode of modes) {
      host.select(mode, i);
      host.render();
    }
    host.stop();
    idle(`cycle ${i}`);
  }
  const create = gl.createProgram;
  Reflect.set(gl, "createProgram", () => null);
  let failed = false;
  try {
    host.select("fluid", 0);
  } catch (error) {
    if (!String(error).includes("Program allocation failed")) throw error;
    failed = true;
  } finally {
    gl.createProgram = create;
  }
  if (!failed) throw new Error("Expected failed initialization");
  idle("failed initialization");
  const root = await navigator.storage.getDirectory();
  const name = crypto.randomUUID();
  const handle = await root.getFileHandle(name, { create: true });
  try {
    for (let i = 0; i <= 10; i++) {
      const fault = i === 10 ? "write" : i % 2 ? "cancel" : "success";
      const abort = new AbortController();
      const file = await handle.createWritable();
      let committed = false;
      try {
        await new OfflineRenderer(2048, grid).render(
          playbackFactory(registry, canvas, abort),
          clip(4),
          { gridScale: 1, canvasScale: 1, tickRate: 60, output: "webm" },
          async (dimensions) => {
            const writer = await video(
              canvas,
              dimensions,
              {
                async write(chunk) {
                  if (fault === "write")
                    throw new Error("Injected write failure");
                  await file.write(chunk);
                },
                async close() {
                  await file.close();
                  committed = true;
                },
                abort: () => file.abort(),
              },
              abort.signal,
            );
            return {
              ...writer,
              async write(tick, time, duration) {
                await writer.write(tick, time, duration);
                if (fault === "cancel") abort.abort();
              },
            };
          },
          abort.signal,
        );
        if (fault !== "success" || !committed || !(await handle.getFile()).size)
          throw new Error("Unexpected export outcome");
      } catch (error) {
        if (committed) throw error;
        await file.abort();
        const cancelled =
          fault === "cancel" &&
          error instanceof DOMException &&
          error.name === "AbortError";
        const writeFailed =
          fault === "write" && String(error).includes("Injected write failure");
        if (!cancelled && !writeFailed) throw error;
      }
      idle(`export ${i} ${fault}`);
    }
  } finally {
    await root.removeEntry(name);
  }
  host.stop();
  idle("teardown");
  return { modes, counts: ownership() };
}

// Exercise real camera cleanup without a device, model downloads or timing gates.
export async function cameraCycles() {
  const { HandTracker } = await import("../../src/tracking/HandTracker");
  watchOwnership();
  const video = document.createElement("video");
  video.muted = true;
  const source = document.createElement("canvas");
  const context = source.getContext("2d");
  const timer = setInterval(() => context?.fillRect(0, 0, 10, 10), 33);
  const url = URL.createObjectURL(
    new Blob(["postMessage({type:'ready'})"], { type: "text/javascript" }),
  );
  const Native = window.Worker;
  const devices = navigator.mediaDevices;
  const original = Object.getOwnPropertyDescriptor(devices, "getUserMedia");
  try {
    window.Worker = class extends Native {
      constructor() {
        super(url);
      }
    };
    Object.defineProperty(devices, "getUserMedia", {
      configurable: true,
      value: async () => source.captureStream(30),
    });
    for (const action of ["stop", "dispose"] as const) {
      const tracker = await new Promise<InstanceType<typeof HandTracker>>(
        (resolve, reject) => {
          const camera = new HandTracker(video, {
            onReady: () => resolve(camera),
            onError: reject,
            onFrame() {},
            onInactive() {},
          });
          void camera.start().catch(reject);
        },
      );
      tracker[action]();
      idle(action);
    }
    return ownership();
  } finally {
    clearInterval(timer);
    URL.revokeObjectURL(url);
    window.Worker = Native;
    if (original) Object.defineProperty(devices, "getUserMedia", original);
    else Reflect.deleteProperty(devices, "getUserMedia");
  }
}
