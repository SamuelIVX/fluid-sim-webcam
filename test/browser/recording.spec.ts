// Verify the production studio's local downloads and recovery paths.
import { readFile } from "node:fs/promises";
import { test as base, expect, type Page } from "@playwright/test";
import { unzipSync } from "fflate";
import { validated } from "../../src/record/serialize";
import { swarmDefaults } from "../../src/sim/modes/swarm";
import { clip } from "../record/fixture";
import { watchPolicy } from "./policy";

const test = base.extend({
  page: async ({ page }, use) => {
    const check = await watchPolicy(page);
    await use(page);
    check();
  },
});

async function download(page: Page, button: string) {
  const [file] = await Promise.all([
    page.waitForEvent("download"),
    page.locator(button).click(),
  ]);
  return JSON.parse(await readFile(await file.path(), "utf8"));
}
async function load(page: Page, data: unknown) {
  await page.setInputFiles("#motion-file", {
    name: "motion.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await page.locator("#session > summary").click();
});
test("diagnosticDownload is opt-in and reloads the recorded motion locally", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  await expect(page.locator("#clear")).toBeDisabled();
  await expect(page.getByRole("combobox", { name: "Mode" })).toHaveValue(
    "fluid",
  );
  await page.getByRole("slider", { name: "Radius" }).fill("1.5");
  const retention = page.getByRole("slider", { name: "Retention" });
  await retention.fill("98.5");
  await expect(retention).toHaveAttribute("aria-valuetext", "98.5%");
  const before = await page.locator("#tick").textContent();
  await expect(page.locator("#tick")).not.toHaveText(before ?? "");
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page.locator("#record").click();
  const motion = validated(await download(page, "#save"));
  expect(motion.events).toContainEqual(
    expect.objectContaining({
      kind: "setting",
      key: "radiusFrac",
      value: 0.015,
    }),
  );
  expect(motion.events).toContainEqual(
    expect.objectContaining({ kind: "setting", key: "decay", value: 0.985 }),
  );
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  await page.locator("#clip-tools summary").click();
  await expect(page.locator("#metadata")).not.toContainText("browser");
  await page.locator("#browser-info").check();
  await expect(page.locator("#metadata")).toContainText("browser");
  const info = await download(page, "#diagnostics");
  expect(info).toEqual({
    recording: motion,
    revision: expect.any(String),
    device: { browser: await page.evaluate(() => navigator.userAgent) },
  });
  expect(requests).toEqual([]);
  await load(page, info);
  await expect(page.locator("#session-status")).toContainText(
    `${motion.totalTicks} ticks`,
  );
});
test("invalid imports and cancelled replay leave the paused live tank intact", async ({
  page,
}) => {
  await page.evaluate(() =>
    Object.defineProperty(window, "showSaveFilePicker", { value: undefined }),
  );
  await load(page, clip(300));
  const status = page.locator("#session-status");
  await expect(status).toContainText("300 ticks");
  await load(page, { schemaVersion: 2 });
  await expect(status).toContainText("tickRate");
  await load(page, { schemaVersion: 99 });
  await expect(status).toContainText("schemaVersion");
  await page.locator("#webm").click();
  await expect(status).toContainText("Streaming file saves");
  await page.locator("#replay").click();
  await expect(page.locator("#progress")).toContainText("/ 300 frames");
  await page.locator("#cancel").click();
  await expect(status).toContainText("Cancelled");
  await expect(page.locator("#tick")).toHaveText("Tick 1");
  await load(page, clip());
  await page.locator("#replay").click();
  await expect(status).toContainText("Replay complete");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 2");
});
test("graphics loss seals the last completed tick", async ({ page }) => {
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page
    .locator("canvas")
    .evaluate((c: HTMLCanvasElement) =>
      c.getContext("webgl2")?.getExtension("WEBGL_lose_context")?.loseContext(),
    );
  await expect(page.locator("#record")).toBeDisabled();
  expect(validated(await download(page, "#save")).totalTicks).toBeGreaterThan(
    0,
  );
});
test("abortExport discards pending PNG writes on cancellation", async ({
  page,
}) => {
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: async () => ({
          async write() {
            document.body.dataset.written = "true";
            await new Promise<void>(() => {});
          },
          async close() {
            document.body.dataset.closed = "true";
          },
          async abort() {
            document.body.dataset.aborted = "true";
            await new Promise<void>(() => {});
          },
        }),
      }),
    });
  });
  await page.locator("#performance summary").click();
  await load(page, clip(120));
  await page.locator("#png").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-written", "true");
  await expect(page.locator("#export-rate")).toHaveText(
    "Rate and ETA unavailable",
  );
  await page.locator("#cancel").click();
  await expect(page.locator("#export-rate")).toBeEmpty();
  await expect(body).toHaveAttribute("data-aborted", "true");
  await expect(page.locator("#session-status")).toHaveText("Cancelled.");
  await expect(body).not.toHaveAttribute("data-closed", "true");
});
test("export timing starts on return when the file opened in a hidden tab", async ({
  page,
}) => {
  await page.locator("#performance summary").click();
  await load(page, clip(4));
  await page.evaluate(() => {
    function visibility(hidden: boolean) {
      Object.defineProperty(document, "hidden", {
        configurable: true,
        value: hidden,
      });
      document.dispatchEvent(new Event("visibilitychange"));
    }
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        async createWritable() {
          visibility(true);
          return {
            async write() {
              const progress = document.querySelector("#progress")?.textContent;
              if (document.hidden && progress === "1 / 4 frames")
                visibility(false);
              // Hold the last frame so the estimate remains visible until cancellation.
              if (progress === "3 / 4 frames")
                await new Promise<void>(() => {});
            },
            async abort() {},
            async close() {},
          };
        },
      }),
    });
  });
  await page.locator("#png").click();
  await expect(page.locator("#progress")).toHaveText("3 / 4 frames");
  await expect(page.locator("#export-rate")).toHaveText(
    /^\d+\.\d frames\/s · \d+ s remaining$/,
  );
  await page.locator("#cancel").click();
  await expect(page.locator("#export-rate")).toBeEmpty();
});

