# Spec: Input smoothing and coordinate transforms

## Objective

Filter landmarks and map the selected fingertip into simulation space. Suppress sudden motion when tracking resumes.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/common/` + `src/tracking/`
- Modifies (creates):
  - `src/common/oneEuro.ts` — `OneEuroFilter` (scalar) and `OneEuroPoint2D`
  - `src/tracking/transform.ts` — `normalizedToCanvas`, `canvasToGrid`, `normalizedToGrid`
  - `src/tracking/InputPipeline.ts` — subscribes to `HandFrame`s, filters, transforms, emits `ControlSample`
  - `test/common/oneEuro.test.ts`, `test/tracking/transform.test.ts`
- Off-limits:
  - `src/tracking/HandTracker.ts`, `Camera.ts`, `types.ts` — owned by `03`; consume `HandFrame`,
    do not modify the tracker.
  - Force-splat construction and dye color — owned by `05-force-injection-dye-rendering.md`; this
    spec emits a transformed+smoothed `ControlSample`, not a `Splat`.
  - `src/gpu/**` — owned by `02`.

## Non-Goals

- No Kalman filter (One-Euro is the chosen approach; Kalman noted only as an alternative).
- No gesture detection.
- No force injection into the field (that is `05`).
- No recording of the stream (that is `06`, which consumes this spec's smoothed output).

## Invariants

Only the transform mirrors x. Position and velocity share the same orientation and grid scale.

## Requirements

1. WHEN a sample arrives, THE SYSTEM SHALL filter according to measured elapsed time.
2. WHEN the hand rests, THE SYSTEM SHALL attenuate jitter.
3. WHEN the hand swipes, THE SYSTEM SHALL limit extra latency.
4. WHEN a point maps to the grid, THE SYSTEM SHALL mirror once and invert y.
5. WHEN the canvas changes aspect, THE SYSTEM SHALL preserve normalized displacement.
6. WHEN a hand stays active, THE SYSTEM SHALL emit 21 filtered landmarks and clamped fingertip velocity.

## Failure Modes & Edge Cases

1. WHEN a stall or missing hand occurs, THE SYSTEM SHALL emit inactive with zero velocity and absent landmarks and clear history.
2. WHEN a hand ID changes or time fails to increase, THE SYSTEM SHALL reset on change and discard duplicate or reversed time.

## Acceptance Criteria

- **R1** — Known derivative and position sequences match hand-computed coefficients within 1e-6.
- **R2** — On a saved one-second noisy still fixture filtered standard deviation is ≤25% of raw after warmup.
- **R3** — Cross-correlation peak offset on a recorded rapid swipe is at most one input frame.
- **R4** — At N=128 mirrored (0.25,0) maps to (96,128) and unmirrored (0,1) to (0,0).
- **R5** — Equal normalized steps along x and y span equal cells on a 16:9 canvas.
- **R6** — Point 8 agrees with gridPos by default, z is unchanged and speed equals filtered displacement over seconds up to maxVel.
- **F1** — The next valid hand begins at zero speed.
- **F2** — Swapped detection order retains the same ID and no discontinuity creates an impulse.

## Design

InputPipeline.ingest returns ControlSample {tSec, active, gridPos, gridVel, landmarks?}. Follow the first selected hand ID until lost. Reset filters on ID change. Track point 8, optionally a configured palm point. Smooth each normalized x and y separately before mapping. Pass through relative z.

Use OneEuroFilter with α(c)=1/(1+1/(2πc·dt)), derivative cutoff 1 Hz, minimum cutoff 1 Hz and initial β=0.007. Filter raw finite differences then use cutoff=minCutoff+β·abs(filteredDerivative). Seed with the first observation. Convert timestamps to seconds. Canvas coordinates are (mirroredX·width,y·height). Divide by each canvas extent and map to (mirroredX·N,(1−y)·N). These continuous edge coordinates include N. Cell centers are half-integers. Convert to CPU center indices by adding 0.5. Clamp velocity magnitude without changing direction.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 04. This revision contains specifications only.
- [unverified] Calibrate filter constants with recorded still and swipe fixtures before accepting latency.

## Tests

- `adaptiveCutoff` (R1)
- `stillJitter` (R2)
- `swipeLag` (R3)
- `mapCorners` (R4)
- `uniformScale` (R5)
- `poseAndSpeed` (R6)
- `resetTracking` (F1)
- `trackIdentity` (F2)

Mutants to kill — double mirror, divide by milliseconds, reuse derivative state, clamp components independently.

## Constraints

- Dependencies: [03-webcam-hand-tracking.md](03-webcam-hand-tracking.md)
- Backward compatibility: 05–10 consume ControlSample. Keep pose optional and grid units explicit.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Casiez, Roussel, Vogel, "1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in
  Interactive Systems" (CHI 2012) — the filter, its reference pseudocode, and the
  minCutoff/beta tuning discussion.
- MediaPipe hand-landmark index reference (Google docs) — landmark numbering (fingertip = 8).
