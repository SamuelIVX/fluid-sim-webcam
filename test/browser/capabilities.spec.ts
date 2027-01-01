// Validate the real WebGL pipeline and initial transfer budget on the Pages artifact.

import { expect, type Request, test } from "@playwright/test";
import { measure, withinBudget } from "../assetBudget";
import { clip } from "../record/fixture";

test("pagesSmoke loads only the static shell under the project path", async ({
  page,
}) => {
  const requests: Request[] = [];
  page.on("request", (request) => requests.push(request));
  const response = await page.goto("./");
  expect(response?.status()).toBe(200);
  await expect(page.locator("output")).toHaveAttribute(
    "data-status",
    "available",
  );
  const transfers = await measure(requests);
  expect(transfers.length).toBeGreaterThanOrEqual(3);
  expect(withinBudget(transfers, [], true)).toBe(true);
});

test("browserProbe draws and reads a known float texel", async ({ page }) => {
  await page.goto("./");
  const probe = await page.evaluate(() => {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl?.getExtension("EXT_color_buffer_float"))
      throw new Error("Unsupported WebGL2 float renderer");
    const debug = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = gl.getParameter(
      debug?.UNMASKED_RENDERER_WEBGL ?? gl.RENDERER,
    );
    const texture = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA16F, 1, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, gl.createFramebuffer());
    gl.framebufferTexture2D(
      gl.FRAMEBUFFER,
      gl.COLOR_ATTACHMENT0,
      gl.TEXTURE_2D,
      texture,
      0,
    );
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE)
      throw new Error("Unsupported RGBA16F target");
    const program = gl.createProgram();
    for (const [kind, source] of [
      [
        gl.VERTEX_SHADER,
        "void main(){gl_Position=vec4(0.,0.,0.,1.);gl_PointSize=1.;}",
      ],
      [
        gl.FRAGMENT_SHADER,
        "precision highp float;out vec4 color;void main(){color=vec4(0.25,0.5,1.,1.);}",
      ],
    ] as const) {
      const shader = gl.createShader(kind);
      if (!shader) throw new Error("Cannot allocate probe shader");
      gl.shaderSource(shader, `#version 300 es\n${source}`);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "Probe link failed");
    gl.useProgram(program);
    gl.viewport(0, 0, 1, 1);
    gl.drawArrays(gl.POINTS, 0, 1);
    const rgba = new Float32Array(4);
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.FLOAT, rgba);
    return { renderer, rgba: [...rgba], error: gl.getError() };
  });
  console.log("WebGL2 RGBA16F", probe);
  expect(probe.error).toBe(0);
  expect(probe.rgba).toEqual([0.25, 0.5, 1, 1]);
});

test("unsupportedRenderer reports a missing float extension", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getExtension;
    Object.defineProperty(WebGL2RenderingContext.prototype, "getExtension", {
      value(this: WebGL2RenderingContext, name: string) {
        return name === "EXT_color_buffer_float"
          ? null
          : Reflect.apply(original, this, [name]);
      },
    });
  });
  await page.goto("./");
  await expect(page.locator("output")).toHaveAttribute(
    "data-status",
    "no-float",
  );
});

test("device support checks stay local and ignore stale VP9 results", async ({
  page,
}) => {
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        document.body.dataset.prompt = "yes";
        throw new Error("unexpected camera request");
      },
    });
    Object.defineProperty(VideoEncoder, "isConfigSupported", {
      value: async (config: VideoEncoderConfig) => {
        if (config.width === 512)
          await new Promise<void>((resolve) =>
            window.addEventListener("resolve-old", () => resolve(), {
              once: true,
            }),
          );
        return { supported: config.width !== 1024, config };
      },
    });
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => {
        document.body.dataset.picker = "yes";
        throw new Error("unexpected save");
      },
    });
  });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("#support > summary").press("Enter");
  const codec = page.locator("#codec-support");
  await expect(codec).toHaveAttribute("data-state", "supported");
  await expect(page.locator("#camera-support")).toContainText("Available");
  await expect(page.locator("#picker-support")).toContainText("Available");
  await page.locator("#session > summary").click();
  await page.locator("#motion-file").setInputFiles({
    name: "motion.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(clip(2))),
  });
  await page.locator("#canvas-size").selectOption("512");
  await expect(codec).toHaveAttribute("data-state", "unchecked");
  await page.locator("#canvas-size").selectOption("1024");
  await expect(codec).toHaveAttribute("data-state", "unsupported");
  await page.evaluate(() => window.dispatchEvent(new Event("resolve-old")));
  await expect(codec).toContainText("1024");
  await page.locator("#webm").click();
  await expect(page.locator("#session-status")).toContainText(
    "VP9 unavailable",
  );
  await expect(page.locator("body")).not.toHaveAttribute("data-picker", "yes");
  await expect(page.locator("body")).not.toHaveAttribute("data-prompt", "yes");
  await page.locator("#canvas-size").selectOption("0");
  await page.locator("#replay").click();
  await expect(page.locator("#session-status")).toContainText(
    "Replay complete",
  );
});
