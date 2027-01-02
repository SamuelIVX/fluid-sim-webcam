# Spec: Recording safety and specification consistency

## Objective

Bound the work required to open a motion file and keep existing work intact on failure. Give maintainers a single reference for deciding which recordings can be saved, opened and replayed.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/record/`
- Modifies: `panel.ts`, `serialize.ts`, `Recorder.ts`, `OfflineRenderer.ts` and `fluid.ts` in that directory, plus `gpu.html`, `src/gpuDemo.ts` and recording and mode tests. Add `limits.ts`, `test/record/limits.test.ts` and cases in `test/record/serialize.test.ts` and `test/browser/recording.spec.ts`.
- Update the README, [06](06-motion-recording-offline-rerender.md) and [07](07-simulation-mode-interface.md). Check the remaining active specs for contradictory claims about modes, timing and recording versions.
- Off-limits: CPU and GPU solvers (01–02), camera capture (03), mode equations (08–10) and encoder policy (06).

## Non-Goals

No new recording version, implicit migration, cloud storage, new export format or generic schema generator.

## Invariants

Only fully validated input replaces a clip. Both import paths preserve the original event order. Motion stays local. Recorded timing, the simulation seed and explicit control values determine replay independently of current UI settings.

## Requirements

1. WHEN a file is selected, THE SYSTEM SHALL check its byte size before reading either plain motion or a diagnostics envelope.
2. WHEN JSON is parsed, THE SYSTEM SHALL bound event count and total ticks before deep validation, replay iteration or graphics allocation.
3. WHEN recording approaches a limit, THE SYSTEM SHALL preserve the last complete in-policy tick and tell the user why capture stopped.
4. WHEN a supported clip is saved, THE SYSTEM SHALL allow the exported motion and diagnostics files to pass the same import policy.
5. WHEN validating versions 1–6, THE SYSTEM SHALL require the version selected by all recorded modes and features and validate each event against the mode active at that sequence position.
6. WHEN computing the playback step, THE SYSTEM SHALL use the reciprocal of the validated tick rate.
7. WHEN publishing the implementation, THE SYSTEM SHALL document the format in 06, correct the registry state in 07 and align the README and affected spec references.

## Failure Modes & Edge Cases

1. WHEN a file is empty, unreadable, malformed or over a limit, THE SYSTEM SHALL name the failing field or limit, provide a recovery action and preserve the previous clip and its unsaved status.
2. WHEN an import is pending, THE SYSTEM SHALL prevent competing imports and recording starts, including during a download or graphics recovery.
3. WHEN a version, envelope, mode, event order or parameter set is invalid, THE SYSTEM SHALL reject the file without changing the live simulation.
4. WHEN no complete tick fits, THE SYSTEM SHALL retain the previous clip and expose no empty replacement.

## Acceptance Criteria

- **R1–R2, F1** — For each independent cap L, exercise L−1, L and L+1. Accept otherwise valid inputs through L. A spy observes zero reads for oversized files and zero deep validations for excess counts. Cover padded UTF-8 and a tiny file claiming a huge duration.
- **R3–R4, F4** — At each cap, save and reopen both formats. Compare the full committed prefix, tick count and selected version. A rejected tick contributes no events or mode change. Include a clip with zero events and positive duration.
- **R5, F3** — Round-trip one fixture per mode and a mixed recording that returns to fluid. Reject an unknown version, incorrect version in either direction, duplicate sequence, mismatched settings and an out-of-range tick.
- **R6** — A 180-tick clip produces 180 steps of 1/60 s and three seconds of playback. Existing same-backend replay hashes agree.
- **R7** — The 06 table matches `recordingVersion` and the parameter validators. Each version has a valid example and a failing variation. The 07 registry lists all four production modes. Document legacy files that may exceed the new limits.
- **F1–F3** — After a failed replacement, the old clip downloads unchanged, the page-leave warning is preserved and another import succeeds. Saving during a delayed read never releases the import lock early.

## Refactor Baseline & Rollback

- Pre-Change Baseline: At `d89afcb`, `panel.ts` calls `input.text()` before checking size. Reproduce with a mocked oversized File whose reader records calls.
- Preserved Invariants: Version selection, strict field validation, input privacy, complete ticks and same-backend replay.
- Call-Site Migration: Share limits between capture, both downloads and the panel import path. Audit playback, serialization, diagnostics and offline render timing against 06.
- Rollback Criteria: Stop rollout on loss of a prior clip, a non-importable new download, an in-policy legacy regression or replay divergence. Keep byte rejection in place while correcting limits.

## Design

### Calibrate limits before enforcing them

Measure compact UTF-8 motion and diagnostics bytes, event counts and ticks for the published [motion fixture](../../evidence/motion.json), each mode, mixed switches, a long idle session and dense 21-landmark input. Include diagnostic metadata and multibyte characters. Record workload lengths, peak import memory, elapsed time and the chosen headroom in 06. Check in one inclusive limit table for file bytes, events and ticks with the measurements that justify it. Keep the timestamp safety bound as an additional ceiling. Unmeasured values must not become published limits.

Check `File.size` first. Parse once, select the recording or its diagnostics wrapper, then check safe integer tick count and array length before `validated`. Keep failures transactional and reset controls in the completion path. Never apply imported device metadata to local settings.

Count pending events as they arrive. Reserve enough serialized space for the final header and diagnostics metadata, including delimiters and escaping. Use incremental accounting so capture never serializes the entire growing recording per tick. Commit or discard a tick as a unit. Verify final UTF-8 size before download. Keep mode version selection tied to committed events.

### Recording contract to consolidate in 06

| Minimum version | Mode | Complete parameter keys |
| --- | --- | --- |
| 1 | fluid | solver, visc, diff, iters, decay, forceGain, radiusFrac, maxDelta, colorScheme, fixedColor |
| 2 | grayscott | du, dv, feed, kill, radiusFrac |
| 3 | physarum | count, sensorAngle, distance, turnAngle, stepSize, deposit, diffuse, decay |
| 4 | lsystem | minAngle, maxAngle, minSpread, maxSpread, minDepth, maxDepth |
| 5 | fluid with gradient | Same keys as v1 with a complete validated gradient in colorScheme |
| 6 | fluid with confinement | Optional vorticityStrength in addition to v1 or v5 parameters |

The exact file version is the highest minimum required by initial settings, mode entries and committed changes. Reject unsupported strengths, explicit zero defaults, redundant zero events and confinement in other modes. A positive committed strength requires v6 even if later disabled. Count the full serialized stops against the existing byte allowance. A separate [gradient preset](21-visual-customization.md) has a 4 KiB file limit and cannot load as motion. For example, fluid → Physarum → Gray–Scott uses 3. A file declaring 4 for that sequence fails. Document required top-level fields, timing and sequence constraints, settings ranges, optional control landmarks and diagnostics metadata. Incompatible future changes require a version decision, old-reader rejection cases and backward-reading fixtures before release.

## Current State

- [verified] At `d89afcb`, `serialize.ts` validates versions 1–4 and a literal 60 Hz. `fluid.ts` steps replay with a literal 1/60. Specs 08–10 already describe their individual version changes.
- [verified] A fluid-only `clip()` from `test/record/fixture.ts` passes `validated` as version 1. Changing only its version to 2, 3 or 4 triggers a mode mismatch. `Recorder.stop()` emits version 1 for a completed fluid-only tick.
- [verified] The 12 import-lock regression covers motion and diagnostic downloads during pending reads. The 07 current-state section still anticipates schema decisions that have shipped.
- [verified] [Calibration and limits](06-motion-recording-offline-rerender.md#recording-limits) cover all four modes, mixed switches, idle time, pointer and landmark streams. Current capture reserves 4 KiB for the wrapper and the widest tick count in its header.
- [verified] The browser regression rejects a file over 16 MiB and a diagnostics clip over 36,000 ticks. Both leave the unsaved clip available.
- [unverified] Import memory on physical phones remains unmeasured.

## Tests

- `importBoundaries (R1, R2, F1)`, `atomicCaptureLimit (R3, R4, F4)`
- `versionMatrix (R5, R7, F3)`, `recordedStep (R6)`, `failedReplacement (F1, F2, F3)`

Mutants to kill — accept L+1, reject L, read before checking bytes, count characters instead of UTF-8 bytes, omit wrapper overhead, use the final mode alone, commit a partial tick or release the import lock during a save.

## Constraints

- Dependencies: [06](06-motion-recording-offline-rerender.md), [07](07-simulation-mode-interface.md), [08](08-gray-scott-mode.md), [09](09-physarum-mode.md), [10](10-lsystem-mode.md), [12](12-green-engine-switch.md).
- Backward compatibility: Maintain versions 1–6 within documented limits. Never silently truncate imported data.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract), item 6.
