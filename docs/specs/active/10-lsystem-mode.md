# Spec: L-system branching art

## Objective

Generate a branching plant from a deterministic grammar. Map finger spread to angle and height to recursion depth.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/sim/modes/`
- Modifies (creates):
  - `src/sim/modes/LSystemSimulation.ts` — `Simulation` implementation
  - `src/lsystem/grammar.ts` — rule expansion (`axiom` + productions → command string)
  - `src/lsystem/pose.ts` — shared slider bounds, validation and gesture mapping
  - `src/lsystem/turtle.ts` — turtle interpreter → line segments (vertex buffer)
  - `src/gpu/shaders/lines.vert`/`.glsl` — thin-line render
  - `test/lsystem/grammar.test.ts`, `test/lsystem/turtle.test.ts`, `test/sim/modes/lsystem.test.ts`
  - `gpu.html`, `src/gpuDemo.ts`, `src/app/FluidApp.ts` and `src/record/` — live controls, versioned settings and mixed replay
  - Browser and GPU fixtures for imports, geometry, replay and disposal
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

Recordings containing this mode use schema 4. Earlier versions keep their existing mode sets. Replay scales landmark coordinates and grid positions together. A pose and a release in the same tick still update the plant before it holds its shape.

## Current State

- [verified] M4 Chrome rendered both plant probes with zero lit border pixels. See the [hardware study](../../evidence/hardware/README.md).
- [verified] The default depths 2–6 produce 18–6,048 segments. Depth 8 fits at 403,751 symbols and 97,920 segments. Depth 9 would require 1,615,783 symbols and 392,448 segments, so the preflight selects depth 8.
- [verified] SwiftShader and Apple M4 Metal submitted 6 and 195,840 vertices in the small and capped fixtures. Neither 512² image touched the five-pixel border. A mixed recording with separate thumb movement and slider edits matched all five frames on replay and released all tracked GPU resources.
- [verified] The studio accepted pointer input at 320 and 1,190 CSS pixels wide. Unit tests covered position, heading, the exact budgets, hand loss, pointer takeover and 4× grid replay.
- [unverified] Physical webcam gestures and line quality on the reference Radeon desktop.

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
