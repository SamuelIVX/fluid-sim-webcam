# Spec: Shared simulation interface

## Objective

Extract the fluid lifecycle behind Simulation. Route live and recorded inputs through the same registry.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/sim/` + `src/app/`
- Modifies (creates):
  - `src/sim/Simulation.ts` — the `Simulation` interface + `SimInput`, `SimParamSpec`, and a
    re-export of `GridConfig` (defined in `02`'s `GpuFluidSolver.ts` — not redeclared here)
  - `src/sim/FluidSimulation.ts` — adapter wrapping `GpuFluidSolver` (`02`) + splat/display (`05`)
  - `src/sim/registry.ts` — mode registry + factory lookup by id
  - `src/app/ModeHost.ts` — owns the active `Simulation`, routes `ControlSample`s, handles switching
  - `test/sim/fluidSimulationAdapter.test.ts`, `test/sim/registry.test.ts`
- Modifies (edits):
  - `src/app/FluidApp.ts` (owned by `05`) — refactor to drive a `ModeHost` instead of a hard-wired
    solver. This is a coordinated edit; `05` remains the owner of the fixed-`dt` loop, this spec
    only redirects its target through `ModeHost`.
- Off-limits:
  - `src/gpu/**`, `src/cpu/**` — owned by `01`/`02`; the fluid adapter wraps them, no solver edits.
  - `src/tracking/**`, `src/record/**` — owned by `03`/`04`/`06`; they must remain unaware of which
    mode is active (that is the whole point).
  - Concrete non-fluid modes — owned by `08`/`09`/`10`.

## Non-Goals

- No new simulation behavior (fluid is wrapped, not changed).
- No mode-specific UI beyond a mode dropdown and a generic parameter-slider panel driven by
  `SimParamSpec`.
- No per-mode recording format changes (recording stays input-level per `06`).

## Invariants

One active instance owns its GPU resources. Tracking and recording retain their identities through mode changes.

## Requirements

1. WHEN a mode registers, THE SYSTEM SHALL validate its identity and lifecycle.
2. WHEN a tick begins, THE SYSTEM SHALL deliver controls, parameters and optional pose.
3. WHEN a switch succeeds, THE SYSTEM SHALL release the old instance and initialize the new one.
4. WHEN fluid runs through the adapter, THE SYSTEM SHALL preserve the baseline.
5. WHEN parameters are declared, THE SYSTEM SHALL create sliders for the declared ranges.
6. WHEN a resize succeeds, THE SYSTEM SHALL replace grid buffers within the instance.
7. WHEN a saved switch replays, THE SYSTEM SHALL select the recorded factory and restore parameters.
8. WHEN a non-fluid mode receives controls, THE SYSTEM SHALL keep fluid conversion private to FluidSimulation.

## Failure Modes & Edge Cases

1. WHEN an ID is duplicate or unknown, THE SYSTEM SHALL reject before disturbing the active mode.
2. WHEN initialization fails after disposal, THE SYSTEM SHALL free partial allocations and show a recoverable stopped state.
3. WHEN graphics are lost during a switch, THE SYSTEM SHALL suspend dispatch and rebuild only the selected mode on restoration.

## Acceptance Criteria

- **R1** — All registered factories satisfy Simulation and return fresh instances.
- **R2** — Inactive or missing latest control clears pose and 21 active landmarks reach the host unchanged.
- **R3** — After repeated switches only current resources remain and camera, recorder and exporter identities stay fixed.
- **R4** — Every tick matches the pre-refactor hashes on the same backend.
- **R5** — Changing each slider reaches the next tick and replay under the same key.
- **R6** — Grid dimensions change while instance identity stays fixed.
- **R7** — Fluid to a fixture mode and back yields the recorded IDs, seeds and values at the expected ticks.
- **R8** — A fixture consumes the same live and replay events without importing Splat or calling SplatController.
- **F1** — Current ID and resource counts stay unchanged.
- **F2** — No step runs until a successful selection.
- **F3** — One fresh instance receives input after recovery and no stale resources are used.

## Refactor Baseline & Rollback

- Pre-Change Baseline: Before edits record the parent SHA, backend and per-tick hashes from cpuGpuParity and sameBackendReplay.
- Preserved Invariants: Fixed tick order, recorded event timing, field values and public recording schema remain stable.
- Call-Site Migration: Route FluidApp start, step, render, resize and stop through ModeHost. Pass the registry factory at the OfflineRenderer construction site in FluidApp. Update integration fixtures.
- Rollback Criteria: Revert the adapter and wiring together if any hash differs, replay diverges or disposed resources survive a switch.

## Design

Simulation exposes id, paramSpec, init(gl, grid, seed), step(dt, input), render(target), resize(grid) and dispose(). Re-export GridConfig from 02. SimInput includes ordered controls for the tick, latest control or null, optional landmarks and validated params. Preserve the latest active pose until loss. Each mode interprets new samples locally. SimInput contains no fluid-specific fields. Each parameter declares key, label, bounds, step, default and units for scaling.

ModeHost resolves a registered factory before disposing the prior simulation, then initializes the selection. FluidSimulation delegates to GpuFluidSolver. Supply the registry factory to the existing offline renderer at composition time. Record successful switches and parameter edits through 06. Keep initial configuration and seed explicit.

Move the call to 05 SplatController.fromSample from FluidApp into FluidSimulation. Keep its implementation owned by 05. Route both live and replay controls through the selected simulation. On switch, loss of control or strokeStart discard cached geometry for the previous stroke. Use the 05 suspension path for context loss. Roll back both factory bindings together if replay parity fails.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 07. This revision contains specifications only.
- [unverified] Confirm resource counts and parity against the last merged 05/06 implementation.

## Tests

- `modeContract` (R1)
- `modeInput` (R2)
- `switchResources` (R3)
- `fluidBaseline` (R4)
- `parameterRouting` (R5)
- `resizeMode` (R6)
- `switchReplay` (R7)
- `modeOwnsInput` (R8)
- `invalidMode` (F1)
- `failedSwitch` (F2)
- `modeRecovery` (F3)

Mutants to kill — retain stale landmarks, skip disposal, apply a parameter one tick late, convert a control twice, retain a pose after source change.

## Constraints

- Dependencies: [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [04-input-smoothing-coordinate-transform.md](04-input-smoothing-coordinate-transform.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md), [06-motion-recording-offline-rerender.md](06-motion-recording-offline-rerender.md)
- Backward compatibility: 08–10 append registrations only. Keep camera, tracking and serialization independent of concrete modes.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Mark Harris, *GPU Gems* ch. 38 — the ping-pong texture infrastructure the interface abstracts
  over so all grid-based modes share it.
