// Detached diagnostic targets only. Restore the full guard before fault injection.
import { read } from "../../src/gpu/gl";
import { chemicalDefaults as params } from "../../src/sim/modes/chemistry";
import { GrayScottSimulation } from "../../src/sim/modes/GrayScottSimulation";

export function capabilities() {
  const gl = document.createElement("canvas").getContext("webgl2");
  const info = gl?.getExtension("WEBGL_debug_renderer_info");
  if (!gl || !info) throw new Error("Missing hardware identity");
  return {
    gpu: String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
    float: !!gl.getExtension("EXT_color_buffer_float"),
    blend: !!gl.getExtension("EXT_float_blend"),
    filePicker: "showSaveFilePicker" in window,
    encoder: "VideoEncoder" in window,
  };
}

export async function chemistryInspectionCost(n: number, active: boolean) {
  const gl = document
    .createElement("canvas")
    .getContext("webgl2", { alpha: false });
  if (!gl) throw new Error("No WebGL2");
  const sim = new GrayScottSimulation();
  const grid = { simN: n, canvasW: n, canvasH: n };
  const dt = 1 / 60;
  const inputs = Array.from({ length: 360 }, (_, i) => ({
    params,
    latest: null,
    controls: active
      ? [
          {
            active: true,
            strokeStart: i === 0,
            tSec: i / 60,
            gridPos: {
              x: ((17 + 7 * i) % n) + 0.5,
              y: ((17 + 11 * i) % n) + 0.5,
            },
            gridVel: { x: 0, y: 0 },
          },
        ]
      : [],
  }));
  const pixel = new Uint8Array(4);
  const readPixels = gl.readPixels.bind(gl);
  const runs = [];
  let reference: Float32Array | undefined;
  try {
    for (let pair = 0; pair < 3; pair++) {
      const order = ["full", "inspect", "bare"];
      for (const variant of pair % 2 ? order.reverse() : order) {
        sim.init(gl, grid);
        // Only the flag download uses this binding. The completion probe below
        // always uses the original GL method, even for the diagnostic controls.
        // biome-ignore lint/complexity/useLiteralKeys: isolate the private pass only on this disposable test instance.
        if (variant === "bare") sim["buffers"].inspect = () => {};
        let wait = 0;
        gl.readPixels = ((...args: Parameters<typeof readPixels>) => {
          if (variant !== "full") return;
          const start = performance.now();
          readPixels(...args);
          wait = performance.now() - start;
        }) as typeof gl.readPixels;
        const samplesUs: number[] = [],
          waitUs: number[] = [];
        for (const [i, input] of inputs.entries()) {
          if (i % 10 === 0)
            await new Promise((resolve) => setTimeout(resolve, 0));
          const start = performance.now();
          sim.step(dt, input);
          sim.render(null);
          readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
          const elapsed = performance.now() - start;
          if (gl.isContextLost() || gl.getError() !== gl.NO_ERROR)
            throw new Error("Incomplete frame");
          if (i >= 60) {
            samplesUs.push(Math.round(elapsed * 1000));
            if (variant === "full") waitUs.push(Math.round(wait * 1000));
          }
        }
        gl.readPixels = readPixels;
        const values = read(gl, sim.field);
        reference ??= values;
        if (!values.every((v, i) => Number.isFinite(v) && v === reference?.[i]))
          throw new Error("Final concentrations diverged");
        runs.push({ pair, variant, n, active, samplesUs, waitUs });
      }
    }
    sim.init(gl, grid);
    const presented: number[] = [];
    let failure = "";
    for (const [tick, input] of inputs.slice(0, 5).entries()) {
      if (tick === 3) {
        gl.bindTexture(gl.TEXTURE_2D, sim.field.texture);
        gl.texSubImage2D(
          gl.TEXTURE_2D,
          0,
          n - 1,
          n - 1,
          1,
          1,
          gl.RG,
          gl.FLOAT,
          new Float32Array([1, 6]),
        );
      }
      try {
        sim.step(1 / 60, input);
      } catch (error) {
        failure = String(error);
        break;
      }
      sim.render(null);
      presented.push(tick);
    }
    if (!failure.endsWith("at tick 3") || presented.join() !== "0,1,2")
      throw new Error("Invalid presentation guard");
    return { runs, failure, presented, settings: { ...params, dt } };
  } finally {
    gl.readPixels = readPixels;
    sim.dispose();
  }
}
