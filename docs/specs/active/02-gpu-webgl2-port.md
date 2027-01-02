# Spec: WebGL2 fluid solver

## Objective

Port the CPU operators to fragment shaders. Compare each operator before comparing complete trajectories.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/gpu/`
- Modifies (creates):
  - `src/gpu/gl.ts` — context + capability detection, `Fbo`, `DoubleFbo`, fullscreen-quad blit
  - `src/gpu/programs.ts` — shader compile/link + uniform helpers
  - `src/gpu/shaders/*.glsl` — `advect`, `diffuse`, `splat`, `divergence`, `pressureJacobi`, `gradientSubtract`, `display` (+ shared `base.vert`)
  - `src/gpu/GpuFluidSolver.ts` — the per-frame pass orchestration
  - `test/gpu/parity.test.ts` — CPU-vs-GPU numerical parity (browser WebGL2 context)
- Off-limits:
  - `src/cpu/**` — owned by `01-cpu-reference-solver.md`; treat it as read-only reference.
  - `src/tracking/**`, `src/common/oneEuro.ts` — owned by `03`/`04`.
  - Force-splat *semantics from hand input* and dye-color mapping — owned by
    `05-force-injection-dye-rendering.md`; this spec ships only a generic `splat` shader and a
    plain dye→grayscale display for parity testing.

## Non-Goals

- No webcam, MediaPipe, one-euro filter, or coordinate-transform chain.
- No WebGPU.
- No multiple simulation modes (that is `07`+).
- No vorticity confinement in v1 (optional follow-up pass; does not affect parity gate).

## Invariants

Each draw samples different textures from its render targets. The two projection stages use the same iteration count.

## Requirements

1. WHEN the solver starts, THE SYSTEM SHALL probe actual render targets and sampling support.
2. WHEN a pass executes, THE SYSTEM SHALL keep input and output disjoint.
3. WHEN a tick executes, THE SYSTEM SHALL match the CPU operator order.
4. WHEN a parity run completes, THE SYSTEM SHALL meet the shared error limits.
5. WHEN the perturbation projects, THE SYSTEM SHALL reduce divergence.
6. WHEN a frame displays, THE SYSTEM SHALL bilinearly scale grayscale dye independently of grid size.
7. WHEN the benchmark runs, THE SYSTEM SHALL sustain 60 fps on the README laptop.
8. WHEN diagnostics are enabled, THE SYSTEM SHALL capture both sides of the final projection.
9. WHEN the 01 stress workload runs on the GPU, THE SYSTEM SHALL check intermediate textures and final fields against the shared limits.

## Failure Modes & Edge Cases

1. WHEN 32-bit pressure is unavailable, THE SYSTEM SHALL use verified 16-bit pressure with one warning or stop if unsupported.
2. WHEN shader compilation or allocation fails, THE SYSTEM SHALL free partial resources and report the failing stage.
3. WHEN parity settings differ, THE SYSTEM SHALL refuse comparison.
4. WHEN the WebGL context is lost, THE SYSTEM SHALL stop submitting draws and notify the owner before rebuilding.

## Acceptance Criteria

- **R1** — Each chosen format passes a framebuffer probe and manual interpolation matches a four-value fixture.
- **R2** — Every draw including each relaxation sweep has disjoint sampler and target texture IDs.
- **R3** — Two projections surround self-advection with 30 Jacobi draws each in parity mode and only zero-rate diffusion may be skipped.
- **R4** — Both isolated passes and the 60-tick velocity comparison pass the README bounds.
- **R5** — After 40 sweeps peak absolute divergence is smaller and at most 0.01/s.
- **R6** — A 256² field on a 1920×1080 canvas matches interpolated reference samples.
- **R7** — At 512² with 30 sweeps per projection the median completed frame takes ≤16.6 ms over 300 measured frames.
- **R8** — Four snapshots share one tick ID and survive the next tick unchanged.
- **R9** — The 10000-tick run records storage formats, extrema and failing stage independently of the 60-tick parity test.
- **F1** — Masked capabilities produce one fallback warning or a visible unsupported state before drawing.
- **F2** — No live allocation remains from the failed initialization.
- **F3** — Changing solver, order, grid, timestep or iteration count aborts before scoring.
- **F4** — Forced loss and restoration produce fresh programs and buffers, with no stale handles or draws before readiness.

## Design

GpuFluidSolver owns GridConfig {simN, canvasW, canvasH}, step(dt, splats, params), render(target), resize, captureFields and dispose. A Splat contains gridX, gridY, dx, dy, radius (cells) and RGB color. Use RG16F velocity, RGBA16F dye, R16F divergence and R16F pressure with optional R32F pressure. Check framebuffer completeness for each chosen format. Use manual bilinear interpolation if needed. Implement ghost samples explicitly at the edges.

[Confinement](22-vorticity-confinement.md) needs RG32F velocity to meet the trajectory tolerance. Allocate the pair and one R32F curl target on demand, with a tested R16F fallback for curl. Transfer velocity once when toggling precision. Skip half rounding on the enabled path. Keep both pairs until replacement or disposal. Compute signed curl and apply confinement between velocity advection and the final projection. See the [M4 results](../../evidence/vorticity/README.md).

Use DoubleFbo read/write swaps per draw. Apply the README stages, retaining a fixed source for positive-rate diffusion. Backtrace vUv − dt·velocity/N. Apply decay only to dye. Count individual Jacobi draws separately from logical stages. Honor captureFields requested before a tick by copying divergence before the second pressure solve, pressure after that solve, then speed and recomputed divergence after gradient subtraction. Retain the snapshots until released and release resources on disposal. Use identical precomputed impulse fields for parity, independent of the later hand mapping.

Test advection first as described in 00. Compare half-float and supported higher-precision runs at 1, 30 and 60 cells/s, recording absolute errors by speed. Keep the shared residual fixture separate from these diagnostics. Use the README laptop for the 512² display budget and report the tracking-on workload separately in 11.

Register webglcontextlost and webglcontextrestored at the canvas boundary. Prevent default loss handling to permit restoration, invalidate resource references, and signal suspension. Re-probe formats and rebuild from a fresh grid. If initialization fails, show a retry action and remain stopped. Exercise loss with WEBGL_lose_context.

## Current State

- [verified] The repeat measured 8.7 ms median and 11.9 ms P95 for completed frames on M4 Chrome. See the [hardware study](../../evidence/hardware/README.md).
- [verified] In headless Chrome 159.0.8154.113 on the README M4 using ANGLE Metal, the 512² simulation and 1920×1080 display measured a 6.0 ms median over 300 frames after 30 warmups. Each frame included one moving unit impulse, two 30-sweep projections, display and a one-pixel readback to wait for completion. This measures completed work without tracking or presentation latency.
- [verified] Isolated advection peak absolute errors for 1, 30 and 60 cells/s were 0.0004232, 0 and 0 with half-float storage and 0.00000356, 0 and 0 with float32 on Metal. SwiftShader half-float results were 0.0000651, 0 and 0. The initial Metal trajectory error was 4.45%. Explicit half rounding on gradient and velocity advection writes reduced it to 0.361% over 60 ticks. SwiftShader measured 0.383%. The original 2% threshold remains in force.
- [verified] Metal peak divergence fell from 0.0012493 to 0.0007563 per second after 40 sweeps. The isolated divergence error was zero and maximum dye diffusion error was 0.000157 or less. The 64² Metal soak passed all 10,000 ticks with RG16F velocity, RGBA16F dye, R16F divergence and R32F pressure. Peak speed including injection was 69.657 cells/s. Peak absolute pressure was 15.3531 and peak absolute divergence was 32/s. Peak final total dye was 5.2497. Each tick packed intermediate draws into an RGBA32F atlas for one readback.
- [verified] Browser checks exercise context restoration, masked targets, compile failure cleanup, display interpolation and retained snapshots. Call `captureFields()` before a tick and `takeFields()` afterward. Drop the returned arrays to release them. Grid coordinates start at the bottom-left interior cell (0, 0). After Spec 05 introduced Gaussian brushes, single-cell parity fixtures use a radius of 0.05 cells at an integer center. Adjacent weights underflow to zero.
- [unverified] Desktop and tracking-on measurements remain separate. See [the contributor guide](../../../CONTRIBUTING.md#webgl2-checks) for reproduction commands.

## Tests

- `probeFormats` (R1)
- `noFeedback` (R2)
- `stageTrace` (R3)
- `cpuGpuParity` (R4)
- `gpuResidual` (R5)
- `upsample` (R6)
- `gpuFrameBudget` (R7)
- `snapshotLifetime` (R8)
- `gpuSoak` (R9)
- `pressureFallback` (F1)
- `failedInit` (F2)
- `rejectMismatch` (F3)
- `restoreGraphics` (F4)

Mutants to kill — omit projection two, sample the write texture, apply dye decay to velocity, remove division by N, reuse invalid handles, suppress soak failures.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md)
- Backward compatibility: 05 owns color and interaction. Keep GridConfig, Splat, solver lifecycle and snapshots stable for 05–11.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Mark Harris, "Fast Fluid Dynamics Simulation on the GPU", *GPU Gems* ch. 38 — the canonical
  GPU port: fields as textures, Jacobi pressure solve in fragment shaders, ping-pong. This
  phase's blueprint.
- Jos Stam, "Stable Fluids" (SIGGRAPH 1999) and "Real-Time Fluid Dynamics for Games" (GDC 2003)
  — the method and step order being reproduced on the GPU.
- Pavel Dobryakov, "WebGL-Fluid-Simulation" (GitHub) — a production WebGL fluid demo to compare
  structure and performance against (read to understand, not to copy).
- WebGL2 specification (Khronos) — float-texture internal formats, `EXT_color_buffer_float`,
  and filtering extension semantics.
