# Spec: Hardware validation and performance investigation

## Objective

Measure physical interaction and sustained performance on real devices. Use those measurements to decide whether tracking recovery, Gray–Scott validation or offline encoding warrants a change.

## Scope

- Package / Module: `fluid-sim-webcam` / `docs/evidence/` and hardware-only checks.
- Modifies: `scripts/evidence.mjs`, `test/gpu/trackingBenchmark.ts`, `test/gpu/chemistry.spec.ts`, `test/gpu/export.spec.ts`, `docs/evidence/README.md`, `CONTRIBUTING.md` and the README reference matrix.
- Add `docs/evidence/hardware/README.md` and sanitized per-run data under that directory. Update the corresponding Current State entries of 01–06 and 08–11 where evidence changes a claim.
- Off-limits: production worker policy (03), encoder defaults (06), simulation behavior (07–10) and hosted performance thresholds (00). Evaluate candidates in the harness. Any production change needs a measured case and an update to the owning spec.

## Non-Goals

No new backend, codec, platform promise or unconditional optimization. Hardware timing does not gate shared CI. Do not publish raw camera footage, identifiable hand traces, personal device IDs or private filesystem paths.

## Invariants

A physical measurement names the real device and capture method. Synthetic tests and software timestamps remain separate. Resources stay bounded, invalid chemical states never reach presentation and every successful export preserves all intended frames.

## Requirements

1. WHEN testing a real camera with consent, THE SYSTEM SHALL record detection, identity continuity, lost input, reacquisition and correct mode response under each condition below.
2. WHEN measuring physical response, THE SYSTEM SHALL report mouse and hand results separately, including missed responses and the capture rate.
3. WHEN tracking stalls, THE SYSTEM SHALL measure timeouts, cleanup and restart behavior before recommending any change to 03.
4. WHEN profiling Gray–Scott, THE SYSTEM SHALL separate the inspection pass, synchronization cost and completed frame time while testing first-invalid-tick detection.
5. WHEN profiling export, THE SYSTEM SHALL compare the current VP9 path with supported alternatives using the same pinned recording and output dimensions.
6. WHEN reporting platform support, THE SYSTEM SHALL identify each browser/device pairing, capability outcome, fallback, measured performance and remaining unknowns.
7. WHEN publishing results, THE SYSTEM SHALL link each claim to reproducible inputs, raw measurements, environment metadata and a pass, fail, unsupported or unverified disposition.

## Failure Modes & Edge Cases

1. WHEN consent, a device, an external camera or required metadata is missing, THE SYSTEM SHALL identify the missing evidence and exclude it from comparisons.
2. WHEN a gesture has no visible response, THE SYSTEM SHALL count the attempt as a failure and retain its trial number.
3. WHEN hardware acceleration, blending, camera permission, codecs or file APIs are unavailable, THE SYSTEM SHALL report the failed capability and exercise the remaining usable path.
4. WHEN a candidate changes results, leaks resources, displays invalid state, loses frames or breaks cancellation, THE SYSTEM SHALL disqualify it regardless of throughput.
5. WHEN measurements vary across trials or a candidate lacks reproducible benefit, THE SYSTEM SHALL publish that outcome and retain the existing behavior.

## Acceptance Criteria

- **R1** — Record one- and two-hand runs under ordinary and dim light, partial occlusion, crossed paths, rapid swipes and exit/re-entry. Report attempts, correct detections, ID swaps and reacquisition delay. Check the 0.20 wrist gate against annotated swipes. Demonstrate drawing, chemical seeding, swarm steering and plant gesture control. Verify drag takeover, return to hand input and camera stop/restart.
- **R2, F2** — Collect 20 isolated swipes per input type on the reference laptop with hand or mouse and display visible together at ≥120 fps. Report successful count out of 20, misses, median, P95 and maximum. Evaluate the hand median against the strict under-100 ms target. A run with misses cannot earn an unqualified pass.
- **R3** — Report timeout frequency per active minute, loss events, released tracks, stale results and manual retry success for normal use, hidden-tab return and constrained operation. A deliberately blocked worker still terminates, releases the camera and permits retry.
- **R4** — Publish median, P95 and P99 for matched 256² and 512² runs with and without active controls. Inject a known invalid concentration at a specified tick. The guard reports that exact tick before presentation, including between proposed inspection intervals.
- **R5** — Verify the [11 motion fixture](../../evidence/motion.json) decodes to 180 distinct presentation timestamps, 2048² output and 3.00 s within 1 ms. Compare elapsed time, peak memory, file bytes and matched-frame visual quality. Cancel during encoding and pending writes. No partial success or live resource leak is allowed.
- **R6, F3** — Every platform below has a row for the relevant input, simulation and export checks. Repeat the 02 completed-frame target of ≤16.6 ms at 512² on the reference laptop and evaluate 09 R7 at one million agents against ≤33.33 ms on the verified desktop. Report any misses as measured.
- **R7, F1, F4–F5** — Recompute summary rows from retained samples. Results link to commands, settings, revision and raw data. A missing device remains explicitly unverified. An incomplete matrix may be published with gaps, but cannot establish full hardware acceptance.

## Refactor Baseline & Rollback

