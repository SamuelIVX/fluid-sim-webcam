# Spec: Physarum trail networks

## Objective

Steer a swarm through its evolving trail field. Use WebGL2 transform feedback for agent motion.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/sim/modes/`
- Modifies (creates):
  - `src/sim/modes/PhysarumSimulation.ts` — `Simulation` implementation
  - `src/gpu/shaders/physarumAgents.vert` — agent sense→steer→move (transform feedback)
  - `src/gpu/shaders/physarumTrail.glsl` — trail diffuse + decay
  - `src/gpu/shaders/physarumDeposit.glsl` — agent deposit into trail
  - `src/gpu/programs.ts` — share the existing compiler and register feedback before linking
  - `src/gpu/shaders/physarumDisplay.glsl` and `src/sim/modes/swarm.ts` — trail color and settings
  - Studio controls, recording and export wiring in `gpu.html`, `src/gpuDemo.ts`, `src/style.css`, `src/app/FluidApp.ts` and `src/record/`
  - `test/sim/modes/physarum.test.ts`, GPU and studio fixtures, hardware launch options
  - appends `"physarum"` registration in `src/sim/registry.ts`
- Off-limits:
  - `src/sim/Simulation.ts`, `ModeHost.ts`, `registry.ts` core — owned by `07`; append-only
    registration.
  - `src/sim/modes/GrayScottSimulation.ts`, `LSystemSimulation.ts` — owned by `08`/`10`.
  - `src/gpu/GpuFluidSolver.ts`, fluid shaders — owned by `02`/`05`; reuse only `gl.ts` helpers.

## Non-Goals

- No fluid/Gray–Scott coupling.
- No WebGPU compute path in v1 (noted as a stretch; the WebGL2 transform-feedback path is the
  baseline).
- No 3D agents.

## Invariants

Each agent reads the same prior trail. Seeded choices are repeatable within one backend.

## Requirements

1. WHEN the mode starts, THE SYSTEM SHALL allocate the selected swarm and trail.
2. WHEN an agent senses, THE SYSTEM SHALL steer, advance and wrap.
3. WHEN agents deposit, THE SYSTEM SHALL sum overlapping contributions before diffusion.
4. WHEN the trail updates, THE SYSTEM SHALL diffuse and decay once.
5. WHEN a hand enters, THE SYSTEM SHALL bias steering on active samples.
6. WHEN settings change, THE SYSTEM SHALL apply valid values at the next tick.
7. WHEN the full swarm runs, THE SYSTEM SHALL sustain 30 fps at 512².
8. WHEN the host switches, THE SYSTEM SHALL keep capture and export intact and dispose buffers.
9. WHEN an active pointer replaces camera input, THE SYSTEM SHALL derive steering from the latest active grid position.

## Failure Modes & Edge Cases

1. WHEN R32F rendering or additive blending fails its capability probe, THE SYSTEM SHALL disable this mode with a reason.
2. WHEN a count exceeds the allocation budget, THE SYSTEM SHALL reject the requested count.

## Acceptance Criteria

- **R1** — Default count is 1000000 with two position-heading buffers, two trail textures and one count target.
- **R2** — Single-agent fixtures satisfy the README reference at both seams and on ties.
- **R3** — Two coincident agents add 1 to a zero trail at default deposit. On a zero trail, 2049 coincident agents yield 1024.5 before diffusion, and 2000000 yield 1000000.
- **R4** — An isolated unit impulse spreads and retains total 0.9 within 0.002 away from edges.
- **R5** — A symmetric swarm shifts toward the point compared with an inactive seeded run.
- **R6** — Each slider changes its named value and recorded playback restores it.
- **R7** — Median completed frame time over 300 frames is ≤33.33 ms at one million agents on the README desktop reference.
- **R8** — 07 lifecycle checks include transform feedback objects, count target disposal and seeded replay.
- **R9** — Equivalent pointer and fingertip positions produce identical steering for a fixed seed.
- **F1** — Other modes remain selectable.
- **F2** — No silent reduction qualifies for the full benchmark.

## Design

Register physarum. Store position and heading in alternating vertex buffers. Compare forward and ±22.5° sensors at nine cells. Turn 45° toward the strongest side, keep heading on a center tie and use seed, tick and agent index for symmetric side ties. Advance one cell and wrap both axes. Bias steering toward the active fingertip. Limit count to 2000000. Clear a separate R32F count target each tick and blend one unit per agent at its new position. Probe the actual additive operation before enabling the mode. Read prior trail and counts in the blur shader, evaluating prior + count·deposit (default 0.5) for each neighbor. Use R32F for both trail textures as well. Only the integer counts require exact accumulation. Blur into the alternate texture with a normalized 3×3 box, mix by diffuse and multiply by decay (default 0.9), then swap. Expose count, sensor angle and distance, turn angle, step size, deposit, diffuse and decay. Report any explicitly selected reduced count.

Require EXT_color_buffer_float and EXT_float_blend plus a successful R32F additive draw and readback. Disable only this mode on failure. Use the README desktop reference for R7. Inactivity removes the steering bias.

Movement and deposit share a point draw. Transform feedback captures the moved position and heading while rasterization adds one to that cell. The two buffers initially hold one million agents each. Growing beyond capacity copies the active prefix, and new IDs start from a seeded hash. Reducing the count retains the allocated buffers. Physarum requires schema 3 unless the clip also contains L-system, which requires schema 4.

## Current State

- [verified] One million agents measured 8.6 ms median on the M4. Radeon R7 remains open. See the [hardware study](../../evidence/hardware/README.md).
- [verified] SwiftShader and Apple M4 Metal passed steering and wrap checks on a 16² grid, the impulse mass test, and exact coincident deposits at 2, 2,049 and 2,000,000 agents.
- [verified] A Fluid → Physarum → Fluid recording with synthetic hand input and parameter edits matched pixel-for-pixel on replay. No tracked targets, programs, buffers, vertex arrays or transform feedback objects remained.
- [verified] On the README laptop, two runs of one million agents at 512² produced medians of 4.7 and 3.5 ms and p95 values of 8.0 and 4.9 ms. Each run included 30 warmup frames and 300 measured updates with display and synchronous pixel readback.
- [unverified] R7 remains open on the reference desktop. Physical webcam input was not tested for this mode.

## Tests

- `allocateAgents` (R1)
- `steerAndWrap` (R2)
- `addDeposits` (R3)
- `trailMass` (R4)
- `handBias` (R5)
- `agentSettings` (R6)
- `swarmBudget` (R7)
- `agentLifecycle` (R8)
- `pointerSteering` (R9)
- `blendUnsupported` (F1)
- `countBudget` (F2)

Mutants to kill — overwrite concurrent deposits, reverse turns, remove wrapping, decay twice, accumulate weighted deposits instead of unit counts.

## Constraints

- Dependencies: [07-simulation-mode-interface.md](07-simulation-mode-interface.md)
- Backward compatibility: Use 07 unchanged and scale distance and step size in cell units during 06 replay.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Jeff Jones, "Characteristics of Pattern Formation and Evolution in Approximations of Physarum
  Transport Networks" (2010) — the agent sense/deposit/follow model every Physarum demo derives
  from.
- Mark Harris, *GPU Gems* ch. 38 — the ping-pong trail-texture (diffuse+decay) machinery reused
  here for the pheromone field.
