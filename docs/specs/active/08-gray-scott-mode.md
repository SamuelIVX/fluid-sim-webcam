# Spec: Gray–Scott reaction–diffusion

## Objective

Grow chemical patterns from hand-seeded regions. Exercise the shared mode contract with a second grid solver.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/sim/modes/`
- Modifies (creates):
  - `src/sim/modes/GrayScottSimulation.ts` — `Simulation` implementation
  - `src/gpu/shaders/grayscott.glsl` — the reaction–diffusion update fragment
  - `src/gpu/shaders/grayscottDisplay.glsl` — chemical field → color
  - `src/gpu/shaders/grayscottCheck.glsl` — report invalid updates before display
  - `src/sim/modes/chemistry.ts` — slider limits, presets and validation
  - `gpu.html`, `src/gpuDemo.ts`, `src/style.css` — studio controls
  - `src/app/FluidApp.ts` and `src/record/` — record and replay chemical settings and mode switches
  - `test/sim/modes/grayScott.test.ts`, GPU, recording and browser fixtures
  - registers `"grayscott"` in `src/sim/registry.ts` (append-only registration entry)
- Off-limits:
  - `src/sim/Simulation.ts`, `ModeHost.ts`, `registry.ts` core — owned by `07`; only append a
    registration call, do not alter the interface or host.
  - `src/sim/modes/PhysarumSimulation.ts`, `LSystemSimulation.ts` — owned by `09`/`10`.
  - `src/gpu/GpuFluidSolver.ts` and fluid shaders — owned by `02`/`05`; this mode reuses only the
    generic `Fbo`/`DoubleFbo`/quad-blit helpers from `src/gpu/gl.ts`.

## Non-Goals

- No fluid coupling (Gray–Scott needs no pressure/projection step).
- No Physarum or L-system behavior.
- No parameter-preset gallery beyond a small curated `(F, k)` set (extension).

## Invariants

Both chemical channels read the same previous state. Only active samples seed V.

## Requirements

1. WHEN the mode initializes, THE SYSTEM SHALL seed the two channels.
2. WHEN a substep runs, THE SYSTEM SHALL solve both equations simultaneously.
3. WHEN a hand moves, THE SYSTEM SHALL seed the local V field.
4. WHEN feed or kill changes, THE SYSTEM SHALL apply the new values immediately.
5. WHEN the mode renders, THE SYSTEM SHALL map V through a bilinear color ramp.
6. WHEN a default preset evolves, THE SYSTEM SHALL keep raw updates finite and bounded.
7. WHEN the mode switches, THE SYSTEM SHALL reuse host services and free owned resources.
8. WHEN an ordered pointer stroke reaches the mode, THE SYSTEM SHALL seed V directly from each active control.

## Failure Modes & Edge Cases

1. WHEN coefficients are nonfinite or outside the supported range, THE SYSTEM SHALL reject the edit.
2. WHEN an update escapes the allowed interval, THE SYSTEM SHALL stop the mode and report the offending tick.

## Acceptance Criteria

- **R1** — Only the center patch has nonzero V.
- **R2** — One step matches the README chemical reference.
- **R3** — An active point raises V locally and inactive input leaves the control fixture unchanged.
- **R4** — Two shipped presets produce distinct V histograms from the same initial patch after 10000 steps.
- **R5** — Center and background samples differ after seeding.
- **R6** — All raw values remain in [0,1.5] through 10000 steps before display clamping.
- **R7** — Switch and replay pass the 07 lifecycle checks with zero leftover textures, programs or framebuffers.
- **R8** — Three active controls in one tick create three seed contributions without pose or dye settings.
- **F1** — Negative diffusion leaves the old value active.
- **F2** — A deliberately unstable fixture fails before display clamping.

## Design

Store U,V in alternating RG16F textures. Initialize (1,0) outside a small central (0.5,0.25) patch. Let L be the four-neighbor sum minus four times center, copying edge values. Compute ΔU=Du·L(U)−UV²+F(1−U) and ΔV=Dv·L(V)+UV²−(F+k)V. Advance both channels together by explicit Euler. Start with four chemical steps of 0.25 per host tick, Du=0.16, Dv=0.08, F=0.037 and k=0.060. Inject a Gaussian V pulse once per active sample before substeps with radius 0.01N and bounded peak. Expose diffusion rates, feed, kill and radius. Register grayscott and reuse the shared display helpers.

Read gridPos from ordered controls and ignore landmarks. Ticks without new active samples add no seeds.

## Current State

- [verified] The M4 guard caught tick 3 before presentation across both grids and input states. Retain per-tick inspection. See the [hardware study](../../evidence/hardware/README.md).
- [verified] Coral (0.037, 0.060) and Cells (0.030, 0.062) stayed within bounds over 10,000 substeps on a 64² grid. The lowest V bin [0, 1/32) contained 584 and 1,716 cells on SwiftShader and 568 and 1,720 on Apple M4.
- [verified] A synthetic hand recording switched from Fluid to Gray–Scott and back. All four replay frames matched live output on SwiftShader. Both runs released all tracked GPU resources.
- Fluid-only files use schema 1. Gray–Scott requires at least schema 2. Mixed clips use the highest required version. Each tick reads back one flag per 8×8 tile synchronously so an unstable update can stop before display.
- [unverified] Physical webcam input and performance on a second desktop GPU.

## Tests

- `initializeChemistry` (R1)
- `chemicalParity` (R2)
- `seedV` (R3)
- `patternRegimes` (R4)
- `chemicalDisplay` (R5)
- `chemicalStability` (R6)
- `chemicalLifecycle` (R7)
- `chemicalPointer` (R8)
- `invalidRate` (F1)
- `unstableStep` (F2)

Mutants to kill — flip the reaction sign, read updated U for V, hide instability by clamping, seed repeatedly from a cached point.

## Constraints

- Dependencies: [07-simulation-mode-interface.md](07-simulation-mode-interface.md)
- Backward compatibility: Use 07 interfaces unchanged and replay hand position and parameter edits through 06.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- John Pearson, "Complex Patterns in a Simple System" (Science, 1993) — the Gray–Scott `(F, k)`
  parameter map (which values give spots / stripes / mazes).
- Karl Sims, "Reaction-Diffusion Tutorial" — accessible visual Gray–Scott walkthrough with the
  update equations and parameter intuition.
