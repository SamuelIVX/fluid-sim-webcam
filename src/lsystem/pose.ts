// Shared slider and recording bounds. Spread is a fraction of the simulation grid.
import type { SimInput, SimParamSpec, SimParams } from "../sim/Simulation";
import { fitDepth } from "./grammar";
export const bounds = [
  {
    key: "minSpread",
    label: "Min spread",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.03,
    units: "fraction",
  },
  {
    key: "maxSpread",
    label: "Max spread",
    min: 0,
    max: 1,
    step: 0.01,
    default: 0.4,
    units: "fraction",
  },
  {
    key: "minAngle",
    label: "Min angle (°)",
    min: 0,
    max: 90,
    step: 1,
    default: 20,
    units: "scalar",
  },
  {
    key: "maxAngle",
    label: "Max angle (°)",
    min: 0,
    max: 90,
    step: 1,
    default: 45,
    units: "scalar",
  },
  {
    key: "minDepth",
    label: "Min depth",
    min: 1,
    max: 8,
    step: 1,
    default: 2,
    units: "scalar",
  },
  {
    key: "maxDepth",
    label: "Max depth",
    min: 1,
    max: 9,
    step: 1,
    default: 6,
    units: "scalar",
  },
] as const satisfies readonly SimParamSpec[];
export type Plant = Record<(typeof bounds)[number]["key"], number>;
export const plantDefaults = Object.fromEntries(
  bounds.map((p) => [p.key, p.default]),
) as Plant;
export function checkPlant(p: SimParams, path = "Plant"): asserts p is Plant {
  for (const { key, min, max } of bounds) {
    const v = p[key];
    if (
      typeof v !== "number" ||
      !Number.isFinite(v) ||
      v < min ||
      v > max ||
      (key.endsWith("Depth") && !Number.isInteger(v))
    )
      throw new RangeError(`Invalid ${path} parameter: ${key}`);
  }
  for (const suffix of ["Spread", "Angle", "Depth"] as const) {
    if (Number(p[`min${suffix}`]) >= Number(p[`max${suffix}`]))
      throw new RangeError(`${path} min${suffix} must be below max${suffix}`);
  }
}
const clamp = (x: number) => Math.min(1, Math.max(0, x));
export interface Pose {
  angle: number;
  depth: number;
}
export function pose(input: SimInput, n: number, previous?: Pose): Pose {
  const { params: p, controls, latest } = input;
  checkPlant(p);
  let angle = previous?.angle ?? p.minAngle,
    depth = previous?.depth ?? p.minDepth;
  // Preserve a gesture even if release or pointer takeover occurs in the same tick.
  for (const sample of controls.length ? controls : [latest]) {
    if (!sample?.active) continue;
    const marks = sample.landmarks;
    if (marks?.length === 21) {
      const a = marks[4],
        b = marks[8];
      if (a && b) {
        const spread = Math.hypot(a.x - b.x, a.y - b.y) / n;
        angle =
          p.minAngle +
          (p.maxAngle - p.minAngle) *
            clamp((spread - p.minSpread) / (p.maxSpread - p.minSpread));
      }
    }
    depth = Math.round(
      p.minDepth + (p.maxDepth - p.minDepth) * clamp(sample.gridPos.y / n),
    );
  }
  return {
    angle: Math.min(p.maxAngle, Math.max(p.minAngle, angle)),
    depth: fitDepth(
      Math.min(p.maxDepth, Math.max(p.minDepth, depth)),
      p.minDepth,
    ),
  };
}
