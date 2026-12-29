# Spec: Webcam hand tracking

## Objective

Capture up to two hands with MediaPipe Tasks Vision. Keep raw detector coordinates available for filtering.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/tracking/`
- Modifies (creates):
  - `src/tracking/Camera.ts` — `getUserMedia` setup, secure-context guard, permission UI hooks
  - `src/tracking/HandTracker.ts` — HandLandmarker load + VIDEO-mode `detectForVideo` loop
  - `src/tracking/types.ts` — `Landmark`, `HandFrame`, `HandTrackerEvents`
  - `test/tracking/handTracker.test.ts` — mocked-detector unit tests
- Off-limits:
  - `src/common/oneEuro.ts` and the coordinate-transform chain — owned by `04`; this spec emits
    raw normalized landmarks only and does NOT map them to the grid.
  - `src/gpu/**`, `src/cpu/**` — owned by `01`/`02`; no force injection here.

## Non-Goals

- No smoothing/filtering of landmarks (that is `04`).
- No coordinate transform to canvas or sim grid (that is `04`).
- No force splatting or dye (that is `05`).
- No gesture recognition (pinch/fist) — later stretch.
- Track at most two hands.

## Invariants

HandFrame timestamps increase strictly. Each processed video frame emits once, including empty detections.

## Requirements

1. WHEN capture starts, THE SYSTEM SHALL wait for permission and detector readiness.
2. WHEN video advances, THE SYSTEM SHALL emit one result per processed frame.
3. WHEN hands appear, THE SYSTEM SHALL emit raw coordinates and the preview mirror flag.
4. WHEN detection is empty, THE SYSTEM SHALL emit an empty hands list.
5. WHEN a gap exceeds 250 ms, THE SYSTEM SHALL flag the next frame as stalled.
6. WHEN capture ends, THE SYSTEM SHALL stop tracks, callbacks and inference.

## Failure Modes & Edge Cases

1. WHEN the page lacks a secure context, THE SYSTEM SHALL show the HTTPS requirement before requesting access.
2. WHEN permission, hardware or model loading fails, THE SYSTEM SHALL show the specific failure and release resources.
3. WHEN a detection has missing or nonfinite coordinates, THE SYSTEM SHALL discard that hand.

## Acceptance Criteria

- **R1** — No inference occurs before both resolve and VIDEO mode requests two hands.
- **R2** — 100 processed frames yield 100 increasing timestamps with no duplicate on repeated video time.
- **R3** — Two complete hands yield 42 unchanged landmarks and a mirrored preview by default. A single wrist moving 0.20 retains its ID. At 0.21 it receives a new ID and 04 starts with zero velocity.
- **R4** — A populated frame followed by an empty frame retains no previous points.
- **R5** — 250 ms passes normally and 251 ms flags a stall.
- **R6** — Repeated disposal and late model completion emit no events and leave no live tracks.
- **F1** — Zero media requests occur.
- **F2** — Denied, missing-device and model failures show distinct messages.
- **F3** — A malformed hand cannot enter filtering.

## Design

Camera owns the video, permission state and tracks. HandTracker exposes isReady, start, stop, onFrame and dispose. Load HandLandmarker in VIDEO mode with numHands=2. Prefer requestVideoFrameCallback and deduplicate by video time on the animation-frame fallback. Skip busy frames. Pass a monotonic timestamp in milliseconds to detectForVideo.

HandFrame carries timestampMs, hands (arrays of 21 normalized x,y and relative z landmarks), mirrored and stalled. Keep stable per-hand IDs alongside detections by pairing wrists one-to-one in ascending normalized 2D distance, breaking ties by prior ID then detection order. Only accept distances ≤0.20. Retire unmatched IDs immediately and assign fresh IDs to unmatched detections even without an intervening empty frame. Calibrate the gate against recorded swipes. Reset IDs after loss or a stall. Mirror only the preview with CSS. Release tracks and detector on disposal, including late permission or model completions.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 03. This revision contains specifications only.
- [unverified] Confirm the pinned detector API and measure the 30 fps target on a laptop.

## Tests

- `readyBeforeInference` (R1)
- `uniqueFrames` (R2)
- `rawHands` (R3)
- `emptyFrame` (R4)
- `stallBoundary` (R5)
- `disposeCapture` (R6)
- `insecureContext` (F1)
- `cameraError` (F2)
- `invalidHand` (F3)

Mutants to kill — flip raw x, reuse a stale hand, accept duplicate timestamps or mark exactly 250 ms stalled.

## Constraints

- Dependencies: Independent starting phase.
- Backward compatibility: 04 consumes HandFrame in raw top-left coordinates. Tracking is independent of 01 and 02.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- MediaPipe / MediaPipe Tasks Vision official docs (Google) — the HandLandmarker API, VIDEO
  running mode, and the 21-landmark hand model. Authoritative source for the tracking layer.
