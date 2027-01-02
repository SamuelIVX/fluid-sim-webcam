# Spec: Numerical visualization and simulation depth

## Objective

Let users inspect how Fluid moves, draw solid boundaries and style the result. A learner should be able to explain what projection changed and reproduce the flow with every effect off.

## Scope

- Package / Module — CPU and WebGL2 Fluid, studio controls and replay. Covers educational fields (C8), obstacles (C5) and rendering (C4).
- Modifies — `src/cpu/{FluidGridCPU,solver}.ts`, `src/gpu/{GpuFluidSolver,steps}.ts`, shaders, `src/sim/FluidSimulation.ts`, `src/app/FluidApp.ts`, both page entry points, `src/record/` and memory estimates. Check `src/evidence/FieldVisualizer.ts` for reusable conventions.
- Off-limits — non-fluid equations, replacement pressure solvers and tracking.

## Non-Goals

Evaluate moving solids and inlet or outlet conditions separately. Keep full CPU/GPU comparisons in a controlled fixture.

## Invariants

Preserve the 60 Hz step, two projections, confinement order and independent CPU reference. Empty masks and disabled views preserve draw order, field hashes and v1–6 clips. Display passes never feed simulation textures.

## Requirements

1. WHEN inspecting Fluid, THE SYSTEM SHALL show pressure, velocity, signed curl, divergence before and after a selected projection, pressure convergence and pass order. Explain the equation, direction, units, scale, tick and stage beside each view. Provide keyboard access and text summaries.
2. WHEN comparing backends, THE SYSTEM SHALL match inputs and settings, show absolute field differences and report aggregate error and the first failing stage.
3. WHEN editing solids, THE SYSTEM SHALL accept draw, erase, rectangle, circle and clear. Apply ordered edits before the tick's update. Enforce the mask during injection, diffusion, advection, confinement and projection.
4. WHEN styling output, THE SYSTEM SHALL offer independently switchable bloom, glow, lighting, shading, tone mapping, trails and antialiasing, plus higher-quality offline rendering. Default to the original dye view.
5. WHEN recording or exporting, THE SYSTEM SHALL reproduce initial solids and committed edits, budget retained targets and distinguish display settings from motion.

## Failure Modes & Edge Cases

1. WHEN a field is constant or nonfinite, THE SYSTEM SHALL use a neutral scale for constants and flag invalid data before display or comparison.
2. WHEN solids isolate a cell or cover the grid, THE SYSTEM SHALL prevent division by zero and cross-wall transport. Newly exposed cells start empty.
3. WHEN allocation, resize or restoration fails, THE SYSTEM SHALL release partial resources, protect clips and explain unavailable features. Never replay masked motion without its mask.
4. WHEN an edit exceeds a recording limit, THE SYSTEM SHALL reject it atomically and preserve the last valid clip.

## Acceptance Criteria

- **R1–2, F1** — Match the [reference fixtures](../../../README.md#differential-oracle-contract), including the 40-sweep impulse reduction, isolated error ≤0.001 and 60-tick relative velocity error ≤0.02. Test opposite rotations, zero ranges, mismatched settings and injected NaN.
- **R3, F2** — Test thin walls, confinement beside solids, nonzero diffusion in isolated solver fixtures, corners, sealed pockets, full and erased grids on both backends. With dye on one side and backtraces longer than a cell, require zero dye in the other chamber for 120 ticks. Check zero normal face flux and masked stencils against hand-computed values within 0.001.
- **R3, F2** — In `sealedTank`, place unit dye diagonally across a 2×2 stencil from a clean cell and make both intervening cells solid. Backtrace from the clean cell center 0.25 cell along each axis toward the dye. On CPU and GPU, require zero transfer even though the endpoint stays in the clean cell. Repeat without solids and require 1/16 dye before decay within 0.001.
- **R4, F3** — Check that each effect changes a suitable image, preserves field hashes and resets history on discontinuities. Compare equal-size live and offline images with identical settings. Measure completed frames and allocations for default, individual and combined effects.
- **R5, F3–4** — Match same-grid live and replay hashes. Verify geometry at 1×, 2× and 4×, same-tick edits, mode re-entry, malformed masks, exact budget boundaries, context loss and disposal.

## Refactor Baseline & Rollback

- Pre-Change Baseline — Save parent hashes, draw traces, [vorticity measurements](../../evidence/vorticity/README.md) and the disabled 512² run.
- Preserved Invariants — Keep the no-mask path as the control.
- Call-Site Migration — Connect inspection first, then editing through both solvers and replay, then display composition through preview and export.
- Rollback Criteria — Withhold views on parity drift or unbounded reads. Disable failing effects independently. Retain readers for released clips.

## Design

### Inspect a selected tick

Capture on demand before ping-pong buffers are reused. Compare CPU and GPU in a bounded replay fixture, with each solver receiving the same seed and per-tick inputs. The separate CPU and WebGL2 pages need no shared live state. Identify first versus final projection. Show pressure residual by sweep separately from divergence recomputed after gradient subtraction. Share signed legends across compared fields. Offer direction arrows and a keyboard-selectable cell readout. Avoid readbacks in normal rendering.

### Edit a mask

Separate painting solids from injecting dye. Rasterize normalized geometry at cell centers with the same documented edge rule in live and offline runs. Copy scalar and tangential ghost values and reflect normal velocity. Clip backtraces at the first blocked face. Within the bilinear stencil, include only fluid samples reachable from the cell containing the clipped endpoint through open, shared faces. A diagonal sample needs at least one open two-face path. Renormalize the surviving weights. Zero covered cells and clear affected scratch. Compare pressure gradients in disconnected regions to avoid arbitrary offsets.

Define bounded initial geometry and ordered events in Spec 13 before enabling saves. Document resize and mode resets in the version matrix. Preserve old version selection for clips without new data.

### Compose the image

Clear temporal history on reset or resize and reconstruct it for offline playback. Include effect history, inspection scratch, masks and both grids in the 512 MiB preflight. Show output settings before export.

## Current State

- [verified] Specs 01, 02 and 22 define the projection and curl operations. The [GPU fixtures](../../../test/gpu/parity.test.ts) exercise the solver.
- [unverified] Interior masks, inspection overhead and combined effect costs need new evidence.

## Tests

- `projectionInspector` (R1–2, F1), `sealedTank` (R3, F2), `displayIsolation` (R4, F3), `maskReplay` (R5, F3–4). Extend CPU, GPU, browser and recording suites.
- Mutants to kill — reuse input divergence, invert curl, jump a wall, let an effect write velocity or omit the initial mask.

## Constraints

- Dependencies — Specs 01–02, 05–07, 13–14 and 18–22. Update the oracle and recording matrix with any format change.
- Respect reduced motion. Use the existing GPU resource owner for allocation and teardown.
- Follow the [phase delivery rules](../../ROADMAP.md#delivery) and [physical validation plan](../../ROADMAP.md#hardware-validation).