test("repeated replay preserves the live context and keyboard focus", async ({
  page,
}) => {
  const replay = page.locator("#replay");
  for (let i = 0; i < 20; i++) {
    await load(page, clip(2));
    await expect(page.locator("#session-status")).toContainText("2 ticks");
    await replay.focus();
    await page.keyboard.press("Enter");
    await expect(page.locator("#playback")).toBeHidden();
    await expect(page.locator("#session-status")).toHaveText(
      "Replay complete.",
    );
    await expect(replay).toBeFocused();
    await expect(page.locator("#record")).toBeEnabled();
  }
  await expect(page.locator("#tick")).toHaveText("Tick 1");
});
test("Cancel releases the tank while opening and aborts a late stream", async ({
  page,
}) => {
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: () =>
          new Promise((resolve) => {
            document.body.dataset.opening = "true";
            window.addEventListener(
              "release-file",
              () =>
                resolve({
                  async abort() {
                    document.body.dataset.aborted = "true";
                  },
                  async close() {
                    document.body.dataset.closed = "true";
                  },
                }),
              { once: true },
            );
          }),
      }),
    });
  });
  await load(page, clip());
  await page.locator("#png").click();
  const body = page.locator("body");
  await expect(body).toHaveAttribute("data-opening", "true");
  await page.locator("#cancel").click();
  await expect(page.locator("#session-status")).toHaveText("Cancelled.");
  await page.locator("#step").click();
  await expect(page.locator("#tick")).toHaveText("Tick 2");
  await page.evaluate(() => window.dispatchEvent(new Event("release-file")));
  await expect(body).toHaveAttribute("data-aborted", "true");
  await expect(body).not.toHaveAttribute("data-closed", "true");
});

