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
  - `src/tracking/inference.worker.ts` and `test/tracking/scheduling.test.ts`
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

HandFrame timestamps increase strictly. Each processed video frame in the active session emits once, including empty detections.

## Requirements

1. WHEN capture starts, THE SYSTEM SHALL wait for permission and detector readiness.
2. WHEN video advances, THE SYSTEM SHALL emit one result per processed frame.
3. WHEN hands appear, THE SYSTEM SHALL emit raw coordinates and the preview mirror flag.
4. WHEN detection is empty, THE SYSTEM SHALL emit an empty hands list.
5. WHEN a gap exceeds 250 ms, THE SYSTEM SHALL flag the next frame as stalled.
6. WHEN capture ends, THE SYSTEM SHALL stop tracks, callbacks and inference.
7. WHEN multiple wrists are eligible, THE SYSTEM SHALL preserve the maximum number of valid identities.
8. WHEN capture outruns detection, THE SYSTEM SHALL bound queued work and preserve capture timestamps.
9. WHEN camera access is offered, THE SYSTEM SHALL explain local processing and start only on explicit opt-in.

## Failure Modes & Edge Cases

1. WHEN the page lacks a secure context, THE SYSTEM SHALL show the HTTPS requirement before requesting access.
2. WHEN permission, hardware or model loading fails, THE SYSTEM SHALL show the specific failure and release resources.
3. WHEN a detection has missing or nonfinite coordinates, THE SYSTEM SHALL discard that hand.
4. WHEN the tracking worker fails or stalls, THE SYSTEM SHALL stop the failed session and notify the app that pointer input is available.

## Acceptance Criteria

- **R1** — No inference occurs before both resolve and VIDEO mode requests two hands.
- **R2** — 100 processed frames yield 100 increasing timestamps with no duplicate on repeated video time.
- **R3** — Two complete hands yield 42 unchanged landmarks and a mirrored preview by default. A single wrist moving 0.20 retains its ID. At 0.21 it receives a new ID and 04 starts with zero velocity.
- **R4** — A populated frame followed by an empty frame retains no previous points.
- **R5** — 250 ms passes normally and 251 ms flags a stall.
- **R6** — Repeated disposal and late model completion emit no events and leave no live tracks.
- **R7** — At equal y, old x=(0.10,0.25) and new x=(0.20,0.40) retain both IDs in order, including when detection order reverses.
- **R8** — A burst retains at most one pending frame beyond the active frame and emits no obsolete results after restart.
- **R9** — Network and storage inspection across capture and stop finds no uploaded or persisted frames or uploaded landmarks.
- **F1** — Zero media requests occur.
- **F2** — Denied, missing-device and model failures show distinct messages.
- **F3** — A malformed hand cannot enter filtering.
- **F4** — A crash or blocked worker releases frames, emits loss once, leaves pointer rendering responsive and permits manual retry after termination.

## Design

Camera owns the video, permission state and tracks. HandTracker exposes isReady, start, stop, onFrame and dispose. Load HandLandmarker in VIDEO mode with numHands=2. Prefer requestVideoFrameCallback and deduplicate by video time on the animation-frame fallback. Replace pending work while busy. Pass a monotonic timestamp in milliseconds to detectForVideo.

HandFrame carries timestampMs, hands (arrays of 21 normalized x,y and relative z landmarks), mirrored and stalled. Keep stable per-hand IDs alongside detections by scoring complete candidate assignments as described below. Only accept distances ≤0.20. Retire unmatched IDs immediately and assign fresh IDs to unmatched detections even without an intervening empty frame. Calibrate the gate against recorded swipes. Reset IDs after loss or a stall. Mirror only the preview with CSS. Release tracks and detector on disposal, including late permission or model completions.

Enumerate every partial one-to-one assignment, including empty and unmatched cases. Compare by descending match count, ascending sum of Euclidean distances and then lexicographic (prior ID, detection index) pairs sorted by prior ID. Reject edges above the gate before scoring.

Run production inference in a dedicated worker. The owning page enforces the two-second deadline per dispatched frame, terminates a hung worker and releases camera resources. If worker startup fails, keep pointer controls available. Restrict the throttled 30 Hz main-thread path to a separate benchmark. Keep only the newest pending frame, close replaced frame objects and discard results from earlier sessions. Detect loss after more than 250 ms without a fresh result and reset identity on reacquisition. Publish one inactive transition per outage and ignore late results captured before it. Serve the model locally on demand. Explain recording of motion separately from video capture.

## Current State

- [verified] A forced worker timeout released the generated track and manual retry succeeded. Native hidden-tab return remains open. See the [hardware study](../../evidence/hardware/README.md).
- [verified] MediaPipe Tasks Vision 1.5.0 uses VIDEO mode with two hands, a local versioned float16 model and module WASM. The CPU demo offers an optional mirrored preview. A browser run with synthetic video measured about 7 KiB before opt-in and 9.4 MiB of deferred assets. It observed only same-origin GET requests and no local storage, session storage, IndexedDB or Cache Storage entries. Camera and inference failure tests cover track release and manual restart.
- [verified] In headless Chrome 159 on the README M4, the [comparison fixture](../../../CONTRIBUTING.md#tracking-checks) detected both hands in 150 of 150 measured frames on each path. Worker inference delivered 29.94 results/s and 60.07 rendered frames/s with a 17.4 ms p95 frame interval. Throttled main-thread inference delivered 30.00 results/s and 33.60 rendered frames/s with a 34.1 ms p95 frame interval. The worker reached approximately the target cadence and stayed slightly below a strict 30 results/s. These measurements use a translated still image.
- [unverified] Live-camera throughput, lighting and occlusion behavior, and the 0.20 wrist gate on recorded swipes still need a consenting camera session. The threshold and exact-boundary tests remain unchanged.

## Tests

- `readyBeforeInference` (R1)
- `uniqueFrames` (R2)
- `rawHands` (R3)
- `emptyFrame` (R4)
- `stallBoundary` (R5)
- `disposeCapture` (R6)
- `maximumWristMatches` (R7)
- `boundedInference` (R8)
- `localCapture` (R9)
- `insecureContext` (F1)
- `cameraError` (F2)
- `invalidHand` (F3)
- `workerFailure` (F4)

Mutants to kill — flip raw x, reuse a stale hand, accept duplicate timestamps or mark exactly 250 ms stalled, take the nearest pair first, drop an exact-gate match, emit a late result.

## Constraints

- Dependencies: [00-project-foundation.md](00-project-foundation.md)
- Backward compatibility: 04 consumes HandFrame in raw top-left coordinates. Tracking is independent of 01 and 02.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- MediaPipe / MediaPipe Tasks Vision official docs (Google) — the HandLandmarker API, VIDEO
  running mode, and the 21-landmark hand model. Authoritative source for the tracking layer.
