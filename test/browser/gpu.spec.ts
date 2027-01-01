// Exercise the production GPU page, including graceful capability failure.

import { expect, type Page, type Request, test } from "@playwright/test";
import { measure, withinBudget } from "../assetBudget";

test("GPU demo supports single stepping and returning to the CPU", async ({
  page,
}) => {
  const requests: Request[] = [];
  page.on("request", (r) => requests.push(r));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  expect(withinBudget(await measure(requests), [], true)).toBe(true);
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 2");
  await page.locator("#pause").click();
  await expect(page.locator("#tick")).not.toHaveText("Tick 2");
  await page.getByRole("link", { name: "CPU" }).click();
  await expect(page.locator("h1")).toHaveText("Ink flow");
});
test("missing float targets show a retry action", async ({ page }) => {
  await page.addInitScript(() => {
    Object.defineProperty(WebGL2RenderingContext.prototype, "getExtension", {
      value: () => null,
    });
  });
  await page.goto("./gpu.html");
  await expect(page.locator("#retry")).toBeVisible();
  await expect(page.locator("#pause")).toBeDisabled();
  await expect(page.locator("output")).toContainText("unavailable");
  await page.getByRole("link", { name: "CPU" }).click();
  await expect(page.locator("h1")).toHaveText("Ink flow");
});

async function restoreContext(page: Page) {
  await page.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const ext = canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!ext) throw new Error("Missing context loss extension");
    const lost = new Promise((resolve) =>
      canvas.addEventListener("webglcontextlost", resolve, { once: true }),
    );
    ext.loseContext();
    await lost;
    await new Promise((resolve) => setTimeout(resolve, 100));
    ext.restoreContext();
  });
  await expect(page.locator("#step")).toBeEnabled();
}

test("L-system depth warning survives reset and context recovery", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  const mode = page.locator("#simulation");
  const depth = page.locator("#maxDepth");
  const warning = page.locator("#warning");
  await mode.selectOption("lsystem");
  await depth.fill("9");
  await expect(warning).toContainText("Growth stops at 8");
  await page.locator("#clear").click();
  await expect(depth).toHaveValue("9");
  await expect(warning).toContainText("Growth stops at 8");
  await restoreContext(page);
  await expect(depth).toHaveValue("9");
  await expect(warning).toContainText("Growth stops at 8");
  await depth.fill("8");
  await expect(warning).toBeEmpty();
  await depth.fill("9");
  await mode.selectOption("fluid");
  await expect(warning).toBeEmpty();
});

test("a paused demo redraws tick zero on context restoration", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  await restoreContext(page);
  await expect(page.locator("#tick")).toHaveText("Tick 0");
  await expect(page.locator("#pause")).toHaveText("Resume");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
test("a failed Physarum allocation switches to Fluid and permits a manual retry", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.evaluate(() => {
    const gl = document.querySelector("canvas")?.getContext("webgl2");
    if (!gl) throw new Error("Missing WebGL2");
    const create = gl.createTransformFeedback.bind(gl);
    Object.defineProperty(gl, "createTransformFeedback", {
      configurable: true,
      value: () => {
        Object.defineProperty(gl, "createTransformFeedback", { value: create });
        return null;
      },
    });
  });
  await page.locator("#simulation").selectOption("physarum");
  await expect(page.locator("#simulation")).toHaveValue("fluid");
  await expect(page.locator("#status")).toContainText(
    "Swarm allocation failed",
  );
  await expect(page.locator("#status")).toContainText("reset");
  await expect(page.locator("#pause")).toHaveText("Resume");
  await page.locator("#retry").click();
  await expect(page.locator("#retry")).toBeHidden();
  await expect(page.locator("#count")).toHaveValue("1000000");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
test("switching during context loss restores matching defaults", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("canvas").evaluate(async (canvas: HTMLCanvasElement) => {
    const ext = canvas.getContext("webgl2")?.getExtension("WEBGL_lose_context");
    if (!ext) throw new Error("Missing context loss extension");
    const lost = new Promise((resolve) =>
      canvas.addEventListener("webglcontextlost", resolve, { once: true }),
    );
    ext.loseContext();
    await lost;
    const menu = document.querySelector<HTMLSelectElement>("#simulation");
    if (!menu) throw new Error("Missing mode selector");
    menu.value = "physarum";
    menu.dispatchEvent(new Event("change"));
    await new Promise((resolve) => setTimeout(resolve, 100));
    ext.restoreContext();
  });
  await expect(page.locator("#count")).toHaveValue("1000000");
  await expect(page.locator("#decay")).toHaveValue("90");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});

for (const action of ["switch", "reset"])
  test(`unexpected Physarum ${action} errors require explicit retry`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./gpu.html");
    const menu = page.locator("#simulation");
    if (action === "reset") await menu.selectOption("physarum");
    await page.evaluate(() => {
      const gl = document.querySelector("canvas")?.getContext("webgl2");
      if (!gl) throw new Error("Missing graphics");
      const create = gl.createTransformFeedback;
      gl.createTransformFeedback = () => {
        gl.createTransformFeedback = create;
        throw new Error("unexpected fault");
      };
    });
    if (action === "reset") await page.locator("#clear").click();
    else await menu.selectOption("physarum");
    await expect(page.locator("#pause")).toBeDisabled();
    await page.locator("#retry").click();
    await expect(page.locator("#pause")).toBeEnabled();
    await expect(page.locator("#count")).toHaveValue("1000000");
  });