test("Gray–Scott presets and custom rates survive saving and reopening", async ({
  page,
}) => {
  await page.locator("#simulation").selectOption("grayscott");
  await expect(page.locator("#ink")).toBeHidden();
  await expect(page.locator("#preset")).toHaveValue("Coral");
  await page.locator("#preset").selectOption("Cells");
  await expect(page.locator("#feed")).toHaveValue("0.03");
  await expect(page.locator("#kill")).toHaveValue("0.062");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  await page.locator("#feed").fill("0.04");
  await expect(page.locator("#preset")).toHaveValue("");
  const tick = page.locator("#tick");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#record").click();
  const saved = validated(await download(page, "#save"));
  expect(saved).toMatchObject({
    schemaVersion: 2,
    mode: "grayscott",
    params: { feed: 0.03, kill: 0.062 },
  });
  expect(saved.params).not.toHaveProperty("solver");
  expect(saved.events).toContainEqual(
    expect.objectContaining({ kind: "setting", key: "feed", value: 0.04 }),
  );
  await page.locator("#simulation").selectOption("fluid");
  await expect(page.locator("#patterns")).toBeHidden();
  await page.reload();
  await page.locator("#session > summary").click();
  await load(page, saved);
  await expect(page.locator("#session-status")).toContainText(
    `${saved.totalTicks} ticks`,
  );
  await page.locator("#replay").click();
  await expect(page.locator("#session-status")).toHaveText("Replay complete.", {
    timeout: 30000,
  });
  await expect(page.locator("#simulation")).toHaveValue("fluid");
});
test("Physarum exposes eight controls and records a reduced swarm", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 720 });
  await page.locator("#simulation").selectOption("physarum");
  await expect(page.locator("#ink")).toBeHidden();
  await expect(page.locator("#parameters input")).toHaveCount(8);
  await expect(page.locator("#count")).toHaveValue("1000000");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.locator("#count").fill("10000");
  await expect(page.locator("#count")).toHaveAttribute(
    "aria-valuetext",
    "10000",
  );
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  const edits = {
    count: 20000,
    sensorAngle: 25,
    distance: 10,
    turnAngle: 50,
    stepSize: 2,
    deposit: 1,
    diffuse: 50,
    decay: 80,
  };
  for (const [key, value] of Object.entries(edits))
    await page.locator(`#${key}`).fill(String(value));
  const tick = page.locator("#tick");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#record").click();
  const saved = validated(await download(page, "#save"));
  expect(saved).toMatchObject({
    schemaVersion: 3,
    mode: "physarum",
    params: { count: 10000 },
  });
  expect(
    Object.fromEntries(
      saved.events.flatMap((e) =>
        e.kind === "setting" ? [[e.key, e.value]] : [],
      ),
    ),
  ).toEqual({ ...edits, diffuse: 0.5, decay: 0.8 });
});
test("a failed additive probe disables only Physarum and explains why", async ({
  page,
}) => {
  await page.addInitScript(() => {
    const original = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (
      this: WebGL2RenderingContext,
      name: string,
    ) {
      return name === "EXT_float_blend"
        ? null
        : Reflect.apply(original, this, [name]);
    } as typeof original;
  });
  await page.reload();
  await expect(page.locator("#swarm-support")).toContainText("EXT_float_blend");
  await expect(page.locator('option[value="physarum"]')).toBeDisabled();
  await page.locator("#simulation").selectOption("grayscott");
  await expect(page.locator("#preset")).toBeVisible();
  await page.locator("#simulation").selectOption("fluid");
  await expect(page.locator("#ink")).toBeVisible();

  const mixed = clip();
  mixed.schemaVersion = 3;
  mixed.events.push({
    kind: "mode",
    tick: 1,
    tSec: 1 / 60,
    sequence: 1,
    mode: "physarum",
    seed: 17,
    params: { ...swarmDefaults, count: 4096 },
  });
  await page.locator("#session > summary").click();
  await load(page, mixed);
  await page.locator("#replay").click();
  await expect(page.locator("#session-status")).toContainText(
    "Cannot render physarum",
  );
  expect(await download(page, "#save")).toEqual(mixed);
});
test("a Fluid recording switched into Physarum reopens as version 3", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  await page.locator("#simulation").selectOption("physarum");
  await page.locator("#count").fill("8192");
  const tick = page.locator("#tick");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#simulation").selectOption("fluid");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#record").click();
  const saved = validated(await download(page, "#save"));
  expect(saved).toMatchObject({ schemaVersion: 3, mode: "fluid" });
  expect(
    saved.events.filter((e) => e.kind === "mode").map((e) => e.mode),
  ).toEqual(["physarum", "fluid"]);
  await page.reload();
  await page.locator("#session > summary").click();
  await load(page, saved);
  const status = page.locator("#session-status");
  await expect(status).toContainText(`${saved.totalTicks} ticks`);
  await page.locator("#replay").click();
  await expect(status).toHaveText("Replay complete.", { timeout: 30000 });
});
test("L-system ranges reject collapsed bounds and reopen a version 4 recording", async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 800 });
  await page.locator("#simulation").selectOption("lsystem");
  await expect(page.locator("#parameters input")).toHaveCount(6);
  await expect(page.locator("#ink")).toBeHidden();
  await expect(page.locator("#patterns")).toBeHidden();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(
    320,
  );
  await page.locator("#minDepth").fill("6");
  await expect(page.locator("#minDepth")).toHaveValue("2");
  await expect(page.locator("#warning")).toContainText("minimum");
  await page.locator("#maxDepth").fill("9");
  await expect(page.locator("#warning")).toContainText("Growth stops at 8");
  await page.locator("#maxDepth").fill("6");
  await page.locator("#minSpread").fill("5");
  await page.locator("#minAngle").fill("15");
  await page.getByRole("button", { name: "Resume" }).click();
  await page.locator("#record").click();
  await page.locator("#maxDepth").fill("7");
  const tick = page.locator("#tick");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#record").click();
  const saved = validated(await download(page, "#save"));
  expect(saved).toMatchObject({
    schemaVersion: 4,
    mode: "lsystem",
    params: { minAngle: 15, minSpread: 0.05, minDepth: 2 },
  });
  expect(saved.events).toContainEqual(
    expect.objectContaining({ kind: "setting", key: "maxDepth", value: 7 }),
  );
  await page.reload();
  await page.locator("#session > summary").click();
  await load(page, saved);
  const status = page.locator("#session-status");
  await expect(status).toContainText(`${saved.totalTicks} ticks`);
  await page.locator("#replay").click();
  await expect(status).toHaveText("Replay complete.", { timeout: 30000 });
});

