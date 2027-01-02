# Spec: Real-time performance diagnostics

## Objective

Let users inspect frame cadence, simulation load, tracking and export progress during ordinary use. Keep observations separate from simulation decisions and reproducible hardware evidence.

## Scope

- Package / Module: `fluid-sim-webcam` / live timing and local presentation.
- Modifies: `index.html`, `gpu.html`, `src/style.css`, `src/main.ts`, `src/gpuDemo.ts`, `src/app/FluidApp.ts`, `src/tracking/inference.worker.ts`, `src/tracking/types.ts`, `src/tracking/HandTracker.ts`, `src/record/panel.ts` and `src/evidence/perfHarness.ts`. Share the browser panel and download helper in `src/app/`, pass optional timing through `src/trackingPanel.ts` and `src/tracking/scheduling.ts`, and reuse the storage calculation from `src/record/OfflineRenderer.ts`. Add `src/app/performance.ts`, `test/app/performance.test.ts` and `test/browser/performance.spec.ts`.
- Off-limits: solver passes (01–02), scheduling policy (03), recorded events and diagnostic wrappers (06, 13), adaptive controls (24).

## Non-Goals

Exclude physical latency estimates, automatic tuning, field inspection and continuous device fingerprinting. Detailed field views belong to 23.

## Invariants

Observation is optional and read-only. Disabled diagnostics add zero GPU passes. A frame interval includes browser scheduling and must be labelled separately from CPU submission or completed GPU time.

## Requirements

1. WHEN a user opens Performance, THE SYSTEM SHALL show a bounded history, FPS, frame interval median/P95/P99, executed ticks/s and dropped ticks.
2. WHEN a workload changes, THE SYSTEM SHALL show backend, mode, grid, selected precision, capabilities, estimated working storage and applicable settings including fluid sweeps or swarm population.
3. WHEN tracking or export is active, THE SYSTEM SHALL report inference duration, result frequency, capture-to-submission delay or export progress, throughput and remaining time as applicable.
4. WHEN resetting, changing engine or mode, or crossing a visibility interruption, THE SYSTEM SHALL start a clean timing window.
5. WHEN downloading a summary, THE SYSTEM SHALL require an explicit action and produce only local aggregate statistics with units and measurement scope.
6. WHEN closed, THE SYSTEM SHALL detach optional observations and stop graph and statistics refresh.

## Failure Modes & Edge Cases

1. WHEN elapsed time is zero, clocks regress, data are missing or timer queries are disjoint, THE SYSTEM SHALL discard invalid samples and mark unavailable metrics explicitly.
2. WHEN the window fills, THE SYSTEM SHALL overwrite the oldest sample and keep the most recent 300 per series.
3. WHEN a job is cancelled or tracking stops, THE SYSTEM SHALL clear associated rates and estimates without changing recording state.

## Acceptance Criteria

- **R1–R2, F1–F2** — Feed 301 known intervals, check the last 300 against nearest rank and verify no more than four automatic display updates per second. Check no misleading zero for unavailable values.
- **R3–R4, F1, F3** — Pause, hide, switch modes and resume. No gap enters the next window. Cancel an export before the first completed frame. ETA remains unavailable.
- **R5–R6** — Compare same-backend recordings and field hashes with diagnostics on and off using identical tick inputs. Inspect downloads and requests for zero images, landmarks, recordings, device identifiers or network transmission. Verify keyboard control, text equivalents and reduced motion.
- **R1, R6** — On the M4 compare three alternating on/off pairs with the Spec 11 512² display workload, 60 warmups and 300 intervals each. Median paired overhead must be ≤5%. Count zero extra draw calls or readbacks with the panel closed.

## Refactor Baseline & Rollback

- Pre-Change Baseline: [Spec 16 cadence and tracking](../../evidence/hardware/results.md) at the documented revisions. Collect fresh matched runs with the same fixture.
- Preserved Invariants: tick scheduling, input ordering, camera opt-in and deterministic playback.
- Call-Site Migration: attach optional observers at the live clock, worker result, display submission and export progress callbacks. Keep `diagnostics()` unchanged.
- Rollback Criteria: disable the panel and remove observers if trajectories differ, sample counts grow without bound or overhead exceeds budget.

## Design

Use a collapsed native disclosure with the existing green styling on both pages. Give the history graph a text summary and disable animation under reduced motion. Keep continuously changing counters out of live announcement regions.

Use monotonic timestamps and a fixed ring per series. Use nearest rank at index ceil(p × count) − 1 on sorted copies. Divide counts by observed active seconds. Track actual dropped intervals through the clock callback. Reset on pause and resume. Record inference duration on the worker clock and compute capture-to-submission on the main clock from the consumed frame's original timestamp. Never subtract clocks with unrelated origins. Leave missing correlations unavailable. Avoid synchronous readbacks. Accept optional GPU timing only after valid asynchronous completion.

Compute export frames per active second and remaining frames divided by that positive rate. Label memory as a working-storage estimate using existing allocation accounting. Download a separate versioned JSON summary with mode, grid, sample counts, aggregate values and units. Exclude raw timestamps, renderer identifiers and user input.

## Current State

- [verified] `FluidApp` exposes dropped-tick discontinuities. The existing motion diagnostics wrapper contains a recording and explicitly supplied device details.
- [verified] The evidence harness separates tracking timings from physical response measurements.
- [verified] CPU and WebGL2 expose local aggregates while Performance is open. The observer parity fixture compares recordings, full velocity and dye fields, draws and readbacks at the same tick inputs.
- [verified] Apple M4, Chrome via ANGLE Metal. Run `GPU_HARDWARE=1 PERFORMANCE_BUDGET=1 npm run test:gpu -- -g 'observerParity|tickAssignment'`. Each arm uses the Spec 11 display fixture (512² grid, 1920 × 1080 display, 60 warmups and 300 completed intervals). The initial paired median overhead was 0%. After adjusting the chart spacing and renderer checks, the final repeat measured −2%. Both passed the 5% budget. The small negative difference is consistent with run-to-run variation. This measures the observer on that workload only.

- [unverified] Other hardware and browser combinations remain open. Live metrics omit optional GPU timing. The benchmark uses the existing completion fence.

## Tests

- `rollingCadence (R1, F1–F2)`, `workloadMetrics (R2–R3, F3)`, `visibilityReset (R4)`, `privateSummary (R5)`, `observerParity (R6)`.
- Mutants to kill — retain a 301st sample, sort the live ring, include a hidden interval, divide by zero, leak a frame or refresh at display frequency.

| Order | Closed median (ms) | Open median (ms) | Change |
| --- | ---: | ---: | ---: |
| Closed then open | 5.0 | 5.0 | 0% |
| Open then closed | 5.0 | 5.0 | 0% |
| Closed then open | 5.0 | 5.1 | +2% |
| Repeat · closed then open | 5.0 | 4.8 | −4% |
| Repeat · open then closed | 5.0 | 4.9 | −2% |
| Repeat · closed then open | 4.8 | 4.8 | 0% |

## Constraints

- Dependencies: [03](03-webcam-hand-tracking.md), [05](05-force-injection-dye-rendering.md), [11](11-evidence-artifact.md), [16](16-hardware-performance.md), [18](18-gpu-capabilities-degradation.md).
- Backward compatibility: Keep motion diagnostic imports, current browser transfer budgets and worker messages usable with diagnostics off.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
