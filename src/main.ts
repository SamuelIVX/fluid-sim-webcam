// Check basic browser support without loading tracking code or opening the camera.
import { type GraphicsStatus, graphicsStatus } from "./capabilities";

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
