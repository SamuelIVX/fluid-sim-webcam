# Spec: Field diagnostics, benchmarks and demonstration

## Objective

Document the solver fields and throughput. Publish a reproducible comparison and a high-resolution replay.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/evidence/` + `docs/evidence/`
- Modifies (creates):
  - `src/evidence/FieldVisualizer.ts` — render any solver field to a labeled heatmap panel
  - `src/evidence/perfHarness.ts` — timed sweeps (grid × framerate, CPU vs GPU), CSV emit
  - `src/evidence/contactSheet.ts` — compose the four-buffer panel image
  - `docs/evidence/README.md` — the writeup (embeds images, table, video link)
  - `test/evidence/perfHarness.test.ts`, `test/evidence/fieldVisualizer.test.ts`
  - `test/evidence/benchmarkInput.test.ts` — workload identity and ordering
- Off-limits:
  - `src/gpu/GpuFluidSolver.ts`, `src/cpu/solver.ts` — owned by `02`/`01`; the harness reads their
    fields via existing accessors, it does not modify solver internals.
  - `src/record/OfflineRenderer.ts` — owned by `06`; the demo video reuses it, does not fork it.

## Non-Goals

- No new simulation behavior or shaders.
- No CI-blocking perf gate (perf numbers are hardware-dependent evidence, run on target hardware).
- No automated video editing beyond concatenating the offline-rendered clip(s).

## Invariants

All panels refer to the same tick. Timings include completed work and exclude diagnostic readback.

## Requirements

1. WHEN a frame is captured, THE SYSTEM SHALL label four panels with field and tick.
2. WHEN projection is measured, THE SYSTEM SHALL report both residuals.
3. WHEN a sweep runs, THE SYSTEM SHALL emit CSV and a table for every size.
4. WHEN CPU throughput falls below one fps, THE SYSTEM SHALL retain the row with a below-floor label.
5. WHEN both timings qualify, THE SYSTEM SHALL publish CPU ms divided by GPU ms and device identity.
6. WHEN a clip is published, THE SYSTEM SHALL render the saved input offline.
7. WHEN the report is assembled, THE SYSTEM SHALL link artifacts to requirements.
8. WHEN a timing run starts, THE SYSTEM SHALL identify and reproduce the exact workload across grids and backends.
9. WHEN a combined timing run completes, THE SYSTEM SHALL report median, P95, P99, tick throughput, inference delay and input response.

## Failure Modes & Edge Cases

1. WHEN timing is invalid or hardware identity is masked, THE SYSTEM SHALL mark unavailable values explicitly.
2. WHEN an export or snapshot fails, THE SYSTEM SHALL report incomplete evidence.
3. WHEN the fixture or environment cannot be identified, THE SYSTEM SHALL mark results incomplete and exclude comparisons.

## Acceptance Criteria

- **R1** — One fixture yields four matching tick IDs.
- **R2** — The README fixture reduces peak absolute divergence within the respective 01 and 02 limits at 40 sweeps.
- **R3** — All five rows report median ms and fps=1000/ms where measured.
- **R4** — A 1100 ms median yields n/a and no speedup.
- **R5** — 20 ms versus 5 ms yields 4× with machine details.
- **R6** — Decoded dimensions exceed live dimensions and duration matches capture.
- **R7** — Each panel, table and video has a working link and spec reference.
- **R8** — At each grid size both backends independently match all 360 canonical events and each other. Changing the x increment from 7 to 8 on both backends must fail at tick 1.
- **R9** — Each reference run distinguishes solver-only, display and live tracking costs and reports the physical response target separately.
- **F1** — A zero duration produces no ratio and masked devices carry browser details.
- **F2** — A missing frame blocks a complete report.
- **F3** — Reject missing revision, device or source identity. A seeded generator without its seed fails. A fixed fixture with a versioned reference and matching digest qualifies without a seed. A missing or mismatched digest fails.

## Design

FieldVisualizer requests captureFields from 01 or 02 before the selected tick, reads the retained copies afterward and releases them once the panels are built. It captures speed, divergence before the second projection, pressure and recomputed divergence afterward. Use a common signed scale for both divergence panels.

runPerfSweep uses 64, 128, 256, 512 and 1024 square interiors. Run identical normalized inputs on both solvers with Jacobi 30, 60 warmup ticks then 300 measured ticks per size. Synchronize GPU completion before stopping each timer. Compare solver ticks excluding display. Report end-to-end display timing separately for 02. Record backend, device, browser, precision, sample count and revision. Link the demo fixture and settings in docs/evidence/README.md.

### Canonical input

Set inputSource to {kind: seeded-impulse-stream, version: 1, seed: 17}. Reset fields and generator before each size and backend. For k=0…359 set x=((17+7k) mod 64 + 0.5)/64 and y=((17+11k) mod 64 + 0.5)/64. At zero-based cell (floor(Nx),floor(Ny)) apply one impulse of (N/128, N/256) cells/s and unit scalar dye (red on GPU). Precompute inputs outside timing. Use README parity parameters except grid size and this workload. Warm up ticks 0–59, then measure 60–359 without resetting. The first normalized point is (17.5/64,17.5/64). Link the versioned generator, revision and exact settings separately from the demo recording.

The test must not call the production generator for its expected values. Start integer residues at (17,17), add (7,11) modulo 64 after each event and independently derive centers, cell indices, impulse, dye and warmup flag. Check each backend against this sequence before comparing them. At tick 1 the expected center is (24.5/64,28.5/64).

Supplement with labeled runs from rest, a single central impulse, a circular stroke, alternating fast swipes, a consented recorded session, the 01 stress run, active tracking and 06 offline replay. For generated inputs publish the generator ID, version and seed. For fixed tick-indexed inputs publish the fixture reference, version and digest. Verify input digests and compare only like workloads. A fixed recording may contain a simulation seed for replay, independent of the benchmark source metadata.

### Measurement boundaries

Record CPU, GPU, memory, OS, driver, browser build, backing canvas dimensions, grid, texture precision, sweep count and tracking state. Compare completed solver work without readback. Separately run at 512² on a 1920×1080 canvas with and without tracking. After 60 warmup frames collect 300 frame intervals per variant. Report nearest-rank median, P95 and P99, executed ticks per second, discarded ticks and capture-to-result and inference-only times. Keep 02 completed-frame timing distinct from display cadence.

For 05 use the README laptop and compare both inference paths. Report software capture-to-submission timestamps independently of physical latency. Film the hand and screen together at ≥120 fps for 20 isolated swipes. Count frames from first motion to first corresponding visible dye response and divide by capture rate. Report missed responses as failures. Proposed median target is under 100 ms. If external timing is unavailable mark physical latency unverified. For 06 report peak memory, encoded dimensions, frame count and playback duration.

## Current State

- [verified] New measurements include [Spec 20](20-performance-regression.md) sidecars for offline comparison. Retained historical reports remain readable and lack the pairing metadata required by the new command.

- [verified] The follow-up retains raw completed frames, synthetic tracking and nine matched exports. See the [hardware study](../../evidence/hardware/README.md).
- [verified] The [M4 report](../../evidence/README.md) covers projection, all five grids, four additional workloads, completed display timing, two tracking paths and a decoded 180-frame 2048² replay. GPU throughput first exceeded CPU throughput at 256² among the tested sizes.
- [unverified] Physical swipe latency, a consented recording and desktop performance remain open. Tracking measurements use the pinned two-hand image.

## Tests

- `panelLabels` (R1)
- `projectionEvidence` (R2)
- `benchmarkRows` (R3)
- `belowFloor` (R4)
- `speedupRatio` (R5)
- `offlineDemo` (R6)
- `evidenceLinks` (R7)
- `benchmarkInput` (R8)
- `timingBreakdown` (R9)
- `invalidMeasurement` (F1)
- `missingArtifact` (F2)
- `unidentifiedRun` (F3)

Mutants to kill — invert speedup, omit slow rows, compare different ticks, time submission alone, reset after warmup, alter one seed, mutate both generators identically, require a generator seed for a fixed fixture, substitute submission for physical latency.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md), [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md), [06-motion-recording-offline-rerender.md](06-motion-recording-offline-rerender.md)
- Backward compatibility: Read existing snapshots and replay through 06. Optional modes do not gate the fluid report.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Mark Harris, *GPU Gems* ch. 38 and Jos Stam (SIGGRAPH 1999 / GDC 2003) — the sources defining
  what each buffer (velocity, divergence, pressure) contains, which the writeup explains.
