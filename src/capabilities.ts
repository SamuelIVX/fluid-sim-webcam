// Shared availability decision for the startup message and parity prerequisite.
// Only explicit hardware failures may trigger a live mode substitution.
export class GraphicsUnavailable extends Error {}

export type GraphicsStatus = "no-webgl2" | "no-float" | "available";

/** Classify the initial graphics checks. Actual render targets need a separate draw test. */
export function graphicsStatus(
  hasContext: boolean,
  hasFloat: boolean,
): GraphicsStatus {
  if (!hasContext) return "no-webgl2";
  return hasFloat ? "available" : "no-float";
}

/** Null means not checked yet. Undefined means a temporary interruption. */
export function capability(
  available: boolean | null | undefined,
  reason: string,
) {
  const state =
    available === null
      ? "unchecked"
      : available === undefined
        ? "temporarily-unavailable"
        : available
          ? "supported"
          : "unsupported";
  return { state, reason } as const;
}

export function exportLimit(textureLimit: number) {
  return Math.min(textureLimit, 2048);
}

/** Registry order is the live fallback order. Replay must use its recorded mode. */
export function candidates(
  requested: string,
  ids: readonly string[],
  failed: ReadonlyMap<string, string>,
) {
  return [...new Set([requested, ...ids])].filter(
    (id) => ids.includes(id) && !failed.has(id),
  );
}
