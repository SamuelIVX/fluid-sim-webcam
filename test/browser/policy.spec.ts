// A routed local fixture is safe even if the policy is removed.
import { expect, test } from "@playwright/test";
import { watchPolicy } from "./policy";

for (const route of ["./", "./gpu.html"]) {
  test(`policyBlocksProbe ${route}`, async ({ page }) => {
    const response = await page.goto(route);
    const target = new URL("/probe.js", page.url());
    target.port = target.port === "4174" ? "4175" : "4174";
    const probe = target.href;
    await page.route(probe, (r) =>
      r.fulfill({
        contentType: "text/javascript",
        body: "window.executed=true",
      }),
    );
    const html = await response?.text();
    expect(html).toMatch(
      /<head>\s*<meta charset="utf-8">\s*<meta http-equiv="Content-Security-Policy"/i,
    );
    const policy = await page
      .locator('meta[http-equiv="Content-Security-Policy"]')
      .getAttribute("content");
    for (const directive of [
      "default-src 'none'",
      "base-uri 'none'",
      "object-src 'none'",
      "script-src 'self'",
      "style-src 'self'",
      "img-src 'self'",
      "connect-src 'self'",
      "worker-src 'self'",
    ])
      expect(policy?.split(/;\s*/)).toContain(directive);
    const result = await page.evaluate(async (url) => {
      const blocked = new Promise<string>((resolve) =>
        document.addEventListener("securitypolicyviolation", (e) => {
          if (e.blockedURI === url) resolve(e.effectiveDirective);
        }),
      );
      const script = document.createElement("script");
      script.src = url;
      const loaded = new Promise<string>((resolve) => {
        script.onload = () => resolve("executed");
      });
      document.head.append(script);
      return [
        await Promise.race([blocked, loaded]),
        !!Reflect.get(window, "executed"),
      ];
    }, probe);
    expect(result).toEqual(["script-src-elem", false]);
  });
}

test("localFeaturePolicy switches production modes", async ({ page }) => {
  const check = await watchPolicy(page);
  await page.goto("./gpu.html");
  for (const mode of ["grayscott", "physarum", "lsystem", "fluid"]) {
    await page.locator("#simulation").selectOption(mode);
    await expect(page.locator("#pause")).toBeEnabled();
  }
  check();
});
