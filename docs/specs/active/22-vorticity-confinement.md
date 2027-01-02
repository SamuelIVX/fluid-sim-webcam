# Spec: Vorticity confinement

## Objective

Restore rotational detail lost during velocity advection with optional vorticity confinement. Calibrate a supported range against the independent CPU solver and measured WebGL2 performance before releasing the control.

## Scope

- Package / Module: `fluid-sim-webcam` / fluid velocity, memory planning and motion v6.
- Modifies: `src/gpuDemo.ts`, `src/common/params.ts`, `src/cpu/solver.ts`, `src/cpu/FluidGridCPU.ts`, `src/gpu/steps.ts`, `src/gpu/GpuFluidSolver.ts`, `src/app/performance.ts`, `src/gpu/shaders/advect.glsl`, `src/gpu/shaders/gradientSubtract.glsl`, `src/sim/FluidSimulation.ts`, `src/app/FluidApp.ts`, `src/record/serialize.ts`, `src/record/OfflineRenderer.ts` and `src/record/Recorder.ts`. Add `src/gpu/shaders/curl.glsl` and `src/gpu/shaders/confinement.glsl`. Extend `test/cpu/solver.test.ts`, `test/cpu/soak.test.ts`, `test/gpu/operators.ts`, `test/gpu/parity.test.ts`, `test/record/serialize.test.ts`, `test/record/exportLimits.test.ts` and `test/record/replayDeterminism.test.ts`. Publish `docs/evidence/vorticity/README.md` and synchronize Specs 01, 02, 05, 06 and 13.
- Off-limits: alternate pressure solvers (26), non-fluid modes (08–10), display-only effects (23) and the gradient algorithm (21).

## Non-Goals

Keep the Jacobi solver, advection, wall rules and existing timestep. Exclude volumetric smoke, turbulence models and new simulation modes.

## Invariants

Confinement defaults to zero. The disabled path executes the original passes in order. The CPU implementation computes its own reference fields. Velocity uses cells/s and unit cell spacing. Final pressure projection follows every enabled force application.

## Requirements

1. WHEN strength is zero or absent, THE SYSTEM SHALL skip both extra passes and preserve the previous solver trajectory.
2. WHEN enabled, THE SYSTEM SHALL compute signed curl and apply confinement after velocity advection and before the second projection on CPU and GPU.
3. WHEN presenting the Fluid control, THE SYSTEM SHALL expose zero through the calibrated maximum, with zero selected initially.
4. WHEN a recording uses positive confinement, THE SYSTEM SHALL preserve initial strength and committed changes, including returning to zero, and require schema v6.
5. WHEN planning or resizing a simulation, THE SYSTEM SHALL account for curl storage and release owned resources on replacement, loss or disposal.
6. WHEN calibrating, THE SYSTEM SHALL publish numerical, rotational, stability and completed-frame measurements for each tested strength.
7. WHEN replaying at a different grid size, THE SYSTEM SHALL scale effective confinement by the simulation grid ratio once and preserve the recorded strength.

## Failure Modes & Edge Cases

1. WHEN the magnitude gradient vanishes, THE SYSTEM SHALL generate a finite zero force.
2. WHEN a recorded or live control strength is nonfinite, negative, above the supported range or attached to another mode, THE SYSTEM SHALL reject it before mutating state.
3. WHEN memory exceeds the budget or float target allocation fails, THE SYSTEM SHALL fail safely without silently dropping the recorded force.
4. WHEN no positive candidate qualifies, THE SYSTEM SHALL keep the control unavailable and publish the failed experiments.

## Acceptance Criteria

