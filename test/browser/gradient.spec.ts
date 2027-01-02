// Exercise the built studio without a camera or a live animation clock.

import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";
import { palette, palettes, writePreset } from "../../src/app/gradient";
import { deserialize } from "../../src/record/serialize";

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./gpu.html");
  await expect(page.locator("#pause")).toHaveText("Resume");
  await page.locator("#scheme").focus();
  await page.keyboard.press("g");
  await expect(page.locator("#gradient")).toBeVisible();
  await expect(page.locator("#palette")).toHaveValue("Aurora");
});
for (const zoom of [1, 2]) {
  test(`paletteKeyboard at 320 CSS pixels, zoom ${zoom}`, async ({ page }) => {
    await page.setViewportSize({ width: 320 * zoom, height: 700 });
    await page.evaluate((z) => {
      document.body.style.zoom = String(z);
    }, zoom);
    const select = page.locator("#palette");
    const hex = page.getByLabel("Hex color of stop 2");
    const pos = page.getByLabel("Position of stop 2");
    await page.keyboard.press("Tab");
    await page.keyboard.press("Tab");
    await expect(select).toBeFocused();
    for (const [name, colors] of Object.entries(palettes)) {
      await select.blur();
      await select.pressSequentially(name.toLowerCase());
      await expect(select).toHaveValue(name);
      await expect(hex).toHaveValue(colors[1] as string);
    }
    await expect(page.getByLabel("Position of stop 1")).toHaveAttribute(
      "readonly",
      "",
    );
    await pos.fill("0");
    await pos.press("Tab");
    await expect(hex).toBeFocused();
    await expect(pos).toHaveValue("0.5");
    await expect(page.locator("#gradient-status")).toContainText("Position");
    await pos.fill("0.35");
    await pos.press("Tab");
    await expect(pos).toHaveValue("0.35");
    await hex.fill("#ff0000");
    await expect(page.locator("#ramp")).toHaveCSS(
      "background-image",
      /255, 0, 0.*35%/,
    );
    await hex.press("Tab");
    await expect(hex).toHaveValue("#FF0000");
    await hex.fill("#bad");
    await hex.press("Tab");
    await expect(hex).toHaveValue("#FF0000");
    await page.getByRole("button", { name: "Remove stop 2" }).press("Enter");
    await expect(page.locator(".stop")).toHaveCount(2);
    await expect(hex).toBeFocused();
    const add = page.locator("#add-stop");
    for (let i = 2; i < 8; i++) await add.press("Enter");
    await expect(page.locator(".stop")).toHaveCount(8);
    await expect(add).toBeDisabled();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    ).toBe(true);
    await expect(select).toHaveValue("Emerald");
    await page.locator("#reset-stops").press("Enter");
    await expect(hex).toHaveValue("#18BE80");
    await page.locator("#scheme").press("s");
    await expect(page.locator("#gradient")).toBeHidden();
  });
}
test("presetAtomicity keeps invalid files local and preserves paused pixels", async ({
  page,
}) => {
  const canvas = page.locator("canvas").first();
  const before = await canvas.screenshot();
  const requests: string[] = [];
  page.on("request", (r) => requests.push(r.url()));
  const json = writePreset(palette("Ocean"));
  const load = (data: string) =>
    page.locator("#preset-file").setInputFiles({
      name: "ink.json",
      mimeType: "application/json",
      buffer: Buffer.from(data),
    });
  await load(json);
  const status = page.locator("#gradient-status");
  await expect(status).toHaveText("Preset imported.");
  for (const data of [
    "{}",
    json + " ".repeat(4096),
    json.replace("0.5", "0"),
  ]) {
    await load(data);
    await expect(status).toContainText("Cannot import");
    await expect(page.getByLabel("Hex color of stop 2")).toHaveValue("#159DDB");
  }
  expect(requests).toEqual([]);
  const download = page.waitForEvent("download");
  await page.locator("#export-preset").press("Enter");
  expect(await readFile(await (await download).path(), "utf8")).toBe(json);
  await page.locator("#reset-stops").press("Enter");
  await expect(page.locator("#palette")).toHaveValue("Aurora");
  await expect(page.getByLabel("Hex color of stop 2")).toHaveValue("#39EDB0");
  expect(await canvas.screenshot()).toEqual(before);
});

test("gradientReplay captures initial ink, mode entry and only committed edits", async ({
  page,
}) => {
  await page.locator("#session > summary").click();
  await page.locator("#record").click();
  const mode = page.locator("#simulation");
  await mode.selectOption("grayscott");
  await expect(page.locator("#gradient")).toBeHidden();
  await mode.selectOption("fluid");
  const pos = page.getByLabel("Position of stop 2");
  await pos.fill("1");
  await pos.press("Tab");
  await page.locator("#palette").selectOption("Ocean");
  await page.locator("#palette").selectOption("Lava");
  await page.locator("#pause").click();
  const tick = page.locator("#tick");
  await expect(tick).toHaveText(/Tick [1-9]/);
  await page.locator("#scheme").selectOption("fixed");
  await expect(tick).not.toHaveText(await tick.innerText());
  await page.locator("#record").click();
  const download = page.waitForEvent("download");
  await page.locator("#save").click();
  const clip = deserialize(
    await readFile(await (await download).path(), "utf8"),
  );
  expect(clip.schemaVersion).toBe(5);
  expect(clip.params).toMatchObject({ colorScheme: palette("Aurora") });
  expect(
    clip.events.find((e) => e.kind === "mode" && e.mode === "fluid"),
  ).toMatchObject({ params: { colorScheme: palette("Aurora") } });
  expect(
    clip.events.filter((e) => e.kind === "setting" && e.key === "colorScheme"),
  ).toMatchObject([{ value: palette("Lava") }, { value: "fixed" }]);
});

test("preset imports ignore stale completions and intervening edits", async ({
  page,
}) => {
  await page.evaluate(() => {
    const pending = new Map<string, () => void>();
    File.prototype.text = function () {
      return new Promise((resolve) =>
        pending.set(this.name, () => resolve(this.name)),
      );
    };
    Object.assign(window, { finish: (name: string) => pending.get(name)?.() });
  });
  const load = (name: string) =>
    page.locator("#preset-file").setInputFiles({
      name,
      mimeType: "application/json",
      buffer: Buffer.from("{}"),
    });
  const finish = (name: string) =>
    page.evaluate((n) => Reflect.get(window, "finish")(n), name);
  const first = writePreset(palette("Ocean")),
    last = writePreset(palette("Lava"));
  const hex = page.getByLabel("Hex color of stop 2");
  await load(first);
  await load(last);
  await finish(first);
  await expect(hex).toHaveValue("#39EDB0");
  await finish(last);
  await expect(hex).toHaveValue("#FF5427");
  await load("invalid");
  await load(first);
  await finish(first);
  await finish("invalid");
  await expect(page.locator("#gradient-status")).toHaveText("Preset imported.");
  await load(last);
  await hex.fill("#112233");
  await hex.press("Tab");
  await finish(last);
  await expect(hex).toHaveValue("#112233");
});