async function leaveWithoutPrompt(page: Page) {
  const prompts: string[] = [];
  page.on("dialog", async (dialog) => {
    prompts.push(dialog.type());
    await dialog.accept();
  });
  await page.getByRole("link", { name: "CPU" }).click();
  await expect(page.locator("h1")).toHaveText("Ink flow");
  expect(prompts).toEqual([]);
}

test("leaving protects active and unsaved motion until Save JSON", async ({
  page,
}) => {
  const record = page.locator("#record");
  const cpu = page.getByRole("link", { name: "CPU" });
  await page.getByRole("button", { name: "Resume" }).click();
  await record.click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  for (const active of [true, false]) {
    if (!active) await record.click();
    const [type] = await Promise.all([
      page.waitForEvent("dialog").then(async (dialog) => {
        await dialog.dismiss();
        return dialog.type();
      }),
      cpu.click({ noWaitAfter: true }),
    ]);
    expect(type).toBe("beforeunload");
    await expect(record).toHaveAttribute("aria-pressed", String(active));
  }
  const motion = validated(await download(page, "#save"));
  expect(motion.totalTicks).toBeGreaterThan(0);
  await leaveWithoutPrompt(page);
});

test("imported motion can be left without a prompt", async ({ page }) => {
  await load(page, clip(3, 128));
  await expect(page.locator("#save")).toBeVisible();
  await leaveWithoutPrompt(page);
});

test("saving motion or diagnostics keeps a pending import locked", async ({
  page,
}) => {
  await load(page, clip(3, 128));
  const status = page.locator("#session-status");
  await expect(status).toContainText("3 ticks");
  await page.locator("#clip-tools summary").click();
  await page.evaluate(() => {
    const read = File.prototype.text;
    File.prototype.text = async function () {
      await new Promise<void>((resolve) =>
        window.addEventListener("release-import", () => resolve(), {
          once: true,
        }),
      );
      return read.call(this);
    };
  });
  await load(page, clip(5, 128));
  const open = page.locator("#load");
  await expect(open).toBeDisabled();
  for (const selector of ["#save", "#diagnostics"]) {
    const json = await download(page, selector);
    expect((json.recording ?? json).totalTicks).toBe(3);
    await expect(open).toBeDisabled();
    await expect(page.locator("#record")).toBeDisabled();
  }
  await page.evaluate(() => window.dispatchEvent(new Event("release-import")));
  await expect(status).toContainText("5 ticks");
  await expect(open).toBeEnabled();
  await expect(page.locator("#record")).toBeEnabled();
});

