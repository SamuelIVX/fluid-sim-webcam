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
  - `src/record/diagnostics.ts` and `test/record/exportLimits.test.ts`
- Modifies (edits): `src/app/FluidApp.ts` (05) to attach recorder callbacks and supply the fluid replay factory.
- Off-limits:
  - `src/gpu/GpuFluidSolver.ts` — owned by `02`; the offline renderer instantiates it at a larger
    `GridConfig`, it does not modify the solver.
  - `src/app/SplatController.ts` and the scheduling algorithm in `FluidApp.ts` — owned by `05`; reuse fluid conversion through the factory.
    Offline replay advances recorded ticks without a wall clock.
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
6. WHEN an export runs, THE SYSTEM SHALL stream output with bounded frame queues and explicit timestamps.
7. WHEN a user requests diagnostics, THE SYSTEM SHALL offer a local download after disclosing its contents.
8. WHEN live processing suspends or drops time, THE SYSTEM SHALL record only executed ticks and reset the stroke at the discontinuity.

## Failure Modes & Edge Cases

1. WHEN schema, mode, parameters, timestamps or event order are invalid, THE SYSTEM SHALL reject with the failing field before stepping.
2. WHEN scale exceeds capacity or requested iterations fall below live settings, THE SYSTEM SHALL reject with an actionable error.
3. WHEN timed video encoding is unavailable, THE SYSTEM SHALL offer ordered PNG frames within the fallback limits.
4. WHEN export is cancelled or graphics are lost, THE SYSTEM SHALL release pending frames and abort the incomplete output.

## Acceptance Criteria

- **R1** — Serialize and deserialize a session with idle ticks, two modes, pose and slider edits with deep equality.
- **R2** — A fresh live run and two replays on the same backend produce identical per-tick field hashes even with artificial delays.
- **R3** — At 4× a 512² grid becomes 2048², (128,256) becomes (512,1024), velocity quadruples and normalized hue and pose stay fixed.
- **R4** — 60 sweeps replace 30 on request and a 120-tick clip still lasts two seconds.
- **R5** — Decoded video or ordered frames match requested canvas size and totalTicks.
- **R6** — A 120-tick 2048² video decodes to 120 ordered frames over two seconds with at most three submitted but unconsumed frames.
- **R7** — The opt-in file contains the motion recording, revision and selected device details without camera frames or network requests.
- **R8** — A 30-second hidden interval adds zero ticks and the resumed trajectory matches replay.
- **F1** — A requested rate of 30, a fluid segment needing 513 centers, unknown versions, duplicate sequence IDs, out-of-range ticks, empty sessions and unsupported modes produce zero draws.
- **F2** — No partial export is offered and live state survives.
- **F3** — All frames and timestamps survive an eligible fallback and excess requests fail before allocation.
- **F4** — No truncated download is offered, cancellation preserves live state and graphics loss leaves the last complete recording readable.

## Design

MotionRecording JSON schemaVersion 1 contains integer tickRate=60, nominal capture fps, liveGridN, liveCanvas {w,h}, totalTicks, initial mode ID, complete initial parameters (including solver and splat settings), seed and ordered events. Record at tick boundaries. Each event has tick, sequence and session seconds. A control stores active, gridPos, gridVel, strokeStart and optional 21 landmarks. A setting change stores key and value. A mode change stores destination ID, seed and full parameters and resets simulation state. Apply changes before controls at that tick in sequence order within each group. Queue changes for the next open tick. Include trailing idle ticks. End recording before a live resize. Store no camera pixels.

