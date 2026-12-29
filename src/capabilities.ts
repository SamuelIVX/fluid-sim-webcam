// Shared availability decision for the startup message and parity prerequisite.
export type GraphicsStatus = "no-webgl2" | "no-float" | "available";

/** Classify the initial graphics checks. Actual render targets need a separate draw test. */
export function graphicsStatus(
  hasContext: boolean,
  hasFloat: boolean,
): GraphicsStatus {
  if (!hasContext) return "no-webgl2";
  return hasFloat ? "available" : "no-float";
}