test("failedReplacement keeps the unsaved motion, warning and import controls", async ({
  page,
}) => {
  const record = page.locator("#record"),
    status = page.locator("#session-status");
  await page.getByRole("button", { name: "Resume" }).click();
  await record.click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await record.click();
  const ticks = Number.parseInt(await status.innerText(), 10);
  expect(ticks).toBeGreaterThan(0);
  // File selection normally supplies a native File. Force a large size without a huge transfer.
  await page.locator("#motion-file").evaluate((element: HTMLInputElement) => {
    const file = new File(["{}"], "large.json");
    Object.defineProperty(file, "size", { value: 16 * 1024 * 1024 + 1 });
    const transfer = new DataTransfer();
    transfer.items.add(file);
    element.files = transfer.files;
    element.dispatchEvent(new Event("change"));
  });
  await expect(status).toContainText("16 MiB");
  await load(page, {
    revision: "r",
    device: {},
    recording: { ...clip(), totalTicks: 36001 },
  });
  await expect(status).toContainText("36000 ticks");
  await expect(page.locator("#load")).toBeEnabled();
  await expect(record).toBeEnabled();
  const [type] = await Promise.all([
    page.waitForEvent("dialog").then(async (dialog) => {
      await dialog.dismiss();
      return dialog.type();
    }),
    page.getByRole("link", { name: "CPU" }).click({ noWaitAfter: true }),
  ]);
  expect(type).toBe("beforeunload");
  expect(validated(await download(page, "#save")).totalTicks).toBe(ticks);
  await load(page, clip(3));
  await expect(status).toContainText("3 ticks");
});

test("liveMotionPreference keeps the recording and cancels only moving preview", async ({
  page,
}) => {
  const pause = page.locator("#pause"),
    record = page.locator("#record");
  await record.click();
  await expect(page.locator("#session-status")).toContainText("Resume");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(pause).toHaveText("Resume");
  await pause.click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d*/);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(pause).toHaveText("Resume");
  await expect(record).toHaveText("Stop recording");
  const before = await page.locator("#tick").innerText();
  await record.click();
  const saved = validated(await download(page, "#save"));
  expect(before).toBe(`Tick ${saved.totalTicks}`);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await load(page, clip(600));
  await page.locator("#replay").click();
  await expect(page.locator("#progress")).toContainText("/ 600 frames");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(page.locator("#session-status")).toHaveText("Cancelled.");
  await expect(page.locator("#replay")).toBeFocused();
  await expect(page.locator("#tick")).toHaveText(before);
});

for (const format of ["png", "webm"]) {
  test(`localFeaturePolicy preserves ${format} timing during reduced motion`, async ({
    page,
  }) => {
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await page.locator("#pause").click();
    await page.evaluate(() => {
      const times: number[] = [];
      const chunks: number[][] = [];
      const gate = new Promise<void>((resolve) =>
        Object.assign(window, { release: resolve }),
      );
      Object.assign(window, { times, chunks });
      if (window.VideoEncoder) {
        const encode = VideoEncoder.prototype.encode;
        VideoEncoder.prototype.encode = function (frame, options) {
          times.push(frame.timestamp);
          encode.call(this, frame, options);
        };
      }
      Object.defineProperty(window, "showSaveFilePicker", {
        value: async () => ({
          createWritable: async () => ({
            async write(data: Uint8Array | { data: Uint8Array }) {
              chunks.push(
                Array.from(data instanceof Uint8Array ? data : data.data),
              );
              document.body.dataset.writing = "yes";
              await gate;
            },
            async close() {
              document.body.dataset.closed = "yes";
            },
            async abort() {
              document.body.dataset.aborted = "yes";
            },
          }),
        }),
      });
    });
    await load(page, clip(4));
    await page.locator(`#${format}`).click();
    await expect(page.locator("body")).toHaveAttribute("data-writing", "yes");
    await page.emulateMedia({ reducedMotion: "reduce" });
    await expect(page.locator("#pause")).toHaveText("Resume");
    await page.evaluate(() => Reflect.get(window, "release")());
    await expect(page.locator("#session-status")).toHaveText(
      "Export complete.",
    );
    await expect(page.locator("body")).toHaveAttribute("data-closed", "yes");
    await expect(page.locator("#pause")).toHaveText("Resume");
    const times = [0, 16667, 33333, 50000];
    if (format === "webm") {
      expect(await page.evaluate(() => Reflect.get(window, "times"))).toEqual(
        times,
      );
    } else {
      const chunks: number[][] = await page.evaluate(() =>
        Reflect.get(window, "chunks"),
      );
      const archive = unzipSync(Uint8Array.from(chunks.flat()));
      const manifest = JSON.parse(
        new TextDecoder().decode(archive["timing.json"]),
      );
      expect(
        manifest.frames.map((frame: { timestamp: number }) => frame.timestamp),
      ).toEqual(times);
      expect(
        Object.keys(archive).filter((n) => n.endsWith(".png")),
      ).toHaveLength(4);
    }
  });
}

