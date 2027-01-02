# Spec: Visual customization and editable gradients

## Objective

Let artists map brush speed to a custom gradient in WebGL2 Fluid. Preserve dye already in the tank and replay the same colors after presets change.

## Scope

- Package / Module: `fluid-sim-webcam` / fluid brush, editor and motion v5.
- Modifies: `gpu.html`, `src/style.css`, `src/gpuDemo.ts`, `src/app/FluidApp.ts`, `src/app/SplatController.ts`, `src/sim/FluidSimulation.ts`, `src/record/serialize.ts` and `src/record/Recorder.ts`. Add `src/app/gradient.ts`, `test/app/gradient.test.ts` and `test/browser/gradient.spec.ts`. Extend `test/record/serialize.test.ts` and `test/record/replayDeterminism.test.ts`. Update [05](05-force-injection-dye-rendering.md), [06](06-motion-recording-offline-rerender.md) and [13](13-recording-safety.md).
- Off-limits: fluid field passes (02), pose and identity (03–04), other modes (08–10), vorticity (22).

## Non-Goals

Exclude recoloring existing dye, separate hands, animated cycling, brush shapes, backgrounds and post-processing. Keep local preset files separate from motion imports.

## Invariants

Preserve existing fixed and speed computations exactly. A gradient changes only the RGB source assigned to new splats. Changing a selection alone leaves the current field untouched.

## Requirements

1. WHEN selecting Gradient, THE SYSTEM SHALL offer Aurora, Nebula, Lava, Ocean, Neon, Monochrome and Emerald with preview, editing and reset.
2. WHEN adding, moving, recoloring or removing stops, THE SYSTEM SHALL expose labeled keyboard controls, show a live preview and commit only complete valid values.
3. WHEN injecting a stroke, THE SYSTEM SHALL interpolate normalized RGB at its clamped speed and preserve total color across all generated centers.
4. WHEN importing or exporting a local preset, THE SYSTEM SHALL use the same validated stops as the editor and exclude session, device and camera data.
5. WHEN recording or replaying gradients, THE SYSTEM SHALL capture explicit values at initialization, mode entry and committed setting changes and require version 5 for that feature.
6. WHEN using only existing schemes and modes, THE SYSTEM SHALL preserve the exact minimum version and replay trajectory for versions 1–4.

## Failure Modes & Edge Cases

1. WHEN a preset is empty, oversized, malformed, nonfinite, unordered or contains unknown keys, THE SYSTEM SHALL preserve the previous valid settings and show the invalid field.
2. WHEN a proposed edit duplicates a position, moves an endpoint or exceeds stop bounds, THE SYSTEM SHALL reject that edit without emitting a motion event.
3. WHEN version, event or byte constraints fail, THE SYSTEM SHALL reject the import atomically or stop capture at the last complete tick under Spec 13.

## Acceptance Criteria

- **R1–R2, F2** — Exercise all seven presets and every edit by keyboard at 320 CSS pixels and 200% zoom. Check labels, focus order, text values and reset. Verify stop counts 2 and 8 and rejected counts 1 and 9.
- **R3** — For black at 0, red at 0.25 and white at 1, check red at 0.25 and (1, 0.5, 0.5) at 0.625 within 0.000001. Check clamping, split strokes and unchanged paused dye pixels.
- **R4, F1** — Round-trip a preset, reject malformed endpoints, duplicate positions, extra keys and files over 4 KiB before reading. Confirm zero network requests during import.
- **R5–R6, F3** — Replay v1–4 fixtures unchanged. Round-trip v5 across mode switches, edits and a return to fixed color. Replace the preset catalog in the fixture and verify identical same-backend per-tick hashes and offline source pixels. Reject understated and inflated versions.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `b195e46`, existing `test/app/splatController.test.ts` and v1–4 recording fixtures. Repeat on the parent of the implementation PR.
- Preserved Invariants: normalized hue under grid scaling, stroke interpolation, existing speed default and recording limits.
- Call-Site Migration: update the scheme selector, `FluidApp.configure`, brush, settings validator, version computation and replay fixtures together. Preserve existing string variants.
- Rollback Criteria: on parity, accessibility or safety failure disable new gradient creation while retaining v5 decoding, replay and export for published clips.

## Design

Extend `colorScheme` from `"fixed" | "speed"` with the strict object `{ kind: "gradient", stops: [{ position, rgb }] }`. Keep `fixedColor` unchanged. Each position and each of three RGB components is finite in [0,1]. Require 2–8 strictly increasing positions with endpoints exactly 0 and 1. Preset JSON is a strict `{ version: 1, stops }` object capped at 4 KiB. Use numeric controls and color pickers with a text alternative. Start Gradient with Aurora. Reset restores the selected preset, or Aurora for imported values. Restore the original Speed option independently.

Use three equally spaced stops for each starter palette, ordered from slow to fast. Convert each hex channel to its byte value divided by 255.

| Palette | 0 | 0.5 | 1 |
| --- | --- | --- | --- |
| Aurora | #126E82 | #39EDB0 | #C598FF |
| Nebula | #392983 | #C248CE | #FFC4A0 |
| Lava | #8B1635 | #FF5427 | #FFE680 |
| Ocean | #103D84 | #159DDB | #9BFFF2 |
| Neon | #0DE9FA | #FC37C5 | #E7FF36 |
| Monochrome | #404040 | #AAAAAA | #FFFFFF |
| Emerald | #075443 | #18BE80 | #B8FFD3 |

Compute `t = min(1, hypot(vx, vy) / (2N))` in grid cells per second. Use surrounding positions a and b, weight `(t−a)/(b−a)` and linear channel interpolation before dividing by center count. Keep drag previews in editor state. Commit a deep copy as one `colorScheme` value on change, coalescing pending editor changes before the next simulation tick. Never mutate stops retained by a recording.

Extend `recordingVersion` to inspect initial parameters, mode events and each committed setting. Take the maximum mode and feature version even if the gradient is later disabled. Validate every setting against the active mode. Retain the 16 MiB import cap, UTF-8 capture allowance, 60,000 events and 36,000 ticks.

## Current State

- [verified] `SplatController` divides fixed, speed or custom gradient colors across centers. The editor commits explicit stops. Same-backend tests compare per-tick fields and offline pixels after replacing a palette.
- [verified] At `b195e46` the version calculation inspects modes alone and the validator accepts 1–4.
- [verified] In Chrome on an M4, 300 alternating hex input and change pairs on the paused editor took about 0.1 ms at p95 for synchronous handlers, excluding layout and paint. A synthetic eight-stop change every tick saved and reopened 18,894 ticks in 16,773,040 bytes. The next change exceeded the compact motion limit. This count depends on the serialized channel values.

## Tests

- `paletteKeyboard (R1–R2, F2)`, `sampleGradient (R3)`, `presetAtomicity (R4, F1)`, `gradientReplay (R5–R6, F3)`.
- Mutants to kill — interpolate by stop index, drop the speed clamp, share a mutable stop array, accept equal positions or compute the version from final settings only.

## Constraints

- Dependencies: [05](05-force-injection-dye-rendering.md), [06](06-motion-recording-offline-rerender.md), [07](07-simulation-mode-interface.md), [12](12-green-engine-switch.md), [13](13-recording-safety.md), [14](14-accessibility-browser-hardening.md), [18](18-gpu-capabilities-degradation.md), [19](19-performance-diagnostics.md), [20](20-performance-regression.md).
- Backward compatibility: Readers accept legacy strings unchanged. Older readers may reject v5 explicitly. Keep generated gradients out of legacy files.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
