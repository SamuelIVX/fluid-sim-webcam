// Opt in with a local copy of the pinned MediaPipe two-hand fixture.
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { expect, test } from "@playwright/test";

const fixture = process.env.HAND_FIXTURE;
if (fixture && process.env.GPU_HARDWARE === "1") {
  for (const mode of ["worker", "main"] as const)
    test(`tracking comparison ${mode}`, async ({ page }) => {
      const data = await readFile(fixture);
      expect(createHash("sha256").update(data).digest("hex")).toBe(
        "4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f",
      );
      await page.goto("./");
      const result = await page.evaluate(
        async ({ source, mode }) =>
          (await import("./trackingBenchmark.ts" as string)).compare(
            source,
            mode,
          ),
        { source: `data:image/jpeg;base64,${data.toString("base64")}`, mode },
      );
      console.log(result);
      expect(result.two).toBeGreaterThan(0);
    });
}