for (const rejectClose of [false, true]) {
  test(`contextLossDuringClose reports ${rejectClose ? "save error" : "success"}`, async ({
    page,
  }) => {
    await page.evaluate((fail) => {
      const state = document.body.dataset;
      Object.defineProperty(window, "showSaveFilePicker", {
        value: async () => ({
          createWritable: async () => ({
            async write() {},
            async close() {
              state.closes = String(Number(state.closes ?? 0) + 1);
              await new Promise<void>((resolve) =>
                window.addEventListener("settle-close", () => resolve(), {
                  once: true,
                }),
              );
              if (fail) throw new DOMException("Disk full", "AbortError");
            },
            async abort() {
              state.aborted = "true";
            },
          }),
        }),
      });
    }, rejectClose);
    await load(page, clip(4));
    await page.locator("#webm").click();
    const body = page.locator("body");
    await expect(body).toHaveAttribute("data-closes", "1");
    await page.locator("#screen canvas").dispatchEvent("webglcontextlost");
    await expect(page.locator("#cancel")).toBeDisabled();
    await page.keyboard.press("Escape");
    await expect(page.locator("#playback")).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new Event("settle-close")));
    await expect(page.locator("#session-status")).toContainText(
      rejectClose ? "Disk full" : "Export complete.",
    );
    await expect(body).not.toHaveAttribute("data-aborted", "true");
    await expect(body).toHaveAttribute("data-closes", "1");
    await expect(page.locator("#cancel")).toBeEnabled();
  });
}

// A real transactional stream must preserve its previous contents before commit.
test("context loss during a WebM write preserves the existing file", async ({
  page,
}) => {
  await page.evaluate(async () => {
    const root = await navigator.storage.getDirectory();
    const handle = await root.getFileHandle("existing.webm", { create: true });
    const first = await handle.createWritable();
    await first.write("previous export");
    await first.close();
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: async () => {
          const stream = await handle.createWritable();
          return {
            async write(chunk: FileSystemWriteChunkType) {
              await stream.write(chunk);
              document
                .querySelector("#screen canvas")
                ?.dispatchEvent(new Event("webglcontextlost"));
            },
            async close() {
              document.body.dataset.committed = "yes";
              await stream.close();
            },
            async abort() {
              await stream.abort();
              document.body.dataset.previous = await (
                await handle.getFile()
              ).text();
              await root.removeEntry("existing.webm");
            },
          };
        },
      }),
    });
  });
  await load(page, clip(5));
  await page.locator("#webm").click();
  await expect(page.locator("#session-status")).toContainText(
    "Export graphics lost",
  );
  await expect(page.locator("body")).toHaveAttribute(
    "data-previous",
    "previous export",
  );
  await expect(page.locator("body")).not.toHaveAttribute(
    "data-committed",
    "yes",
  );
});

