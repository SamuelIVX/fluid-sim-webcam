# Spec: Performance regression and resource profiling

## Objective

Compare repeatable benchmark runs and detect resource leaks across exports and mode changes. Give reviewers enough information to distinguish a regression from a noisy or incompatible sample.

## Scope

- Package / Module: `fluid-sim-webcam` / reproducible measurement tools.
- Modifies: `scripts/evidence.mjs`, `src/evidence/perfHarness.ts`, `test/gpu/evidence.ts`, `test/gpu/exportStudy.ts` and `CONTRIBUTING.md`. Include actual tracking precision in `test/gpu/trackingBenchmark.ts`. Add `scripts/comparison.ts`, `test/gpu/ownership.ts`, `test/gpu/lifecycle.ts`, `scripts/compare-evidence.mjs`, `test/evidence/comparison.test.ts` and `test/gpu/lifecycle.spec.ts`. Update [11](11-evidence-artifact.md) and [16](16-hardware-performance.md).
- Off-limits: simulation defaults, production instrumentation policy (19), historical evidence and hosted timing gates (00, 15).

## Non-Goals

No cloud dashboard, background telemetry, generic benchmark framework or hardware timing threshold in shared CI.

## Invariants

Preserve individual observations, identities and units. Only compare the same workload on equivalent equipment. A faster run with incorrect output fails correctness review.

## Requirements

1. WHEN collecting evidence, THE SYSTEM SHALL retain a versioned run identity, fixture digest or seed, raw observations, correctness results and resource counts.
2. WHEN given a baseline and candidate, THE SYSTEM SHALL validate both, pair by workload and pair number, and report per-run results plus median, P95 and P99 where samples permit.
3. WHEN measurements are comparable, THE SYSTEM SHALL classify consistent median and tail regressions separately and expose absolute and percentage differences.
4. WHEN repeatedly switching modes or exporting, THE SYSTEM SHALL verify release of application-owned resources on success, failure, cancellation and disposal.
5. WHEN running shared CI, THE SYSTEM SHALL test comparisons against fixed artifacts and exercise deterministic lifecycle checks independently of hardware timings.

## Failure Modes & Edge Cases

1. WHEN a sample is missing, malformed, nonfinite, duplicated or inconsistent with counts or hashes, THE SYSTEM SHALL reject the artifact and identify the field.
2. WHEN machine or workload identities differ, THE SYSTEM SHALL explain every mismatch and suppress comparative percentages.
3. WHEN a baseline is zero, paired evidence is incomplete or variation masks a change, THE SYSTEM SHALL return an inconclusive comparison for that metric.

## Acceptance Criteria

- **R1–R2, F1–F2** — Recalculate fixtures from raw samples. Alter each identity field individually. Accept a different revision with matching conditions. Reject nonmatching units, fixture, renderer, settings or protocol.
- **R3, F3** — Verify exact 10% median and 15% P95 increases do not trigger a flag. Test above-threshold increases, inconsistent direction, wide variation, zero baseline and missing pairs.
- **R4–R5** — Cycle all supported modes 20 times and run ten short exports alternating completion and cancellation. Inject initialization and write failures separately. Require return to the idle ownership baseline after each cycle and zero live owned resources after final teardown.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `npm test -- --maxWorkers=2 test/evidence` and [retained Spec 16 data](../../evidence/hardware/README.md).
- Preserved Invariants: original reproduction commands, immutable historical measurements and explicit device provenance.
- Call-Site Migration: add versioned sidecar files to new evidence runs. Keep current readers and snapshots. Label legacy runs with missing metadata ineligible for automated comparison.
- Rollback Criteria: withdraw the comparison command if mismatches pass or results cannot be reconstructed. Preserve raw artifacts and lifecycle assertions.

## Design

Run `node scripts/compare-evidence.mjs baseline.json candidate.json` offline. Emit JSON to stdout with status, reasons, pair count, per-run metrics and deltas. Exit 0 for valid reports including advisory flags, 1 for invalid inputs or failed correctness checks and 2 for incompatible comparisons. Never overwrite inputs.

Record revision, protocol, CPU, GPU, driver, RAM, OS and browser build, backend, precision, canvas, grid, mode, settings, tracking state, fixture, warmup/sample counts, run order and memory method. Use integer microseconds for timing samples and bytes for storage. Keep measured RSS distinct from estimated allocation. Validate metadata with the existing schema tooling.

Cover the CPU grid sweep, completed WebGL2 fluid frames, guarded chemistry, fixed-population swarm, plant geometry and rendering, tracking, export duration, bytes, quality, memory and cold/warm switching. Report scalar outcomes directly. Report per-run percentiles for timing series using nearest rank. Collect at least three matched pairs, alternating which build runs first. For lower-is-better timing metrics compute 100 × (candidate − baseline) / baseline. Flag when all pairs worsen by more than the applicable threshold and each absolute increase exceeds the baseline range. Label conflicting or noise-sized changes inconclusive and otherwise report no detected regression. P99 is descriptive. Use test-only allocation and release counters for GL objects, workers, tracks, frames, encoders and writers. Do not infer leaks solely from RSS.

## Current State

- [verified] The existing evidence tests recompute historical tables and validate clip and fixture identities.
- [verified] Spec 16 records process RSS with limitations and uses paired VP9 experiments.
- [verified] The [offline comparison](../../../CONTRIBUTING.md#compare-performance-evidence) recomputes per-run statistics, rejects bad counts and digests, and suppresses deltas across incompatible conditions.
- [verified] The Chromium lifecycle tests exercise 20 cycles through all modes, ten alternating export outcomes, separate initialization and write failures and two synthetic camera shutdown paths. Counts cover application ownership. MediaPipe's private offscreen canvas is outside this scope.
- [unverified] Performance changes across production revisions and additional physical devices still require matched measurement.

## Tests

- `recalculateRuns (R1–R2, F1)`, `rejectMixedHosts (R2, F2)`, `pairedThresholds (R3, F3)`, `disposeEveryCycle (R4–R5)`.
- Mutants to kill — compare SwiftShader to hardware, accept a duplicate pair, change strict thresholds to inclusive, ignore an unreleased object or pool timings across hosts.

## Constraints

- Dependencies: [11](11-evidence-artifact.md), [15](15-ci-integrity-verification.md), [16](16-hardware-performance.md), [17](17-vp9-export-optimization.md), [18](18-gpu-capabilities-degradation.md), [19](19-performance-diagnostics.md).
- Backward compatibility: Reference measurements remain machine-specific. Software rendering verifies behavior only.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
