# Spec: L-system branching art

## Objective

Generate a branching plant from a deterministic grammar. Map finger spread to angle and height to recursion depth.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/sim/modes/`
- Modifies (creates):
  - `src/sim/modes/LSystemSimulation.ts` — `Simulation` implementation
  - `src/lsystem/grammar.ts` — rule expansion (`axiom` + productions → command string)
  - `src/lsystem/turtle.ts` — turtle interpreter → line segments (vertex buffer)
  - `src/gpu/shaders/lines.vert`/`.glsl` — thin-line render
  - `test/lsystem/grammar.test.ts`, `test/lsystem/turtle.test.ts`, `test/sim/modes/lsystem.test.ts`
  - appends `"lsystem"` registration in `src/sim/registry.ts`
- Off-limits:
  - `src/sim/Simulation.ts`, `ModeHost.ts`, `registry.ts` core — owned by `07`; append-only.
  - `src/sim/modes/GrayScottSimulation.ts`, `PhysarumSimulation.ts` — owned by `08`/`09`.
  - `src/gpu/GpuFluidSolver.ts`, fluid shaders — owned by `02`/`05`.

## Non-Goals

- No stochastic/context-sensitive L-systems in v1 (deterministic D0L only; stochastic is an
  extension).
- No 3D turtle (2D only).
- No fluid/reaction-diffusion coupling.

## Invariants

Each generation reads the previous string. Angle changes reuse the cached expansion.

## Requirements

1. WHEN rules expand, THE SYSTEM SHALL replace all symbols simultaneously and preserve terminals.
2. WHEN a turtle interprets, THE SYSTEM SHALL restore both position and angle after a branch.
3. WHEN a pose changes, THE SYSTEM SHALL map spread and height independently.
4. WHEN limits approach, THE SYSTEM SHALL cap depth before allocation.
5. WHEN only angle changes, THE SYSTEM SHALL reinterpret cached symbols.
6. WHEN geometry renders, THE SYSTEM SHALL draw the computed segments.
7. WHEN the mode switches, THE SYSTEM SHALL release GPU state and replay recorded poses.
8. WHEN an active control lacks landmarks, THE SYSTEM SHALL use height for depth while retaining the previous branch angle.

## Failure Modes & Edge Cases

1. WHEN pose is absent, THE SYSTEM SHALL hold the last angle and hold depth when control is inactive.
2. WHEN brackets are unbalanced, ranges collapse or no depth fits, THE SYSTEM SHALL reject before drawing.

## Acceptance Criteria

- **R1** — X expands once to its rule with all F symbols still single.
- **R2** — F[+F]F at 90 degrees yields three segments and two collinear trunk segments.
- **R3** — Endpoint poses yield 20° and 45° and depths 2 and 6 at both live and 4× grids.
- **R4** — Exactly the budget is accepted and one excess segment selects a lower depth.
- **R5** — Two angles produce distinct vertices with one expansion.
- **R6** — A three-segment fixture submits six vertices.
- **R7** — 07 lifecycle checks pass and replay reproduces the angle and depth sequence.
- **R8** — An initial pointer uses the minimum angle and a switch from hand to pointer retains the last valid angle while depth follows y.
- **F1** — Loss after a wide gesture retains its angle despite velocity changes.
- **F2** — Invalid inputs allocate no new vertex buffer.

## Design

Register lsystem. Start at X with rules X → F+[[X]-X]-F[-FX]+X and F → FF. The turtle draws F, moves on f, turns on + and -, and pushes and pops position and heading on brackets. Render the vertex buffer as lines. Cache expansion by grammar and depth.

Use the 2D distance between landmarks 4 and 8 divided by N. Normalize and clamp over [0.03,0.40] then interpolate 20–45 degrees. Round the linear interpolation from depth 2 to 6 at clamped fingertip y/N. Expose spread, angle and depth bounds. Preflight symbol and segment counts before expansion. Use the largest requested-or-lower depth within one million symbols and 200000 segments. Record full pose through 06.

Initialize angle to the configured minimum. Read spread only from a complete pose and retain the angle through inactive ticks. A pointer never synthesizes finger spread.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 10. This revision contains specifications only.
- [unverified] Measure the geometry budget and line quality on reference devices.

## Tests

- `parallelExpansion` (R1)
- `branchStack` (R2)
- `poseMapping` (R3)
- `segmentCap` (R4)
- `reuseExpansion` (R5)
- `lineOutput` (R6)
- `plantLifecycle` (R7)
- `pointerDepth` (R8)
- `missingPose` (F1)
- `invalidGrammar` (F2)

Mutants to kill — rewrite newly emitted symbols, swap landmark indices, discard heading on pop, reject exact capacity, infer spread from pointer speed.

## Constraints

- Dependencies: [07-simulation-mode-interface.md](07-simulation-mode-interface.md)
- Backward compatibility: Consume optional pose from 07. The 06 schema carries the pose needed for replay.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Prusinkiewicz & Lindenmayer, *The Algorithmic Beauty of Plants* — the canonical treatment of
  L-systems, turtle interpretation, and the bracketed branching grammars used here.