test("preserveMotionOnLoss keeps a previous unsaved clip and rechecks support twice", async ({
  page,
}) => {
  await page.locator("#pause").click();
  await page.locator("#record").click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page.locator("#record").click();
  const previous = await page.locator("#session-status").innerText();
  await page.locator("#pause").click();
  await page.locator("#record").click();
  await expect(page.locator("#tick")).toHaveText("Tick 0");
  for (const cycle of [1, 2]) {
    await page
      .locator("figure canvas")
      .evaluate(async (canvas: HTMLCanvasElement) => {
        const ext = canvas
          .getContext("webgl2")
          ?.getExtension("WEBGL_lose_context");
        if (!ext) throw new Error("Missing context loss extension");
        const event = new Promise((resolve) =>
          canvas.addEventListener("webglcontextlost", resolve, { once: true }),
        );
        ext.loseContext();
        await event;
        Object.assign(window, { restore: () => ext.restoreContext() });
      });
    await expect(page.locator("#context-support")).toHaveAttribute(
      "data-state",
      "temporarily-unavailable",
    );
    await expect(page.locator("#record")).toBeDisabled();
    await expect(page.locator("#session-status")).toHaveText(previous);
    await expect(page.locator("#save")).toBeEnabled();
    await expect(page.getByRole("link", { name: "CPU" })).toBeVisible();
    expect(
      await page.evaluate(
        () =>
          !window.dispatchEvent(
            new Event("beforeunload", { cancelable: true }),
          ),
      ),
    ).toBe(true);
    await page.waitForTimeout(100);
    await page.evaluate(() => Reflect.get(window, "restore")());
    await expect(page.locator("#context-support")).toHaveAttribute(
      "data-state",
      "supported",
    );
    await expect(page.locator("#pause")).toHaveText("Resume");
    if (cycle === 1)
      await page.locator("#simulation").selectOption("grayscott");
  }
  expect(validated(await download(page, "#save")).mode).toBe("fluid");
});

test("a failed mode switch seals only completed ticks before automatic fallback", async ({
  page,
}) => {
  await page.locator("#performance summary").click();
  await page.locator("#simulation").selectOption("grayscott");
  await page.locator("#pause").click();
  await page.locator("#record").click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]\d+/);
  await page.evaluate(() => {
    const canvas = document.querySelector("canvas");
    const gl = canvas?.getContext("webgl2");
    if (!gl || !canvas) throw new Error("Missing GL");
    Object.defineProperty(gl, "createTransformFeedback", { value: () => null });
    // The live pointer handler queues this stroke first. Fail before the next tick.
    canvas.addEventListener(
      "pointerdown",
      () => {
        const menu = document.querySelector<HTMLSelectElement>("#simulation");
        if (!menu) throw new Error("Missing mode");
        menu.value = "physarum";
        menu.dispatchEvent(new Event("change"));
      },
      { once: true },
    );
  });
  await page.locator("figure canvas").click();
  await expect(page.locator("#simulation")).toHaveValue("fluid");
  await expect(page.locator("#record")).toHaveText("Record");
  const saved = validated(await download(page, "#save"));
  expect(saved.mode).toBe("grayscott");
  expect(saved.totalTicks).toBeGreaterThan(0);
  expect(
    saved.events.some(
      (e) => e.kind === "mode" || (e.kind === "control" && e.active),
    ),
  ).toBe(false);
});

test("vorticity slider announces calibrated strengths and saves the return to zero", async ({
  page,
}) => {
  const slider = page.getByRole("slider", { name: "Vorticity" });
  await expect(slider).toHaveValue("0");
  for (const value of [0.25, 0.5, 1, 2, 4]) {
    await slider.press("ArrowRight");
    await expect(slider).toHaveAttribute("aria-valuetext", String(value));
  }
  await page.locator("#record").click();
  await expect(slider).toHaveAttribute("aria-valuetext", "4");
  await slider.press("Home");
  await page.locator("#pause").click();
  await expect(page.locator("#tick")).toHaveText(/Tick [1-9]/);
  await page.locator("#record").click();
  const r = validated(await download(page, "#save"));
  expect(r.schemaVersion).toBe(6);
  expect(r.params).toMatchObject({ vorticityStrength: 4 });
  expect(r.events).toContainEqual(
    expect.objectContaining({ key: "vorticityStrength", value: 0 }),
  );
  await page.locator("#simulation").selectOption("grayscott");
  await expect(slider).toHaveCount(0);
});
