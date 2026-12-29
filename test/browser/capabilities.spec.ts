// Validate the real WebGL pipeline and initial transfer budget on the Pages artifact.
import { expect, test } from "@playwright/test";

test("pagesSmoke loads only the static shell under the project path", async ({
  page,
}) => {
  const requests: string[] = [];
  page.on("request", (request) => requests.push(request.url()));
  const response = await page.goto("./");
  expect(response?.status()).toBe(200);
  await expect(page.locator("output")).toHaveAttribute(
    "data-status",
    "available",
  );
  const bytes = await page.evaluate(() =>
    [
      ...performance.getEntriesByType("navigation"),
      ...performance.getEntriesByType("resource"),
    ].map((entry) => (entry as PerformanceResourceTiming).encodedBodySize),
  );
  expect(bytes.length).toBe(requests.length);
  for (const url of requests)
    expect(new URL(url).pathname).toMatch(
      /^\/fluid-sim-webcam\/(assets\/index-[\w-]+\.(css|js))?$/,
    );
  expect(bytes.every((size) => size > 0)).toBe(true);
  expect(bytes.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(500 * 1024);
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
