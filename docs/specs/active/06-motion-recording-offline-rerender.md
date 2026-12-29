# Spec: Motion recording and offline rendering

## Objective

Save the control stream and the settings needed to reproduce a performance. Render it offline at live or higher resolution.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/record/`
- Modifies (creates):
  - `src/record/Recorder.ts` — captures the `ControlSample` stream into a `MotionRecording`
  - `src/record/serialize.ts` — `MotionRecording` ⇄ JSON (with schema version)
  - `src/record/OfflineRenderer.ts` — deterministic fixed-`dt` replay → timed video or frame dump
  - `test/record/replayDeterminism.test.ts`, `test/record/serialize.test.ts`
- Off-limits:
  - `src/gpu/GpuFluidSolver.ts` — owned by `02`; the offline renderer instantiates it at a larger
    `GridConfig`, it does not modify the solver.
  - `src/app/SplatController.ts`, `FluidApp.ts` loop — owned by `05`; reuse `fromSample` and the
    fixed-`dt` accumulator, do not fork them.
  - `src/tracking/**` — owned by `03`/`04`; record the *output* `ControlSample`, not raw frames.

## Non-Goals

Cloud storage, video editing, raw camera recording and bitwise equality across devices or different resolutions are excluded.

## Invariants

Recording starts from a fresh initialized simulation. Replay uses recorded tick assignments and never filters input again.

## Requirements

1. WHEN a session is recorded, THE SYSTEM SHALL preserve every accepted sample and state transition in versioned JSON.
2. WHEN a session replays at original settings, THE SYSTEM SHALL reconstruct live state and timing.
3. WHEN resolution increases, THE SYSTEM SHALL scale controls and radii consistently.
4. WHEN a quality override applies, THE SYSTEM SHALL increase work independently of playback time.
5. WHEN rendering finishes, THE SYSTEM SHALL offer the selected download.

## Failure Modes & Edge Cases

1. WHEN schema, mode, parameters, timestamps or event order are invalid, THE SYSTEM SHALL reject with the failing field before stepping.
2. WHEN scale exceeds capacity or requested iterations fall below live settings, THE SYSTEM SHALL reject with an actionable error.
3. WHEN timed video encoding is unavailable, THE SYSTEM SHALL offer ordered PNG frames.

## Acceptance Criteria

- **R1** — Serialize and deserialize a session with idle ticks, two modes, pose and slider edits with deep equality.
- **R2** — A fresh live run and two replays on the same backend produce identical per-tick field hashes even with artificial delays.
- **R3** — At 4× a 512² grid becomes 2048², (128,256) becomes (512,1024), velocity quadruples and normalized hue and pose stay fixed.
- **R4** — 60 sweeps replace 30 on request and a 120-tick clip still lasts two seconds.
- **R5** — Decoded video or ordered frames match requested canvas size and totalTicks.
- **F1** — A requested timestep of 1/30, unknown versions, duplicate sequence IDs, out-of-range ticks, empty sessions and unsupported modes produce zero draws.
- **F2** — No partial export is offered and live state survives.
- **F3** — All frames and timestamps survive the fallback.

## Design

MotionRecording JSON schemaVersion 1 contains fixedDt=1/60, nominal capture fps, liveGridN, liveCanvas {w,h}, totalTicks, initial mode ID, complete initial parameters (including solver and splat settings), seed and ordered events. Record at tick boundaries. Each event has tick, sequence and session seconds. A control stores active, gridPos, gridVel and optional 21 landmarks. A setting change stores key and value. A mode change stores destination ID, seed and full parameters and resets simulation state. Apply changes before controls at that tick in sequence order within each group. Queue changes for the next open tick. Include trailing idle ticks. End recording before a live resize. Store no camera pixels.

Recorder.start resets state, ingest records the accepted inputs and stop closes the last tick. OfflineRenderer.render receives a simulation factory, recording and OfflineOpts {gridScale, canvasScale, jacobiIters, fixedDt, output}. Require recorded and requested fixedDt to equal 1/60 second before any GPU work. Nominal capture fps does not affect tick timing. Initially supply the fluid factory and use a second fixture factory for mode-switch tests. Spec 07 supplies registry lookup. Rebuild the mode on each switch. Replay ticks 0 through totalTicks−1. Use the effective N′/N for positions, grid velocities, pose x/y and all cell-valued controls. Preserve z, angles, normalized settings and time. Recompute radius once from radiusFrac·N′. Use recorded iterations unless overridden upward. Encode frames with presentation time k/60 or return an ordered PNG sequence with timing manifest. Validate the entire file before allocation.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 06. This revision contains specifications only.
- [unverified] Measure export memory limits and codec support on target browsers.

## Tests

- `roundTripSession` (R1)
- `sameBackendReplay` (R2)
- `scaleControls` (R3)
- `offlineQuality` (R4)
- `exportFrames` (R5)
- `rejectRecording` (F1)
- `rejectQuality` (F2)
- `frameFallback` (F3)

Mutants to kill — rescale only radius, apply filtering twice, omit seed or parameter events, truncate idle ticks.

## Constraints

- Dependencies: [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [04-input-smoothing-coordinate-transform.md](04-input-smoothing-coordinate-transform.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md)
- Backward compatibility: Bump schemaVersion for incompatible changes. Register new modes via the injected factory. Keep recorded values independent of live settings.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Jos Stam, "Real-Time Fluid Dynamics for Games" (GDC 2003) — fixed-timestep stepping that makes
  deterministic re-simulation possible.
- Mark Harris, "Fast Fluid Dynamics Simulation on the GPU", *GPU Gems* ch. 38 — the GPU-resident
  loop the offline renderer reuses at higher resolution.
