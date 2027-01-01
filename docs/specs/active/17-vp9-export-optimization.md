# Spec: Production VP9 export optimization

## Objective

Reduce time spent waiting for the VP9 encoder while keeping exports complete and cancellable. Compare the production writer against the measured single-frame implementation before enabling batching.

## Scope

- Package / Module: `fluid-sim-webcam` / offline video.
- Modifies: `src/record/media.ts`, `src/record/panel.ts`, `test/gpu/exportStudy.ts`, `test/gpu/export.spec.ts`, `test/gpu/exportFixture.ts` and `test/browser/recording.spec.ts`. Add `test/record/video.test.ts`, `test/gpu/vp9Baseline.ts` and `test/evidence/vp9.test.ts` and publish results in `docs/evidence/vp9/README.md`. Update [06](06-motion-recording-offline-rerender.md).
- Off-limits: simulation steps (02, 07), recording schema and limits (13), archived measurements (16).

## Non-Goals

Keep realtime VP9. Exclude new codecs, PNG changes, simultaneous exports and larger output sizes.

## Invariants

One tick produces one independently captured frame. Preserve 60 Hz timestamps, 12 Mbps, a keyframe every 60 ticks, output dimensions and the transactional file sink. The encoder owns at most three submitted frames awaiting consumption.

## Requirements

1. WHEN accepting a frame, THE SYSTEM SHALL capture the canvas before reuse, submit it once and close the caller's VideoFrame immediately, including on throw.
2. WHEN three submissions are pending, THE SYSTEM SHALL flush, check the packet sequence and await ordered mux writes before accepting a fourth.
3. WHEN finishing, THE SYSTEM SHALL drain any partial batch, verify the total, finalize once and close the file only on success.
4. WHEN a job terminates, THE SYSTEM SHALL release encoder, muxer and render resources and settle outstanding promises.
5. WHEN comparing writers, THE SYSTEM SHALL report time, peak RSS, decoded timing, bytes, quality and cancellation outcomes for each pair.

## Failure Modes & Edge Cases

1. WHEN output is missing, duplicated, reordered or mistimed, THE SYSTEM SHALL fail the export before file commit.
2. WHEN configuration, encoding, flushing, packet delivery, muxing or storage fails, THE SYSTEM SHALL propagate the first failure and prevent further submissions.
3. WHEN cancelled before file close starts, THE SYSTEM SHALL abandon pending work, abort the destination and ignore late callbacks without reporting success.
4. WHEN an abort or graphics loss occurs after file close starts, THE SYSTEM SHALL await close and report its actual success or failure.

## Acceptance Criteria

- **R1–R3, F1** — For lengths 1–6, verify packet order, peak outstanding count ≤3 and exactly one frame close each. Draw a distinct six-cell black-and-white strip per tick with only the cell at the zero-based tick index white. Decode every frame and check all six center patches against the expected tick using a luma midpoint threshold. Cover all three batch positions, the boundary between batches and both partial tails. Decode 120 and 180 frames at 2048² over 2 and 3 seconds respectively, within 1 ms of the expected timestamps and duration.
- **R4, F2–F3** — Inject failures and cancellation during encode, flush, slow write and finalization. Verify zero committed bytes in a new file, unchanged existing file, no unhandled rejection and zero remaining tracked resources.
- **R3–R4, F4** — Hold the file close promise pending and trigger playback context loss. Verify the job stays pending, Cancel and Escape cannot dismiss progress and neither stream abort nor a second close runs. Resolve close and expect success. Repeat with rejection and expect the close error even if it is named `AbortError`. Trigger loss just before close separately and verify abort with no close.
- **R5** — Require median paired time reduction ≥20% on the reference M4, every gain greater than the baseline time range and additional sampled peak RSS ≤32 MiB per pair. At ticks 39, 99 and 159 require each channel's mean absolute error against lossless output to be no greater than its paired baseline plus 0.1 on the 0–255 scale. Inspect the difference sheets and document artifacts.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `b195e46` and [nine VP9 trials](../../evidence/hardware/results.md). Reproduce with the [hardware commands](../../../CONTRIBUTING.md#hardware-studies).
- Preserved Invariants: `Frames.write/finish/abort`, 2048 per axis and 512 MiB estimated working storage.
- Call-Site Migration: keep `OfflineRenderer.render` and the panel's writer factory signature. Coordinate the renderer’s interruptible finish and the panel’s destination abort with the same per-job commit state. Pin the former writer in the test harness so "baseline" retains its original meaning.
- Rollback Criteria: if any gate fails or cannot be measured, retain batch size one as production default and publish the candidate results separately.

## Design

Keep a FIFO of expected timestamps and durations per batch. Copy encoded packets and metadata in callback order. Match every timestamp, reject extras immediately and check for missing packets after flush. Await each `source.add` in order. Only clear the batch after mux acceptance. Drain before finalizing even when the last write leaves one or two frames. Bound storage through slow writes and retain the first asynchronous failure.

Keep flush, packet writes and mux finalization interruptible. The panel owns destination abort and the writer owns encoder and mux cleanup. Make release idempotent.

For WebM, relay cancellation and context loss from the job controller to a per-export signal used by the renderer, writer and panel's stream abort handler. Wrap the sink's `close()` in the panel. Immediately before native close, synchronously check for prior abort, mark the job committing, detach the relay, disable Cancel and prevent Escape from dismissing the progress dialog. Keep that state through settlement. The renderer's `interruptible` race around `finish()` must observe only the relayed signal. Later aborts must neither win that race nor abort the stream. Wait for close before dismissing progress and use its result even if the original controller was aborted. Treat close rejection as a save error. Remove listeners on all exit paths.

Run three matched pairs in fresh Chrome processes, reversing order for pair two. Use [motion.json](../../evidence/motion.json), the Spec 16 scale, sampling interval and comparison window. Calculate reductions as 100 × (baseline − candidate) / baseline. Keep machine identity and raw samples alongside the comparison.

## Current State

- [verified] At `b195e46` the writer stores a single packet promise and flushes after every encode.
- [verified] The experimental three-frame path took 31.7–33.6% less time with roughly 9–14 MiB additional sampled RSS. Quality mode alone was inconclusive.
- [verified] The [production comparison](../../evidence/vp9/README.md) measured a 30.8% median reduction at `413eefc`. All six files decoded and all twelve abort trials released resources. The panel supplies the renderer with a relayed signal, so its existing interruptible finish requires no changes. The evidence command selects the writer through the test harness.
- [unverified] Gains outside M4 Chrome require measurements on other devices.

## Tests

- `batchBoundaries (R1–R3, F1)`, `decodedTickContent (R1–R3, F1)`, `contextLossDuringClose (R3–R4, F4)`, `slowMuxBackpressure (R2, F2)`, `abortEveryStage (R4, F2–F3)`, `decodedProductionPairs (R3, R5)`.
- Mutants to kill — submit a fourth frame, repeat a canvas with a new timestamp, let a late abort mask close, skip the tail, overwrite an unresolved packet, double-close a frame or commit after abort.

## Constraints

- Dependencies: [06](06-motion-recording-offline-rerender.md), [13](13-recording-safety.md), [16](16-hardware-performance.md).
- Backward compatibility: Existing recordings, renderer callers and PNG output retain their behavior. Hardware timing stays outside shared CI.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
