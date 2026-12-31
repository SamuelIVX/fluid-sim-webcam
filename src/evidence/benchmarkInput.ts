// Precompute normalized inputs and backend addresses before the timed loop.
import type { Splat } from "../gpu/steps";
export const inputSource = {
  kind: "seeded-impulse-stream",
  version: 1,
  seed: 17,
} as const;
export const grids = [64, 128, 256, 512, 1024] as const;
export const patterns = [
  "seeded-impulse-stream",
  "rest",
  "center",
  "circle",
  "swipes",
] as const;
export type Pattern = (typeof patterns)[number];

export function benchmarkInput(n: number, kind: Pattern = inputSource.kind) {
  const seed = inputSource.seed;
  return Array.from({ length: 360 }, (_, tick) => {
    let x = (((seed + 7 * tick) % 64) + 0.5) / 64;
    let y = (((seed + 11 * tick) % 64) + 0.5) / 64;
    if (kind === "center") x = y = 0.5;
    if (kind === "circle") {
      const angle = ((tick + seed) * Math.PI) / 60;
      x = 0.5 + 0.32 * Math.cos(angle);
      y = 0.5 + 0.32 * Math.sin(angle);
    }
    if (kind === "swipes") {
      const phase = (tick + seed) % 24;
      x = (Math.min(phase, 24 - phase) + 0.5) / 13;
      y = phase < 12 ? 0.35 : 0.65;
    }
    const gridX = Math.floor(n * x),
      gridY = Math.floor(n * y);
    const active = kind !== "rest" && (kind !== "center" || tick === 0);
    const splats: Splat[] = active
      ? [
          {
            gridX,
            gridY,
            dx: n / 128,
            dy: n / 256,
            radius: 0.05,
            color: [1, 0, 0],
          },
        ]
      : [];
    return {
      tick,
      warmup: tick < 60,
      x,
      y,
      cpuIndex: (gridY + 1) * (n + 2) + gridX + 1,
      splats,
    };
  });
}
export type EventInput = ReturnType<typeof benchmarkInput>[number];
