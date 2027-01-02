// Installed only in a disposable evidence page. Weak references do not retain released objects.
import { FluidSimulation } from "../../src/sim/FluidSimulation";

const pressure = new Set<string>();
export function pressureFormat() {
  if (pressure.size !== 1)
    throw new Error("Missing or mixed pressure precision");
  return [...pressure].join("");
}
type Counts = Record<string, { created: number; released: number }>;
const totals: Counts = {};
function counter(name: string) {
  const ids = new WeakSet<object>();
  const counts = { created: 0, released: 0 };
  totals[name] = counts;
  return {
    create(value: object | null) {
      if (value && !ids.has(value)) {
        ids.add(value);
        counts.created++;
      }
    },
    release(value: object | null) {
      if (value && ids.delete(value)) counts.released++;
    },
  };
}
function observe(
  proto: object,
  key: string,
  after: (self: object, args: unknown[], out: unknown) => void,
) {
  const method = Reflect.get(proto, key);
  Reflect.set(
    proto,
    key,
    new Proxy(method, {
      apply(target, self, args) {
        const result = Reflect.apply(target, self, args);
        after(self, args, result);
        return result;
      },
    }),
  );
}
export function watchOwnership() {
  if (Object.keys(totals).length) throw new Error("Counters already installed");
  observe(FluidSimulation.prototype, "init", (self) => {
    const format = (self as FluidSimulation).pressurePrecision;
    if (format) pressure.add(format);
  });
  for (const type of [
    "Texture",
    "Framebuffer",
    "Program",
    "Shader",
    "VertexArray",
    "TransformFeedback",
    "Buffer",
    "Sync",
  ]) {
    const gl = WebGL2RenderingContext.prototype;
    const tracked = counter(type);
    // All simulation and playback contexts use HTML canvases. MediaPipe owns
    // its separate OffscreenCanvas and manages its textures inside WASM.
    observe(
      gl,
      type === "Sync" ? "fenceSync" : `create${type}`,
      (self, _, out) => {
        if (
          (self as WebGL2RenderingContext).canvas instanceof HTMLCanvasElement
        )
          tracked.create(out as object);
      },
    );
    observe(gl, `delete${type}`, (_, args) =>
      tracked.release(args[0] as object),
    );
  }
  for (const type of ["VideoFrame", "VideoEncoder", "Worker"] as const) {
    const ctor = window[type];
    if (!ctor) continue;
    const tracked = counter(type);
    observe(ctor.prototype, type === "Worker" ? "terminate" : "close", (self) =>
      tracked.release(self),
    );
    Reflect.set(
      window,
      type,
      new Proxy(ctor as new (...args: never[]) => object, {
        construct(target, args, newTarget) {
          const instance = Reflect.construct(target, args, newTarget);
          tracked.create(instance);
          return instance;
        },
      }),
    );
  }
  const tracks = counter("Track");
  observe(HTMLCanvasElement.prototype, "captureStream", (_, __, out) => {
    for (const track of (out as MediaStream).getTracks()) tracks.create(track);
  });
  observe(MediaStreamTrack.prototype, "stop", (self) => tracks.release(self));
  const files = counter("Writer");
  observe(FileSystemFileHandle.prototype, "createWritable", (_, __, out) => {
    void (out as Promise<FileSystemWritableFileStream>).then(
      (file) => files.create(file),
      () => {},
    );
  });
  for (const action of ["close", "abort"]) {
    observe(FileSystemWritableFileStream.prototype, action, (file, _, out) => {
      void (out as Promise<void>).then(
        () => files.release(file),
        () => {},
      );
    });
  }
}
export function ownership() {
  return structuredClone(totals);
}
export function idle(stage: string) {
  for (const [name, { created, released }] of Object.entries(totals))
    if (created !== released)
      throw new Error(
        `${stage}: ${name} created ${created}, released ${released}`,
      );
}