test("pressureFallbackOnly keeps additive blending available", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const allocate = proto.texStorage2D;
    proto.texStorage2D = function (target, levels, format, w, h) {
      if (format === this.R32F && w > 1) return;
      allocate.call(this, target, levels, format, w, h);
    };
  });
  await page.goto("./gpu.html");
  await expect(page.locator("#status")).toContainText("R16F");
  await expect(page.locator('option[value="physarum"]')).toBeEnabled();
  await page.locator("#support > summary").click();
  await expect(page.locator("#pressure-support")).toHaveText("R16F");
  await expect(page.locator("#blend-support")).toHaveAttribute(
    "data-state",
    "supported",
  );
});

test("failed additive draw leaves pressure and other modes intact", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    const draw = proto.drawArrays;
    proto.drawArrays = function (mode, first, count) {
      if (mode === this.POINTS && count === 2) return;
      draw.call(this, mode, first, count);
    };
  });
  await page.goto("./gpu.html");
  await expect(page.locator("#swarm-support")).toContainText(
    "R32F additive blending failed",
  );
  await expect(page.locator("#pressure-support")).toHaveText("R32F");
  await expect(page.locator("#status")).not.toContainText("R16F");
  await expect(page.locator('option[value="physarum"]')).toBeDisabled();
  await page.locator("#simulation").selectOption("grayscott");
  await expect(page.locator("#preset")).toBeVisible();
});

test("exhausted graphics choices stop after a bounded pass", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const proto = WebGL2RenderingContext.prototype;
    Object.defineProperty(proto, "createTexture", { value: () => null });
    Object.defineProperty(proto, "createVertexArray", { value: () => null });
  });
  await page.goto("./gpu.html");
  await expect(page.locator("#status")).toContainText(
    "No compatible simulation",
  );
  await expect(page.locator("#retry")).toBeEnabled();
  await expect(page.locator("#pause")).toBeDisabled();
  await expect(page.locator("#simulation option:disabled")).toHaveCount(4);
  await expect(page).toHaveURL(/gpu.html$/);
});

test("a graphics fault while stepping a live mode resets into Fluid", async ({
  page,
}) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("#simulation").selectOption("grayscott");
  await page.locator("canvas").evaluate((canvas: HTMLCanvasElement) => {
    const gl = canvas.getContext("webgl2");
    if (!gl) throw new Error("No GL");
    const original = gl.getError;
    gl.getError = () => {
      gl.getError = original;
      return gl.OUT_OF_MEMORY;
    };
  });
  await page.locator("#step").click();
  await expect(page.locator("#simulation")).toHaveValue("fluid");
  await expect(page.locator("#status")).toContainText(
    "Gray–Scott graphics unavailable",
  );
  await expect(page.locator("#tick")).toHaveText("Tick 0");
});

for (const id of ["lsystem", "grayscott"])
  test(`a failed first draw skips ${id} until retry`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./gpu.html");
    await page
      .locator("canvas")
      .evaluate((canvas: HTMLCanvasElement, modeId) => {
        const gl = canvas.getContext("webgl2");
        if (!gl) throw new Error("No GL");
        const draw = gl.drawArrays;
        gl.drawArrays = (mode, first, count) => {
          draw.call(gl, mode, first, count);
          if (
            modeId === "lsystem"
              ? mode !== gl.LINES
              : gl.getParameter(gl.FRAMEBUFFER_BINDING) !== null
          )
            return;
          gl.drawArrays = draw;
          const original = gl.getError;
          gl.getError = () => {
            gl.getError = original;
            return gl.OUT_OF_MEMORY;
          };
        };
      }, id);
    const menu = page.locator("#simulation");
    await menu.selectOption(id);
    await expect(menu).toHaveValue("fluid");
    await expect(menu.locator(`[value="${id}"]`)).toBeDisabled();
    await expect(page.locator("#status")).toContainText(
      id === "lsystem" ? "Plant graphics unavailable" : "First draw failed",
    );
    await page.locator("#retry").click();
    await expect(menu).toHaveValue(id);
    await expect(menu.locator(`[value="${id}"]`)).toBeEnabled();
  });
