# Spec: CPU reference solver

## Objective

Build an inspectable TypeScript solver and mouse demo. Use the same solver instance model for parity tests and benchmarks.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/cpu/`
- Modifies (creates):
  - `src/cpu/FluidGridCPU.ts` — grid state + typed-array buffers
  - `src/cpu/solver.ts` — `velStep`, `densStep`, `advect`, `diffuse`, `project`, `addSource`, `setBnd`, `lerp2`
  - `src/cpu/cpuDemo.ts` — mouse-driven demo harness + `putImageData` field renderer with debug-view toggles
  - `src/common/params.ts` — `SolverParams` (shared later with GPU)
  - `test/cpu/solver.test.ts` — unit tests
  - `src/common/LiveClock.ts` and `test/common/liveClock.test.ts` — shared live time policy
- Off-limits:
  - `src/gpu/**` — owned by `02-gpu-webgl2-port.md`; this spec writes no WebGL.
  - `src/tracking/**` — owned by `03-webcam-hand-tracking.md`; input here is mouse only.
  - `src/common/oneEuro.ts`, transform code — owned by `04-input-smoothing-coordinate-transform.md`.

## Non-Goals

GPU work, camera input, vorticity confinement and interactive grid resizing are outside this phase.

## Invariants

Every grid owns its dimensions and scratch buffers. One tick advances 1/60 second. Velocity uses cells per second throughout.

## Requirements

1. WHEN a grid is created, THE SYSTEM SHALL allocate independent bordered fields.
2. WHEN a field advects, THE SYSTEM SHALL interpolate the clamped source.
3. WHEN diffusion runs, THE SYSTEM SHALL preserve source values at zero rate and solve positive rates.
4. WHEN a solve runs, THE SYSTEM SHALL use the selected relaxation method and sweep count.
5. WHEN velocity projects, THE SYSTEM SHALL reduce peak divergence on the shared perturbation.
6. WHEN a boundary updates, THE SYSTEM SHALL reflect normal velocity and copy other components.
7. WHEN render cadence varies, THE SYSTEM SHALL consume whole fixed ticks and retain the remainder.
8. WHEN a mouse drag ends, THE SYSTEM SHALL continue evolving the injected dye and velocity.
9. WHEN the view changes, THE SYSTEM SHALL show speed, divergence before and after, pressure or dye.
10. WHEN the shared stress run completes, THE SYSTEM SHALL report extrema and reject nonfinite or out-of-range fields.

## Failure Modes & Edge Cases

1. WHEN N is zero, fractional or unallocatable, THE SYSTEM SHALL reject creation without replacing an existing grid.
2. WHEN a parameter is nonfinite or iterations are below one, THE SYSTEM SHALL reject before stepping.
3. WHEN live time stalls or the tab hides, THE SYSTEM SHALL bound catch-up and reset the live clock on suspension.

## Acceptance Criteria

- **R1** — 64 and 128 grids coexist with unique indices covering (N+2)² cells each.
- **R2** — A 60 cells/s flow shifts an interior pulse one cell per tick and fractional samples stay within neighbor extrema.
- **R3** — A zero-rate copy overwrites stale scratch and a positive rate spreads an impulse symmetrically under Jacobi.
- **R4** — Jacobi 30 and in-place Gauss–Seidel 20 follow independent first-sweep fixtures and exact sweep counts.
- **R5** — After 40 Jacobi sweeps max absolute divergence is at most 0.001/s and smaller than before.
- **R6** — All four edges and every averaged corner match hand-calculated values.
- **R7** — Equal tick inputs at 30 and 60 Hz produce identical field bytes and zero-flow advection preserves dye mass.
- **R8** — A curved drag produces nonzero dye and curl after 30 ticks.
- **R9** — All five views render finite source values for the selected tick.
- **R10** — All 10000 ticks pass the stress limits and the report identifies the first failing tick and field on injected overflow.
- **F1** — The original grid remains usable.
- **F2** — Field bytes remain unchanged.
- **F3** — A visible 30 s stall advances five ticks, and a hidden 30 s interval advances none and produces no burst on resume.

## Design

Use makeGrid(N = 128) with positive integer N, stride N+2 and index i + stride*j. Store u, v, scalar dye, scratch, pressure and diagnostic snapshots in Float32Array buffers. JavaScript arithmetic uses Number and each field store rounds to float32. Clear consumed source buffers before reuse. Use separate scratch for Jacobi.

SolverParams carries dt, visc, diff, solver, iters and dye dissipation. Apply the README operator order. Backtrace interior center (i,j) to (i−dt·u,j−dt·v), clamp each axis to [0.5,N+0.5] and interpolate four neighbors. For implicit diffusion use a=rate·dt·N² and (source+a·sumNeighbors)/(1+4a), starting from source. Zero rate still copies to the destination. Apply setBnd after every sweep and each field update. At a wall negate the normal velocity and copy tangential velocity and scalars into ghost cells. Average adjacent ghost values at corners.

Use the README projection equations. For [confinement](22-vorticity-confinement.md), compute signed curl after both velocity advections. Store the complete scalar field with copied ghosts before applying the perpendicular force. Refresh both velocity boundaries, then project. Zero skips the force and allocates no curl field. When captureFields is requested before a tick, retain independent copies until the caller releases them. Copy divergence immediately before the second projection, its pressure, and recomputed divergence and speed immediately afterward. Keep diagnostics out of timed runs. Convert mouse drag deltas to grid velocity impulses and inject scalar dye. Use putImageData for selectable heatmaps.

### Shared numerical checks

Use Jacobi 30 for parity. The interactive CPU demo may use in-place Gauss–Seidel 20. Record both solver and sweep count. Positive divergence goes on the subtracted side of the pressure update. Log pre/post peak absolute divergence, storage format, parameters and first failing stage. Compare rounding at field stores rather than rounding every arithmetic operation.

For the separate 64² soak, reset to zero, use parity settings except dye decay 0.98 and repeat ten 1000-tick cycles. For the first 800 ticks of each cycle rotate through the four interior corner cells clockwise every 200 ticks. Inject one unit of dye and an inward horizontal impulse of magnitude 64 cells/s (fixture cap) per tick. Coast for the final 200. Inspect every stored field before display. Reject nonfinite values, magnitudes reaching the half-float limit 65504, or dye outside [0,52] per cell. The dye cap allows rounding above the geometric bound 1/(1−0.98). Log peak speed, pressure, divergence and total dye per cycle. Time this separately from throughput.

### Live clock

LiveClock emits at most five ticks per animation callback. Discard excess whole intervals, retain the fractional remainder and rebase input time on the executed tick count. On visibility loss clear the remainder and pause. On return establish a fresh time origin before stepping. Offline playback enumerates ticks independently.

## Current State

- [verified] The 128² float32 perturbation reduced peak absolute divergence from 0.001250 to 0.000757 per second after 40 Jacobi sweeps. The separate 64² soak passed all 10,000 ticks. Run `npm run test:soak` for per-cycle extrema.
- [verified] Unit tests checked curl after a curved drag. Headless Chromium exercised mouse input, paused inspection of five views, keyboard controls and reduced motion. One 128² browser run took 132 ms from starting an eight-move synthetic drag through the first pixel check. This includes event dispatch and automation overhead.
- [unverified] Physical mouse-to-display latency on the reference hardware.

## Tests

- `independentGridLayouts` (R1)
- `advectOneCellAndBound` (R2)
- `diffusionCopiesAndSpreads` (R3)
- `solverSelection` (R4)
- `projectionResidual` (R5)
- `ghostCells` (R6)
- `fixedTicks` (R7)
- `dragPlume` (R8)
- `inspectFields` (R9)
- `cpuSoak` (R10)
- `badGrid` (F1)
- `badStep` (F2)
- `liveClockBound` (F3)

Mutants to kill — omit the zero-rate copy, multiply velocity by N, swap ghost signs, reuse a consumed impulse, consume the hidden interval, ignore nonfinite pressure.

## Constraints

- Dependencies: [00-project-foundation.md](00-project-foundation.md)
- Backward compatibility: 02 and 11 share makeGrid(N), SolverParams, velStep, densStep and diagnostic snapshots.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Jos Stam, "Stable Fluids" (SIGGRAPH 1999) — the semi-Lagrangian advection + projection method
  and its unconditional stability argument.
- Jos Stam, "Real-Time Fluid Dynamics for Games" (GDC 2003) — the near-complete C reference
  (`dens_step`, `vel_step`, `project`, `lin_solve`) this phase ports almost line-for-line.
- Robert Bridson, *Fluid Simulation for Computer Graphics* — deeper treatment of advection,
  projection, and boundary conditions when a step is unclear.