- Pre-Change Baseline: [11 evidence](../../evidence/README.md) records M4 results and the pinned replay. Re-run the unchanged production path on each target before comparisons. Historical data alone cannot establish a speedup.
- Preserved Invariants: 03 queue ownership, 06 transactional outputs, 08 stability detection, 11 completed-work timing and 15 integrity checks.
- Call-Site Migration: Extend only opt-in hardware commands and reporting. Keep original artifact names and baseline samples intact. Production callers remain unchanged.
- Rollback Criteria: Discard unsafe candidates, retain the baseline and publish the failure reason. Withdraw misidentified comparisons and rerun with a clean revision.

## Design

### Platform matrix

| Target | Required observations |
| --- | --- |
| Apple M4 / macOS / Chrome | Repeat the fluid baseline, physical response, all modes, tracking and export |
| Fedora / Radeon / Chrome | Verify actual CPU, GPU and driver first. Repeat fluid, tracking, Gray–Scott, Physarum R7, plant line quality and export |
| iOS / Safari and Android / Chrome | Real touch, permission flows, camera, orientation, WebGL2, sustained cadence, recovery and export availability on each |
| Desktop Firefox and Safari | Record host OS and device. Check manual input, permissions, mode availability, playback, codecs, downloads and fallback |

Use the README reference configurations and record deviations separately. For each available phone, run ten continuous minutes with the same scene and settings, separately for pointer and camera input. Compare first and last minute cadence, dropped ticks, inference times and observable thermal warnings. Record power state and interruptions. Avoid attributing a slowdown to heat without supporting measurements.

### Capture and comparison

Get consent before personal capture. Keep footage local, use anonymous trial IDs and publish only reviewed measurements. Count frames from first motion to first corresponding new dye on screen. Convert with `1000 × frame difference / capture fps`. Report frame resolution and nearest-rank statistics for observed responses. If none respond, report unavailable latency and all misses. Retain inference-only, capture-to-result and capture-to-submission timestamps in separate columns.

For completed-frame comparisons, precompute identical input streams and use 60 warmups and 300 measured samples per run unless an owning spec defines its own protocol. Preserve the 09 protocol for R7. Include all required synchronization. Record revision, browser, CPU, GPU, OS, driver, memory where available, grid, canvas, precision, seed or fixture digest, capture settings and tracking state. Keep unavailable metadata explicit.

### Decision rules

- **Tracking** — Separate the 251 ms loss signal from the two-second worker deadline. Compare actual user-impacting stalls with synthetic failures. Consider at most one controlled restart only after reproducible failures in ordinary sessions. Require termination of the prior worker, rejection of late messages, one active plus one pending frame, no restart after explicit stop and a bounded fallback to manual retry.
- **Gray–Scott** — Run matched diagnostic variants with chemistry alone, chemistry plus inspection and the full readback. Record host wait separately. Use GPU timer queries only when supported and valid. The unguarded variants are measurement controls only. A delayed check must prevent invalid presentation and retain the exact failing tick.
- **Export** — Compare realtime and quality modes, then separately test a bounded queue with explicit frame ownership. Hold codec, bitrate, source, scale and timing fixed. Decode every frame. Compare matching frames against lossless output using per-channel absolute error and inspect the same selected frames. Report memory measurement method and its limitations.
- **Decision** — Alternate baseline and candidate order over at least three matched pairs on each available reference machine. Publish individual results and run-to-run variation. Recommend a change only when the primary metric improves consistently beyond baseline variation and correctness, memory and quality checks hold. Report ambiguous cases as inconclusive.

## Current State

- [verified] New measurements include [Spec 20](20-performance-regression.md) sidecars for offline comparison. Retained historical reports remain readable and lack the pairing metadata required by the new command.

- [verified] M4 Chrome trials cover completed frames, synthetic recovery, guard cost and VP9. Hardware acceptance remains partial. See the [hardware study](../../evidence/hardware/README.md).
- [verified] The existing report separates synthetic tracking from physical latency. The M4 clip and field evidence do not establish mobile, Radeon or live hand performance.
- [verified] Spec 03 defines termination and manual retry. Spec 08 checks each tick before display. The Spec 16 baseline flushed each frame. [17](17-vp9-export-optimization.md) retains that writer as a test fixture and batches production exports.
- [unverified] Physical results, second-device measurements, mobile endurance and hidden-tab recovery remain open.

## Tests

- `cameraConditions (R1, F1)`, `physicalResponse (R2, F1, F2)`, `workerRecoveryStudy (R3, F4)`
- `chemistryInspectionCost (R4, F4)`, `exportTradeoffs (R5, F4)`, `deviceMatrix (R6, F3)`, `evidenceRecalculation (R7, F1, F5)`

Mutants to kill — silently omit misses, accept exactly 100 ms, substitute software timestamps, label a synthetic input as physical, record submission as completion, skip the first invalid tick or accept a missing decoded frame.

## Constraints

- Dependencies: [01](01-cpu-reference-solver.md), [02](02-gpu-webgl2-port.md), [03](03-webcam-hand-tracking.md), [04](04-input-smoothing-coordinate-transform.md), [05](05-force-injection-dye-rendering.md), [06](06-motion-recording-offline-rerender.md), [08](08-gray-scott-mode.md), [09](09-physarum-mode.md), [10](10-lsystem-mode.md), [11](11-evidence-artifact.md) and [15](15-ci-integrity-verification.md).
- Backward compatibility: Preserve existing reproduction commands and reference fixtures. Store new runs separately.
- Oracle Contract: [Reference configurations](../../../README.md#reference-configurations) and [Differential Oracle Contract](../../../README.md#differential-oracle-contract).
