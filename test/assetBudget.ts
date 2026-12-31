// Count encoded HTTP response bodies for each request, including worker requests and retries.
import type { Request } from "@playwright/test";

export type Transfer = { kind: "shell" | "tracking"; bytes: number };

/** Fail closed if the detector never becomes ready or a body size is unavailable. */
export function withinBudget(
  initial: Transfer[],
  deferred: Transfer[],
  ready: boolean,
): boolean {
  const sum = (items: Transfer[]) =>
    items.reduce((n, item) => n + item.bytes, 0);
  return (
    ready &&
    initial.every((item) => item.kind === "shell") &&
    [...initial, ...deferred].every(
      (item) => Number.isSafeInteger(item.bytes) && item.bytes > 0,
    ) &&
    sum(initial) <= 500 * 1024 &&
    sum(deferred) <= 25 * 1024 * 1024
  );
}

/** Measure completed responses and reject missing or unsuccessful resources. */
export async function measure(
  requests: Request[],
  timing?: { name: string; encodedBodySize: number }[],
): Promise<Transfer[]> {
  const sizes = timing?.slice();
  return Promise.all(
    requests.map(async (request) => {
      const index = sizes?.findIndex((e) => e.name === request.url()) ?? -1;
      const entry = index >= 0 ? sizes?.splice(index, 1)[0] : undefined;
      const response = await request.response();
      if (response?.status() !== 200 || (await response.finished()))
        throw new Error(`Failed response for ${request.url()}`);
      return {
        kind: /^\/fluid-sim-webcam\/(gpu\.html|swirl\.svg|assets\/(?:index|params|trackingPanel|gpu)-[\w-]+\.(css|js))?$/.test(
          new URL(request.url()).pathname,
        )
          ? "shell"
          : "tracking",
        // Chromium may report zero body bytes for a worker bootstrap.
        bytes: Number(
          response.headers()["content-length"] ??
            ((await request.sizes()).responseBodySize ||
              entry?.encodedBodySize),
        ),
      };
    }),
  );
}
