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

## Failure Modes & Edge Cases

1. WHEN timing is invalid or hardware identity is masked, THE SYSTEM SHALL mark unavailable values explicitly.
2. WHEN an export or snapshot fails, THE SYSTEM SHALL report incomplete evidence.

## Acceptance Criteria

- **R1** — One fixture yields four matching tick IDs.
- **R2** — The README fixture reduces peak absolute divergence within the respective 01 and 02 limits at 40 sweeps.
- **R3** — All five rows report median ms and fps=1000/ms where measured.
- **R4** — A 1100 ms median yields n/a and no speedup.
- **R5** — 20 ms versus 5 ms yields 4× with machine details.
- **R6** — Decoded dimensions exceed live dimensions and duration matches capture.
- **R7** — Each panel, table and video has a working link and spec reference.
- **F1** — A zero duration produces no ratio and masked devices carry browser details.
- **F2** — A missing frame blocks a complete report.

## Design

FieldVisualizer requests captureFields from 01 or 02 before the selected tick, reads the retained copies afterward and releases them once the panels are built. It captures speed, divergence before the second projection, pressure and recomputed divergence afterward. Use a common signed scale for both divergence panels.

runPerfSweep uses 64, 128, 256, 512 and 1024 square interiors. Run identical normalized inputs on both solvers with Jacobi 30, 60 warmup ticks then 300 measured ticks per size. Synchronize GPU completion before stopping each timer. Compare solver ticks excluding display. Report end-to-end display timing separately for 02. Record backend, device, browser, precision, sample count and revision. Link the demo fixture and settings in docs/evidence/README.md.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 11. This revision contains specifications only.
- [unverified] All timings require actual local hardware runs outside CI.

## Tests

- `panelLabels` (R1)
- `projectionEvidence` (R2)
- `benchmarkRows` (R3)
- `belowFloor` (R4)
- `speedupRatio` (R5)
- `offlineDemo` (R6)
- `evidenceLinks` (R7)
- `invalidMeasurement` (F1)
- `missingArtifact` (F2)

Mutants to kill — invert speedup, omit slow rows, compare different ticks, time submission alone.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md), [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md), [06-motion-recording-offline-rerender.md](06-motion-recording-offline-rerender.md)
- Backward compatibility: Read existing snapshots and replay through 06. Optional modes do not gate the fluid report.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Mark Harris, *GPU Gems* ch. 38 and Jos Stam (SIGGRAPH 1999 / GDC 2003) — the sources defining
  what each buffer (velocity, divergence, pressure) contains, which the writeup explains.
