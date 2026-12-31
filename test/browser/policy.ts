// Attach before navigation so early fetches and worker startup are covered.
import { expect, type Page } from "@playwright/test";
export async function watchPolicy(page: Page) {
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  let origin: string;
  page.on("request", (r) => {
    origin ??= new URL(r.url()).origin;
    if (new URL(r.url()).origin !== origin) failures.push(r.url());
  });
  page.on("console", (message) => {
    if (message.text().startsWith("CSP violation "))
      failures.push(message.text());
  });
  await page.addInitScript(() => {
    document.addEventListener("securitypolicyviolation", (e) =>
      console.error(`CSP violation ${e.effectiveDirective} ${e.blockedURI}`),
    );
  });
  return () => expect(failures).toEqual([]);
}
