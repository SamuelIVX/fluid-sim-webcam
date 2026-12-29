// Exercise actual body accounting without downloading the phase 03 detector.

import { once } from "node:events";
import { createServer } from "node:http";
import { expect, type Request, test } from "@playwright/test";
import { measure, withinBudget } from "../assetBudget";

test("assetBudget counts worker fetches and repeat downloads at each boundary", async ({
  page,
}) => {
  const worker =
    'fetch("model").then(r=>r.arrayBuffer()).then(()=>postMessage("ready"))';
  const server = createServer((req, res) => {
    res.setHeader("Cache-Control", "no-store");
    switch (req.url) {
      case "/fluid-sim-webcam/":
        res.setHeader("Content-Type", "text/html");
        res.end("<title>Fixture</title>".padEnd(500 * 1024));
        break;
      case "/worker.js":
        res.setHeader("Content-Type", "text/javascript");
        res.end(worker);
        break;
      case "/model":
        res.end(Buffer.alloc(25 * 1024 * 1024 - worker.length - 1));
        break;
      case "/fluid-sim-webcam/assets/index-retry.js":
      case "/retry":
        res.end("x");
        break;
      default:
        res.writeHead(404).end("missing");
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string")
      throw new Error("Missing fixture port");
    const requests: Request[] = [];
    page.on("request", (req) => requests.push(req));
    await page.goto(`http://127.0.0.1:${address.port}/fluid-sim-webcam/`);
    const initial = await measure(requests.splice(0));
    await page.evaluate(() =>
      fetch("assets/index-retry.js").then((r) => r.text()),
    );
    const extra = await measure(requests.splice(0));
    expect(withinBudget([...initial, ...extra], [], true)).toBe(false);
    const ready = await page.evaluate(
      () =>
        new Promise<boolean>((resolve, reject) => {
          const w = new Worker("/worker.js");
          w.onmessage = (e) => {
            w.terminate();
            resolve(e.data === "ready");
          };
          w.onerror = () => reject(new Error("Worker failed"));
        }),
    );
    await page.evaluate(() => fetch("/retry").then((r) => r.text()));
    const deferred = await measure(requests.splice(0));
    expect(deferred).toHaveLength(3);
    expect(deferred.reduce((n, t) => n + t.bytes, 0)).toBe(25 * 1024 * 1024);
    expect(withinBudget(initial, deferred, ready)).toBe(true);
    await page.evaluate(() => fetch("/retry").then((r) => r.text()));
    const retry = await measure(requests.splice(0));
    expect(withinBudget(initial, [...deferred, ...retry], ready)).toBe(false);
    await page.evaluate(() =>
      fetch("assets/index-bad.css").then((r) => r.text()),
    );
    await expect(measure(requests)).rejects.toThrow("Failed response");
  } finally {
    server.close();
    server.closeAllConnections();
  }
});
