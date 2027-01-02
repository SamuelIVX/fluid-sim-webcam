// A mode owns its resources from init through dispose, including partial initialization.

import type { Gradient } from "../app/gradient";
import type { GridConfig } from "../gpu/GpuFluidSolver";
import type { Fbo } from "../gpu/gl";
import type { ControlSample } from "../tracking/InputPipeline";

export type { GridConfig };

export interface SimParamSpec {
  key: string;
  label: string;
  min: number;
  max: number;
  step: number;
  default: number;
  units: "fraction" | "cells" | "scalar";
}
export type SimParams = Readonly<
  Record<string, number | string | readonly number[] | Gradient>
>;
export interface SimInput {
  controls: readonly ControlSample[];
  latest: ControlSample | null;
  landmarks?: ControlSample["landmarks"];
  params: SimParams;
}
export interface Simulation {
  readonly id: string;
  readonly paramSpec: readonly SimParamSpec[];
  init(gl: WebGL2RenderingContext, grid: GridConfig, seed: number): void;
  intro?(): void;
  /** Reject a live segment before accepting it into the recording. */
  validateControl?(
    previous: ControlSample,
    next: ControlSample,
    params: SimParams,
  ): void;
  step(dt: number, input: SimInput): void;
  render(target: Fbo | null): void;
  resize(grid: GridConfig): void;
  dispose(): void;
}
