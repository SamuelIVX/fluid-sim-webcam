# Spec: Force injection and dye rendering

## Objective

Turn fingertip movement into colored ink. Share the tick scheduler and splat conversion with replay.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/app/` + `src/gpu/shaders/`
- Modifies (creates):
  - `src/app/SplatController.ts` — `ControlSample` → `Splat[]` (Gaussian, clamped, colored)
  - `src/app/FluidApp.ts` — wires `InputPipeline` → `SplatController` → `GpuFluidSolver.step` → render
  - `test/app/splatController.test.ts` and `test/browser/interaction.spec.ts` — input, suspension and recovery
- Modifies (edits):
  - `src/gpu/shaders/splat.glsl` (created by `02`) — enhance the generic `02` splat with Gaussian
    falloff + dye color
  - `src/gpu/shaders/display.glsl` (created by `02`) — dye→color mapping (replaces `02`'s grayscale
    parity display)
- Off-limits:
  - `src/gpu/GpuFluidSolver.ts` pass orchestration and the `Splat` struct definition — owned by
    `02`; this spec constructs `Splat`s and refines the splat/display shaders only.
  - `src/tracking/**`, `src/common/oneEuro.ts` — owned by `03`/`04`; consume `ControlSample`.
  - The `Simulation` interface / mode switching — owned by `07`.

## Non-Goals

- No multiple simulation modes (that is `07`+).
- No recording/replay (that is `06`).
- No vorticity confinement (optional later pass).
- No audio-reactive or multi-hand parameter mapping (stretch goals).

## Invariants

Acceptance occurs at tick assignment. Each accepted sample contributes to exactly one tick. Rendering never consumes a sample twice.

## Requirements

1. WHEN a control is active, THE SYSTEM SHALL emit Gaussian splats ending at the fingertip.
2. WHEN a hand moves, THE SYSTEM SHALL scale velocity by gain and cap magnitude.
3. WHEN the color scheme changes, THE SYSTEM SHALL map normalized speed to increasing luminance with optional hue or use fixed RGB.
4. WHEN dye advances, THE SYSTEM SHALL apply adjustable dissipation once per tick.
5. WHEN the display renders, THE SYSTEM SHALL upsample RGB bilinearly.
6. WHEN time accumulates, THE SYSTEM SHALL advance fixed ticks using the shared sample schedule.
7. WHEN active samples span a fast stroke, THE SYSTEM SHALL subdivide each connected segment without multiplying the total injected impulse or color.
8. WHEN the app opens or tracking becomes unavailable, THE SYSTEM SHALL allow immediate mouse, touch and pen interaction.
9. WHEN tracking runs alongside rendering, THE SYSTEM SHALL measure combined frame pacing and response against 11.

## Failure Modes & Edge Cases

1. WHEN a sample is inactive, THE SYSTEM SHALL inject neither dye nor velocity.
2. WHEN a radius is nonpositive or decay lies outside [0.98,1], THE SYSTEM SHALL reject the change and retain the prior settings.
3. WHEN the app suspends or drops overdue intervals, THE SYSTEM SHALL discard stale pending motion and start a new stroke.
4. WHEN graphics become unavailable, THE SYSTEM SHALL pause the clock and offer a visible recovery path.
5. WHEN a segment needs more than 512 centers or its computed count is nonfinite, THE SYSTEM SHALL reject it before allocation or drawing and break the stroke.

## Acceptance Criteria

- **R1** — Center weight is 1 and weight at the default radius of 0.005N is exp(−1).
- **R2** — A vector above the cap preserves direction and lands at the cap.
- **R3** — Low, medium and high speeds give strictly increasing luminance on the ramp and identical RGB in fixed mode.
- **R4** — At rest unit dye reaches 0.995 after one default tick within 0.001 and stays constant at setting 1.
- **R5** — A four-color fixture produces its mean at center within one display level.
- **R6** — 30 and 60 Hz render schedules consume the same on-time controls once each and match final fields.
- **R7** — At N=128 and 512 consecutive centers are at most one radius apart and summed weights equal one within 1e−6.
- **R8** — A drag produces dye before model load and after denied permission, missing device or slow detection.
- **R9** — The laptop report includes production worker and experimental main-thread results, missed ticks and physical response measurements.
- **F1** — Leaving the frame yields an empty splat list.
- **F2** — Both decay endpoints work and invalid settings leave state unchanged.
- **F3** — No connecting line, velocity spike or replay-only tick follows a 30 s pause.
- **F4** — A restored canvas starts cleanly with zero pending motion and no duplicate render loop.
- **F5** — At N=128 and distance 64, radius 0.125 cells produces exactly 512 centers. Distance 64.125 at that radius requires 513 and fails. A 64-cell segment with radiusFrac=1e−9 fails without emitting any splats. Repeat at 4× scale with all cell distances scaled.

## Design

FluidApp drains samples by session-relative time into half-open tick intervals [k/60,(k+1)/60), preserving arrival order. Assign a late sample to the next unprocessed tick and record its actual tick. Accumulate elapsed time and retain fractional ticks. SplatController.fromSample uses SplatConfig {forceGain, radiusFrac, maxDelta, colorScheme, fixedColor}. Express maxDelta and hue speed thresholds in grid widths per second and convert to cells using N. Set radius=radiusFrac·N. Use normalized UV squared distance divided by (radius/N)² in splat.glsl. Inject velocity and RGB into separate fields. Pass dissipation to dye advection and use display.glsl for RGB upsampling.

Start with pointer input and keep it selectable during camera initialization or degraded tracking. Switch sources through 04. Use 01 LiveClock. Assign samples only to executed ticks. On discarded intervals flush unassigned samples, reset motion history and notify 06 of the stroke break. Preserve already executed ticks. On graphics loss suspend, notify recording, then rebuild through 02 before restarting.

For strokeStart use the current point alone. Otherwise compute `m=max(1,ceil(d/r))` from distance d and positive finite radius r in cells. Check the count before creating any array or issuing a draw. Never clamp an excessive count, which would violate spacing. Live rejection reports the limit, skips the sample before tick assignment and flags the next active sample as strokeStart. Replay preflight rejects an invalid recording under the same limit (06).

Place m centers at fractions j/m for j=1…m, each with 1/m of the capped impulse and dye. Clear the previous point on inactivity or reset. Use the same conversion during replay. A perceptually ordered ramp increases relative luminance with speed and can also vary hue. Retain fixed color mode.

## Current State

- [verified] The [project plan](../../../README.md) assigns this phase to spec 05. This revision contains specifications only.
- [unverified] Tune gain, radius and speed colors with real gestures.

## Tests

- `gaussianRadius` (R1)
- `boundedImpulse` (R2)
- `colorScheme` (R3)
- `dyeDecay` (R4)
- `displayRgb` (R5)
- `tickAssignment` (R6)
- `continuousStroke` (R7)
- `pointerFallback` (R8)
- `trackingBudget` (R9)
- `inactiveInput` (F1)
- `invalidSettings` (F2)
- `pauseStroke` (F3)
- `recoverApp` (F4)
- `subdivisionLimit` (F5)

Mutants to kill — omit radius squaring, double-consume a boundary sample, decay velocity, bridge a source switch, inject full strength per subdivision, reject exactly 512, clamp excessive counts.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md), [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [04-input-smoothing-coordinate-transform.md](04-input-smoothing-coordinate-transform.md)
- Backward compatibility: Expose tick assignments and discontinuities to 06. Both 06 and 07 reuse fluid conversion through the active factory. Keep the solver API owned by 02.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Mark Harris, "Fast Fluid Dynamics Simulation on the GPU", *GPU Gems* ch. 38 — Gaussian splat
  injection and dye-as-passive-scalar rendering.
- Jos Stam, "Real-Time Fluid Dynamics for Games" (GDC 2003) — dye (density) as a passive scalar
  advected by the divergence-free velocity, with dissipation.
