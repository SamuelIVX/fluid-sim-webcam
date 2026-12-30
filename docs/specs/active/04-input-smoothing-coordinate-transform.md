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
  - `src/tracking/PointerAdapter.ts` and `test/tracking/pointer.test.ts`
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
4. WHEN a point maps to the grid, THE SYSTEM SHALL mirror x once only for mirrored camera input and invert y for every source.
5. WHEN the canvas changes aspect, THE SYSTEM SHALL preserve normalized displacement.
6. WHEN a hand stays active, THE SYSTEM SHALL emit 21 filtered landmarks and clamped fingertip velocity.
7. WHEN a pointer is the selected input, THE SYSTEM SHALL map mouse, pen and touch to the shared control format without camera mirroring.
8. WHEN filter coefficients are chosen, THE SYSTEM SHALL measure the still and swipe criteria at 30 and 60 Hz.

## Failure Modes & Edge Cases

1. WHEN a stall or missing hand occurs, THE SYSTEM SHALL emit inactive with zero velocity and absent landmarks and clear history.
2. WHEN a hand ID changes or time fails to increase, THE SYSTEM SHALL reset on change and discard duplicate or reversed time.
3. WHEN pointer capture ends or a source changes, THE SYSTEM SHALL emit inactive and reset all motion history.

## Acceptance Criteria

- **R1** — Known derivative and position sequences match hand-computed coefficients within 1e-6.
- **R2** — On a saved one-second noisy still fixture filtered standard deviation is ≤25% of raw after warmup.
- **R3** — Cross-correlation peak offset on a recorded rapid swipe is at most one input frame.
- **R4** — At N=128 mirrored (0.25,0) maps to (96,128) and unmirrored (0,1) to (0,0).
- **R5** — Equal normalized steps along x and y span equal cells on a 16:9 canvas.
- **R6** — Point 8 agrees with gridPos by default, z is unchanged and speed equals filtered displacement over seconds up to maxVel.
- **R7** — The same canvas midpoint maps to (N/2,N/2) for all three sources with absent pose and zero initial velocity.
- **R8** — Both rates report jitter ratio, correlation offset and onset and reversal delays on versioned inputs.
- **F1** — The next valid hand begins at zero speed.
- **F2** — Swapped detection order retains the same ID and no discontinuity creates an impulse.
- **F3** — Cancel, lost capture, hand replacement and input switch start a fresh stroke at zero velocity.

## Design

InputPipeline.ingest returns ControlSample {tSec, active, gridPos, gridVel, strokeStart, landmarks?}. Follow the first selected hand ID until lost. Reset filters on ID change. Track point 8, optionally a configured palm point. Smooth each normalized x and y separately before mapping. Pass through relative z.

Use OneEuroFilter with α(c)=1/(1+1/(2πc·dt)), minimum cutoff 0.4 Hz, β=80 and derivative cutoff 0.2 Hz for normalized positions. Filter raw finite differences then use cutoff=minCutoff+β·abs(filteredDerivative). Seed with the first observation. Convert timestamps to seconds. Canvas coordinates are (mirroredX·width,y·height). Divide by each canvas extent and map to (mirroredX·N,(1−y)·N). These continuous edge coordinates include N. Cell centers are half-integers. Convert to CPU center indices by adding 0.5. Clamp velocity magnitude without changing direction.

Use one captured primary pointer. Convert client coordinates relative to the canvas bounding rectangle, clamp to [0,1] and apply the shared y transform once. Release on up or cancellation. Ignore competing pointers. Mark strokeStart on the first active sample after any reset, including ID changes and reacquisition. Reset on suspension and discard stale input.

For each input rate use a saved, timestamped still sequence with nonzero variance, one second of warmup and a one-second measurement window. Report filtered/raw standard deviation on each axis. For a saved rest–swipe–reverse–rest sequence, correlate mean-centered raw and filtered moving-axis velocities across the full sequence at integer offsets ±250 ms (rounded down to frames), with zero padding and fixed normalization by full-sequence norms. Choose the smallest absolute lag on ties. Measure onset and reversal separately by first crossing half the peak raw speed in each direction. A steady-motion estimate cannot replace these measurements. Retain R2 and R3 while tuning.

## Current State

- [verified] InputPipeline starts in pointer mode by default. Forward pointer events through `pointerEvent` and camera frames through `ingest`. Call `reset(ms, source)` when switching inputs and `reset(ms)` on suspension or loss. Pass monotonic browser timestamps and a common session origin in milliseconds. Output uses session seconds, continuous grid coordinates and cells per second. Spec 05 owns the live demo wiring.
- [verified] The initial 1 Hz, β=10, derivative cutoff 0.2 Hz candidate exceeded the horizontal still limit at 30 Hz (26.2%) and the lag limit at 60 Hz (three frames). With 0.4 Hz and β=80, the same traces yielded the following measurements. Delays and correlation offsets are in input frames.

| Rate | Still x | Still y | Peak offset | Onset | Reversal |
| --- | --- | --- | --- | --- | --- |
| 30 Hz | 19.2% | 19.9% | 0 | 1 | 0 |
| 60 Hz | 10.7% | 12.8% | 0 | 3 | 3 |

- [verified] Replay the [saved traces](../../../test/tracking/fixtures) with `npm test -- test/tracking/calibration.test.ts --reporter=verbose`. Each CSV contains four seconds of raw point 8 from the leftmost wrist in the Spec 03 detector, sampled at fixed video times. The first two seconds cover warmup and stillness. The last two cover equal intervals of rest, rightward motion, return and rest with a fresh filter. The [two-hand test image](../../../CONTRIBUTING.md#tracking-checks) moved 160 pixels horizontally on a 640 × 480 surface with up to two pixels of jitter on each axis.
- [unverified] The detector traces use controlled image motion. Live hand motion and end-to-end camera latency still need physical testing. Zero correlation offset can coexist with the measured 50 ms onset and reversal delays at 60 Hz.

## Tests

- `adaptiveCutoff` (R1)
- `stillJitter` (R2)
- `swipeLag` (R3)
- `mapCorners` (R4)
- `uniformScale` (R5)
- `poseAndSpeed` (R6)
- `pointerControls` (R7)
- `filterCalibration` (R8)
- `resetTracking` (F1)
- `trackIdentity` (F2)
- `breakStroke` (F3)

Mutants to kill — double mirror, divide by milliseconds, reuse derivative state, clamp components independently, mirror pointer input, retain prior stroke state.

## Constraints

- Dependencies: [03-webcam-hand-tracking.md](03-webcam-hand-tracking.md)
- Backward compatibility: 05–10 consume ControlSample. Keep pose optional and grid units explicit.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Casiez, Roussel, Vogel, "1€ Filter: A Simple Speed-based Low-pass Filter for Noisy Input in
  Interactive Systems" (CHI 2012) — the filter, its reference pseudocode, and the
  minCutoff/beta tuning discussion.
- MediaPipe hand-landmark index reference (Google docs) — landmark numbering (fingertip = 8).
