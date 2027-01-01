// Scan built pages, including transient dialogs and capability failures.
import AxeBuilder from "@axe-core/playwright";
import { expect, type Page, test } from "@playwright/test";
import { clip } from "../record/fixture";

test("accessibleStates covers both engines and recovery paths", async ({
  page,
}, info) => {
  test.setTimeout(60000);
  const scanned: string[] = [];
  async function scan(state: string) {
    const label = `${page.url()} ${state}`;
    await test.step(label, async () => {
      const result = await new AxeBuilder({ page }).analyze();
      expect(result.passes.length, label).toBeGreaterThan(0);
      const issues = [...result.violations, ...result.incomplete].map(
        ({ id, impact, nodes }) => ({
          id,
          impact,
          nodes: nodes.map((n) => n.target),
        }),
      );
      console.log(
        label,
        "violations",
        result.violations.map((r) => r.id),
        "manual review",
        result.incomplete.map((r) => r.id),
      );
      await info.attach(label, {
        body: JSON.stringify(issues),
        contentType: "application/json",
      });
      for (const { id, impact, nodes } of result.violations) {
        if (impact === "serious" || impact === "critical")
          expect
            .soft(
              nodes.map((n) => n.target),
              `${label} ${id} ${impact}`,
            )
            .toEqual([]);
      }
      scanned.push(state);
    });
  }
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("./");
  await expect(page.locator("#stir")).toBeVisible();
  await expect(page.getByRole("img", { name: /Use Stir/ })).toBeVisible();
  await scan("CPU");
  await page.addInitScript(() => {
    Object.defineProperty(navigator.mediaDevices, "getUserMedia", {
      value: async () => {
        throw new DOMException("Denied", "NotAllowedError");
      },
    });
    Object.defineProperty(window, "showSaveFilePicker", {
      configurable: true,
      value: undefined,
    });
  });
  await page.goto("./gpu.html");
  for (const mode of ["fluid", "grayscott", "physarum", "lsystem"]) {
    await page.locator("#simulation").selectOption(mode);
    await expect(page.locator("#simulation")).toHaveValue(mode);
    await expect(page.locator("#pause")).toBeEnabled();
    await expect(
      page.getByRole("img", { name: "Live simulation" }),
    ).toHaveAccessibleDescription(await page.locator("#guide").innerText());
    await scan(mode);
  }
  await page.locator("#camera").click();
  await expect(page.locator("#camera-status")).toContainText("denied");
  await scan("denied");
  await page.keyboard.press("Tab");
  await expect(page.locator("#session > summary")).toBeFocused();
  await page.locator("#session > summary").click();
  await page.setInputFiles("#motion-file", {
    name: "test.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(clip(1800))),
  });
  await expect(page.locator("#save")).toBeVisible();
  await page.locator("#support > summary").press("Enter");
  await expect(page.locator("#picker-support")).toContainText("Unavailable");
  await page.locator("#performance summary").press("Enter");
  await scan("expanded");
  await page.locator("#webm").click();
  await expect(page.locator("#session-status")).toContainText(
    "save motion JSON",
  );
  await scan("unsupported");
  await page.keyboard.press("Tab");
  await expect(page.locator("#png")).toBeFocused();
  await page.locator("#replay").click();
  await expect(page.locator("#cancel")).toBeFocused();
  await expect(
    page.getByRole("img", { name: "Recorded simulation" }),
  ).toBeVisible();
  await scan("preview");
  await page.keyboard.press("Escape");
  await expect(page.locator("#replay")).toBeFocused();
  await page.setInputFiles("#motion-file", {
    name: "short.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(clip(60))),
  });
  await expect(page.locator("#session-status")).toContainText("60 ticks");
  await page.evaluate(() => {
    Object.defineProperty(window, "showSaveFilePicker", {
      value: async () => ({
        createWritable: async () => ({
          write: () => new Promise(() => {}),
          abort: async () => {},
        }),
      }),
    });
  });
  await page.locator("#png").click();
  await expect(page.locator("#cancel")).toBeFocused();
  await scan("export");
  await page.keyboard.press("Escape");
  await expect(page.locator("#png")).toBeFocused();
  await page.addInitScript(() => {
    Object.defineProperty(WebGL2RenderingContext.prototype, "getExtension", {
      value: () => null,
    });
  });
  await page.reload();
  await expect(page.getByRole("button", { name: "Retry" })).toBeVisible();
  await scan("graphics");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "CPU" })).toBeFocused();
  expect(scanned).toEqual([
    "CPU",
    "fluid",
    "grayscott",
    "physarum",
    "lsystem",
    "denied",
    "expanded",
    "unsupported",
    "preview",
    "export",
    "graphics",
  ]);
});

