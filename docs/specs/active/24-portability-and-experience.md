# Spec: Portability and user experience

## Objective

Make the studio usable across screen sizes and input methods. Show which capabilities were measured, give users control over quality and preserve repeatable recordings during load changes.

## Scope

- Package / Module — mobile (A5, B4), adaptive quality (C2), gestures (C7) and presentation (C11).
- Modifies — `index.html`, `gpu.html`, `src/style.css`, `src/{main,gpuDemo,trackingPanel,capabilities}.ts`, `src/app/`, `src/tracking/` and recording controls. Extend browser, input and device evidence fixtures.
- Off-limits — solver equations, changing inference models, service deployment and remote telemetry.

## Non-Goals

Evaluate offline feasibility separately from installing a service worker. Defer hand-specific colors until recorded identity survives crossings, loss and re-entry. Keep adaptive tracking frequency off in this phase. Send its measurements to [Spec 27](27-conditional-improvements.md) for a later decision.

## Invariants

Keep pointer input available without camera permission. Tracking remains opt-in and local. Preserve fixed simulation time, graphics recovery, reduced motion, usable keyboard focus and unsaved recordings. Existing diagnostics remain observational.

## Requirements

1. WHEN a phone changes orientation, visibility, permissions or input source, THE SYSTEM SHALL preserve valid state, remap coordinates and prevent bridging unrelated strokes.
2. WHEN choosing quality, THE SYSTEM SHALL offer performance, balanced, quality, automatic and custom profiles. Explain effective values, device restrictions and automatic changes. Provide a manual override.
3. WHEN recording or replaying, THE SYSTEM SHALL freeze automatic changes affecting simulation or captured inputs. Use the recorded configuration during playback.
4. WHEN using hands, THE SYSTEM SHALL calibrate pinch to radius and motion speed to intensity. Offer sensitivity, smoothing, confidence and two-hand mappings with accessible reset and pointer alternatives.
5. WHEN presenting the studio, THE SYSTEM SHALL support fullscreen where available, collapsible controls, keyboard shortcuts, onboarding, local example clips, responsive errors, backgrounds, brush styles and color cycling.

## Failure Modes & Edge Cases

1. WHEN interrupted or denied camera access, THE SYSTEM SHALL release capture as appropriate, clear stale input and provide an explicit recovery action.
2. WHEN timings are sparse, hidden, noisy or near a threshold, THE SYSTEM SHALL avoid repeated quality changes and discard stale samples on resume.
3. WHEN a gesture becomes ambiguous, THE SYSTEM SHALL end the affected stroke and require fresh valid samples. Never assign identity by array order.
4. WHEN a feature is unavailable or leaving the page would lose a clip, THE SYSTEM SHALL explain the limitation and preserve save access before navigation.

## Acceptance Criteria

- **R1, F1** — Test portrait and landscape corners, pointer capture loss, multi-touch cancellation, hidden return, permission revocation and camera restart. Complete the physical protocol below before claiming support for a target.
- **R2–3, F2** — Replay deterministic fast, slow, alternating and missing samples against documented thresholds. Check one bounded change per cooldown, no drift while frozen, manual override and identical same-backend replay hashes under different load traces.
- **R4, F3** — Compare recorded pinch and speed ramps, swaps, occlusion and re-entry against expected bounded controls. Reproduce applied effects after changing current calibration. Check that exported data excludes camera frames and raw landmarks.
- **R5, F4** — Operate all controls with keyboard alone and at 320 CSS pixels. Verify focus return, Escape, announcements, shortcut suppression in editable controls, reduced motion, canceled fullscreen and saving after graphics loss. Test example import with an unsaved clip.

## Refactor Baseline & Rollback

- Pre-Change Baseline — Record parent input traces, supported modes, visible controls and frame cadence per device with a fixed profile.
- Preserved Invariants — Keep explicit manual settings, the existing stable tracking path and local-only capture.
- Call-Site Migration — Stabilize responsive layout and coordinate mapping first. Connect profile decisions at safe tick boundaries, then gesture controls and presentation options through the existing input and recording paths.
- Rollback Criteria — Disable automation on oscillation or replay drift. Restore manual control and retain access to saved clips. Withdraw unsupported device claims.

## Design

### Device evidence

On iOS Safari and Android Chrome run separate ten-minute pointer and camera sessions. Record device, OS, browser, orientation, power state, memory observations, interruptions and warnings. Compare first and last minute cadence, dropped ticks and inference. Test import, export and playback. Record unavailable measurements explicitly. Use Spec 16 for physical latency and assistive technology checks. Keep mobile emulation separate.

### Quality policy

Measure grid resolution, iterations, agent counts, tracking cadence and effects independently. Publish the profile table, sampling window, separate downgrade and recovery thresholds, minimum sample count and cooldown before enabling automation. Use a bounded window of visible completed frames independent of whether diagnostics are open. Change one supported setting at a time. Require explicit confirmation for a tank reset. Resume decisions from fresh samples after recording. Leave unproven settings manual.

### Input and presentation

Normalize pinch against hand size, reject invalid denominators and smooth in elapsed time. Show calibrated endpoints and clamp applied values. Record effective controls or introduce a validated versioned event before enabling a new mapping during capture. Distinguish display-only backgrounds from brush and color edits affecting new dye. Preserve existing ink. Provide reset and accessible numeric feedback.

Test cold and repeat page loads under the Pages base path. Document cache size, model availability, update and privacy risks before proposing offline support. Use locally authored example clips validated through normal import.

## Current State

- [verified] Specs 03–05 provide the input path. Specs 18–19 provide capability decisions and bounded diagnostics. The [hardware report](../../evidence/hardware/README.md) identifies remaining device gaps.
- [unverified] Sustained phone performance, physical gesture accuracy and profile thresholds need device data.

## Tests

- `mobileInterruptions` (R1, F1), `qualityHysteresis` (R2–3, F2), `gestureReplay` (R4, F3), `compactStudio` (R5, F4).
- Mutants to kill — retain a hidden interval, change the grid during capture, swap hand IDs or discard a clip on fullscreen exit.

## Constraints

- Dependencies — Specs 03–07, 12–14, 16, 18–23. Review [Spec 23](23-numerical-visualization.md) costs before choosing profiles.
- Preserve import caps, asset budgets, user-initiated permissions and local file ownership.
- Follow the [phase delivery rules](../../ROADMAP.md#delivery) and [physical validation plan](../../ROADMAP.md#hardware-validation).