Recorder.start resets state, ingest records the accepted inputs and stop closes the last tick. OfflineRenderer.render receives a simulation factory, recording and OfflineOpts {gridScale, canvasScale, jacobiIters, tickRate, output}. Require recorded and requested tickRate to equal 60 before any GPU work. Nominal capture fps does not affect tick timing. Initially supply the fluid factory and use a second fixture factory for mode-switch tests. Spec 07 supplies registry lookup. Rebuild the mode on each switch. Replay ticks 0 through totalTicks−1. Use the effective N′/N for positions, grid velocities, pose x/y and all cell-valued controls. Preserve z, angles, normalized settings and time. Recompute radius once from radiusFrac·N′. Use recorded iterations unless overridden upward. Encode frames with presentation time k/tickRate or return an ordered PNG sequence with timing manifest. Before allocating simulation or export buffers, validate the full event stream. For fluid segments, apply the 05 count check at the requested resolution using the effective radius after each parameter change. Observe stroke and mode resets. Reject an excessive count with the offending event index before any GPU work.

The unreleased draft using fixedDt is superseded. Reject that field and unsupported rates. Derive dt from tickRate and set presentation timestamps to round(k·1000000/tickRate) microseconds, using adjacent differences for durations. Hash a 64² live run and two same-backend replays including idle ticks, mode edits, stroke resets and pose. Run scaling and export tests separately. Encode a suspension as an inactive control on the next executed tick before new input. Seal recording at the last complete tick on graphics loss.

Probe WebCodecs VP9 encoding and WebM muxing before allocation. Stream chunks to a writable sink with backpressure. Keep at most three frames outstanding, closing each after handoff. Use an isolated export context. Proposed caps are 2048 per grid or canvas axis, 512 MiB estimated working storage across live and export allocations, and device texture limits, whichever binds first. Check integer dimensions and positive finite scales. Stream fallback PNGs in order with a timing manifest. Require at most 120 frames and width × height × 4 × frames ≤512 MiB, plus a hard 512 MiB encoded-output limit for PNGs. Reject oversized fallback jobs with the maximum permitted frame count and a smaller-size option. If no streaming sink is available, report the limitation before starting. Cancel outstanding writes and discard incomplete output on failure.

Diagnostics include saved controls, optional landmarks, seeds, settings, version and only user-selected browser/GPU metadata. Preview the fields before download. Loading a diagnostic recording follows the same validation as any other replay.

## Current State

- [verified] Ink studio records accepted controls and settings locally. Browser tests cover diagnostic downloads, cancellation, context loss and matching per-tick field hashes across two replays.
- [verified] On the [M4 laptop](../../../README.md), Chrome encoded and decoded 120 ordered VP9 frames at 2048² over two seconds of playback in 4.79 seconds. The PNG fixture decoded three 64² frames over 50 ms of playback.
- [verified] The large fixture estimates 235.5 MiB for simulation and canvas buffers including a reserved 256² live grid and 768² canvas. Peak summed RSS for Chrome processes under the hardware test runner was 977.5 MiB sampled every 200 ms. This includes the browser, decoder and shared pages, which can be counted more than once. The 512 MiB allocation check covers estimated buffers only.
- [unverified] Fedora/Radeon measurements and codec availability outside desktop Chrome remain open.

## Tests

- `roundTripSession` (R1)
- `sameBackendReplay` (R2)
- `scaleControls` (R3)
- `offlineQuality` (R4)
- `exportFrames` (R5)
- `boundedExport` (R6)
- `diagnosticDownload` (R7)
- `recordPause` (R8)
- `rejectRecording` (F1)
- `rejectQuality` (F2)
- `frameFallback` (F3)
- `abortExport` (F4)

Mutants to kill — rescale only radius, apply filtering twice, omit seed or parameter events, truncate idle ticks, accept fractional tick rates, retain all frames, interpolate past a pause.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md), [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [04-input-smoothing-coordinate-transform.md](04-input-smoothing-coordinate-transform.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md)
- Backward compatibility: Bump schemaVersion for incompatible changes. Register new modes via the injected factory. Keep recorded values independent of live settings.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Jos Stam, "Real-Time Fluid Dynamics for Games" (GDC 2003) — fixed-timestep stepping that makes
  deterministic re-simulation possible.
- Mark Harris, "Fast Fluid Dynamics Simulation on the GPU", *GPU Gems* ch. 38 — the GPU-resident
  loop the offline renderer reuses at higher resolution.
