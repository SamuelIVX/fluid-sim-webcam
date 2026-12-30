// Bind the selected registry to an isolated playback canvas, without a live clock.
import { ModeHost } from "../app/ModeHost";
import type { Registry } from "../sim/registry";
import type { Factory } from "./OfflineRenderer";

export function playbackFactory(
  registry: Registry,
  canvas: HTMLCanvasElement,
  abort: AbortController,
): Factory {
  return {
    supports: registry.supports,
    create(mode, seed, grid) {
      const gl = canvas.getContext("webgl2", {
        alpha: false,
        antialias: false,
        depth: false,
      });
      if (!gl) throw new Error("WebGL2 unavailable");
      const host = new ModeHost(registry, gl, grid);
      const lost = () => abort.abort(new Error("Export graphics lost"));
      host.select(mode, seed);
      canvas.addEventListener("webglcontextlost", lost);
      return {
        step(controls, p) {
          host.step(1 / 60, controls, p);
          host.render();
          if (gl.isContextLost()) throw new Error("Export graphics lost");
        },
        dispose() {
          canvas.removeEventListener("webglcontextlost", lost);
          host.stop();
        },
      };
    },
  };
}