- **R1–R2, F1** — Preserve the original zero-strength hashes and draw count. Test zero field, interior translation, rigid rotation, walls, corners and opposite vortex signs. For bounded isolated fixtures require maximum absolute error normalized by max(1, peak reference magnitude) ≤0.001 per pass. Check final projection order.
- **R2, R6** — Apply the README 60-tick trajectory with confinement enabled at each candidate and require relative velocity error ≤0.02. Reject any nonfinite field in the existing soak and the vortex fixture. Require higher retained rotational energy than zero strength on both backends.
- **R3, R6, F4** — At 512² with 1920×1080 display on reference M4 Chrome require completed-frame median ≤16.6 ms at each released setting. Publish median, P95 and P99 for zero and every candidate, using the Spec 02 input, warmup and synchronization protocol. Test an all-failing calibration.
- **R4, F2** — Decode versions 1–5 unchanged. Round-trip v6 with gradients, mode changes, a positive setting then zero and scaled replay. Reject inconsistent versions and invalid values. Require identical same-backend replay hashes at the recorded grid.
- **R7** — Hold curl, normalized gradient direction and timestep fixed at a nonzero-force sample. For 128² input replayed at 128², 256² and 512², require velocity increments of 1×, 2× and 4× the reference within the isolated-pass tolerance. Repeat over successive ticks, a strength edit and Fluid re-entry. Changing canvas size alone must have no effect. Verify the input recording remains byte-identical.
- **R5, F3** — Check the 512 MiB boundary with concurrent live and offline grids. Force allocation failure, resize, restore and dispose. Verify no surviving curl allocation after final teardown.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `npm run test:gpu`, `npm run test:soak -- --maxWorkers=2` and the [reference trajectory](../../../README.md#differential-oracle-contract) at the parent of the implementation PR.
- Preserved Invariants: zero-strength parity, fixed tick, two projections, scalar and normal wall sampling and original pressure tolerances.
- Call-Site Migration: propagate strength through Fluid settings, solver parameters, CPU `velStep`, GPU `runTick` and its pass implementations, recording validation, replay and offline planning.
- Rollback Criteria: withhold any failing positive strength. After publication retain v6 validation and playback for released values even if new live edits are disabled.

## Design

Use the same grid axes on both backends. Let Dx and Dy be centered neighbor differences divided by two. Compute signed curl ω = Dx(v) − Dy(u). Store the scalar field before reading neighboring magnitudes. Sample velocity with the existing solid-wall rules and extend curl magnitude by scalar edge copying. Use the existing corner convention.

Set g = (Dx(|ω|), Dy(|ω|)), n = g / max(length(g), 0.000001). Apply velocity += dt × strength × ω × (n.y, −n.x) into the other velocity buffer. Swap once, refresh boundaries and project. Use dt = 1/60 s. Strength is in grid-cell units. Validate the stored value against the calibrated list. In `OfflineRenderer.render`, pass a fresh Fluid settings copy to each step with effective strength equal to the recorded strength multiplied by `grid.simN / r.liveGridN`. Use the current unscaled parameters after processing mode and setting events. Never write the scaled value back. Canvas scaling is independent. Validate the derived value for finite solver arithmetic without clamping it to the live slider maximum. Zero and absent values remain disabled. The [M4 calibration](../../evidence/vorticity/README.md) showed that half-precision velocity exceeded the trajectory tolerance at strength 0.25. Use an additional RG32F velocity pair while enabled, reserving 16 more bytes per cell for the retained pair. Transfer velocity between pairs on transitions. Allocate one scalar float target lazily, using R32F with R16F fallback where validated. Reserve up to four bytes per grid cell for curl in each potentially active Fluid grid, including clips enabling the force in later events. Release unused storage or count it while retained.

For calibration use strengths 0, 0.25, 0.5, 1, 2 and 4. On a 128² grid centered at (63.5,63.5), initialize velocity at centered offsets (x,y) to (−y,x) × exp(−(x²+y²)/288). Use the README parity settings, no further impulses and 120 ticks. Record mean squared curl over cells excluding the outermost ring at ticks 0, 60 and 120. Compare tick 120 with the disabled control. Publish the largest contiguous passing prefix as discrete slider choices. In `gpuDemo.ts` map slider indices to the calibrated values and announce the actual strength. Validate the value against that same list before committing it. Store the shared supported values in source, independent of device or runtime benchmarks.

Add optional Fluid parameter `vorticityStrength` with missing equivalent to zero. Omit unused zero defaults from serialized legacy initial and mode settings. Emit a zero setting only to turn off an active force. Extend the Spec 21 maximum-version scan to positive initial values and committed changes. Reject redundant new keys in legacy files. Preserve the published range for v6 readers.

## Current State

- [verified] `velStep` and `runTick` project before velocity advection and after optional confinement. Fluid uses zero viscosity and diffusion in recordings.
- [verified] `OfflineRenderer.plan` includes live and offline memory and limits axes to 2048 pixels. [16](16-hardware-performance.md) measured a disabled median of 8.7 ms on the M4.
- [verified] The M4 calibration supports strengths through 4 with RG32F velocity. See the [reference results](../../evidence/vorticity/README.md) for timing, rotational energy, precision and stability.

## Tests

- `disabledTrajectory (R1)`, `analyticCurl (R2, F1)`, `vortexRetention (R2, R6)`, `calibratedRange (R3, R6, F4)`, `v6Replay (R4, F2)`, `scaledConfinementForce (R7)`, `curlLifetime (R5, F3)`.
- Mutants to kill — invert curl sign independently, swap force axes, omit dt, divide by zero, apply after projection, scale by canvas size, compound strength each tick, lose a zero transition or omit offline scratch.

## Constraints

- Dependencies: [01](01-cpu-reference-solver.md), [02](02-gpu-webgl2-port.md), [05](05-force-injection-dye-rendering.md), [06](06-motion-recording-offline-rerender.md), [07](07-simulation-mode-interface.md), [13](13-recording-safety.md), [20](20-performance-regression.md), [21](21-visual-customization.md).
- Backward compatibility: Keep v1–5 settings and defaults intact. Positive values require CPU parity and real hardware evidence before release.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
