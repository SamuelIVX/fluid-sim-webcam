// Slider limits also govern imported recordings and direct simulation calls.
import type { SimParamSpec, SimParams } from "../Simulation";

export const chemistry = [
  {
    key: "du",
    label: "Diffusion U",
    min: 0,
    max: 0.25,
    step: 0.01,
    default: 0.16,
    units: "scalar",
  },
  {
    key: "dv",
    label: "Diffusion V",
    min: 0,
    max: 0.25,
    step: 0.01,
    default: 0.08,
    units: "scalar",
  },
  {
    key: "feed",
    label: "Feed",
    min: 0,
    max: 0.1,
    step: 0.001,
    default: 0.037,
    units: "scalar",
  },
  {
    key: "kill",
    label: "Kill",
    min: 0,
    max: 0.1,
    step: 0.001,
    default: 0.06,
    units: "scalar",
  },
  {
    key: "radiusFrac",
    label: "Radius",
    min: 0.002,
    max: 0.08,
    step: 0.001,
    default: 0.01,
    units: "fraction",
  },
] as const satisfies readonly SimParamSpec[];
export type Chemistry = Record<(typeof chemistry)[number]["key"], number>;
export const chemicalDefaults = Object.fromEntries(
  chemistry.map((p) => [p.key, p.default]),
) as Chemistry;
export const presets = [
  { name: "Coral", feed: chemicalDefaults.feed, kill: chemicalDefaults.kill },
  { name: "Cells", feed: 0.03, kill: 0.062 },
] as const;

export function checkChemistry(
  params: SimParams,
  path = "Gray–Scott",
): asserts params is Chemistry {
  for (const { key, min, max } of chemistry) {
    const value = params[key];
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < min ||
      value > max
    )
      throw new RangeError(`Invalid ${path} parameter: ${key}`);
  }
}