async function tabTo(page: Page, selector: string, key = "Tab") {
  const target = page.locator(selector);
  for (let i = 0; i < 32; i++) {
    await page.keyboard.press(key);
    const focused = page.locator(":focus");
    await expect(focused).toHaveCSS("outline-style", "solid");
    await expect(focused).toBeInViewport();
    if (await target.evaluate((el) => el === document.activeElement)) return;
  }
  throw new Error(`Unreachable ${selector}`);
}
for (const width of [320, 640]) {
  test(`keyboardStudio at ${width} CSS pixels`, async ({ page }) => {
    await page.setViewportSize({ width, height: 500 });
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto("./");
    await tabTo(page, "#stir");
    await page.keyboard.press("Space");
    await expect(page.locator("#tick")).toHaveText("Tick 2");
    await tabTo(page, "nav a", "Shift+Tab");
    await page.keyboard.press("Enter");
    await expect(page.locator("h1")).toHaveText("Ink studio");
    await tabTo(page, "#pause");
    await page.keyboard.press("Space");
    await tabTo(page, "#simulation");
    await page.keyboard.press("g");
    await expect(page.locator("#simulation")).toHaveValue("grayscott");
    await tabTo(page, "#support > summary");
    await page.keyboard.press("Enter");
    await expect(page.locator("#context-support")).toBeVisible();
    await tabTo(page, "#session > summary", "Shift+Tab");
    await page.keyboard.press("Enter");
    await tabTo(page, "#record");
    await page.keyboard.press("Space");
    await expect(page.locator("#tick")).toHaveText(/Tick \d{3,}/, {
      timeout: 10000,
    });
    await page.keyboard.press("Enter");
    await expect(page.locator("#save")).toBeVisible();
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
    await tabTo(page, "#replay");
    await page.keyboard.press("Enter");
    await expect(page.locator("#cancel")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(page.locator("#replay")).toBeFocused();
  });
}

async function frozen(page: Page) {
  const tick = page.locator("#tick");
  const before = await tick.innerText();
  await page.evaluate(async () => {
    for (let i = 0; i < 4; i++) await new Promise(requestAnimationFrame);
  });
  await expect(tick).toHaveText(before);
}
for (const route of ["./", "./gpu.html"]) {
  test(`liveMotionPreference ${route}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(route);
    const pause = page.locator("#pause"),
      tick = page.locator("#tick");
    await expect(pause).toHaveText("Resume");
    await frozen(page);
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await frozen(page);
    await pause.click();
    await expect(tick).not.toHaveText("Tick 1");
    await page.evaluate(() => {
      Object.assign(window, {
        nextFrame: new Promise<string | null>((resolve) => {
          matchMedia("(prefers-reduced-motion: reduce)").addEventListener(
            "change",
            () =>
              requestAnimationFrame(() =>
                resolve(document.querySelector("#pause")?.textContent ?? null),
              ),
            { once: true },
          );
        }),
      });
    });
    await page.emulateMedia({ reducedMotion: "reduce" });
    expect(await page.evaluate(() => Reflect.get(window, "nextFrame"))).toBe(
      "Resume",
    );
    await expect(pause).toHaveText("Resume");
    await frozen(page);
    await pause.click();
    await pause.click();
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      await frozen(page);
    }
  });
}
