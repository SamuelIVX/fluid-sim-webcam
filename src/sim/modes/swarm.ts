// Distances are in live grid cells. Angles use degrees in both sliders and files.
import type { SimParamSpec, SimParams } from "../Simulation";

export const swarm = [
  {
    key: "count",
    label: "Agents",
    min: 1,
    max: 2000000,
    default: 1000000,
    step: 1,
    units: "scalar",
  },
  {
    key: "sensorAngle",
    label: "Sensor angle (°)",
    min: 0,
    max: 180,
    default: 22.5,
    step: 0.5,
    units: "scalar",
  },
  {
    key: "distance",
    label: "Sensor reach",
    min: 0,
    max: 64,
    default: 9,
    step: 0.5,
    units: "cells",
  },
  {
    key: "turnAngle",
    label: "Turn angle (°)",
    min: 0,
    max: 180,
    default: 45,
    step: 0.5,
    units: "scalar",
  },
  {
    key: "stepSize",
    label: "Step size",
    min: 0,
    max: 8,
    default: 1,
    step: 0.25,
    units: "cells",
  },
  {
    key: "deposit",
    label: "Deposit",
    min: 0,
    max: 2,
    default: 0.5,
    step: 0.01,
    units: "scalar",
  },
  {
    key: "diffuse",
    label: "Diffusion",
    min: 0,
    max: 1,
    default: 1,
    step: 0.01,
    units: "fraction",
  },
  {
    key: "decay",
    label: "Retention",
    min: 0,
    max: 1,
    default: 0.9,
    step: 0.01,
    units: "fraction",
  },
] as const satisfies readonly SimParamSpec[];
export type Swarm = Record<(typeof swarm)[number]["key"], number>;
export const swarmDefaults = Object.fromEntries(
  swarm.map((p) => [p.key, p.default]),
) as Swarm;
export function checkSwarm(
  params: SimParams,
  path = "Physarum",
  scaled = false,
): asserts params is Swarm {
  for (const { key, min, max, units } of swarm) {
    const value = params[key];
    if (
      typeof value !== "number" ||
      !Number.isFinite(value) ||
      value < min ||
      value > max * (scaled && units === "cells" ? 2048 : 1) ||
      (key === "count" && !Number.isInteger(value))
    )
      throw new RangeError(`Invalid ${path} parameter: ${key}`);
  }
}
