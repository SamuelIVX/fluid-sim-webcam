# Spec: Accessibility and browser hardening

## Objective

Catch accessibility regressions on the production pages and respond to motion preferences while the application is open. Restrict browser resource loading while preserving local camera processing, replay and export.

## Scope

- Package / Module: `fluid-sim-webcam` / browser entry points and Playwright.
- Modifies: `index.html`, `gpu.html`, `src/style.css`, `src/main.ts`, `src/gpuDemo.ts`, `src/record/panel.ts`, `package.json`, `package-lock.json` and `CONTRIBUTING.md`.
- Add `src/app/motionPreference.ts`, `test/app/motionPreference.test.ts`, `test/browser/accessibility.spec.ts` and `test/browser/policy.spec.ts`. Extend existing recording and tracking browser tests.
- Off-limits: solver and mode mathematics (01–02, 08–10), inference scheduling (03), motion format and file limits (06, 13), hosting credentials and branch settings (00).

## Non-Goals

No framework change, redesign, analytics, camera auto-start or hosting migration. Automated scans cover exercised states only.

## Invariants

Both routes work under the Pages subpath. Pointer input works without camera permission. The camera and recordings stay local. Explicit pauses survive preference changes. Every recorded tick and exported frame retains its timing.

## Requirements

1. WHEN the production browser suite runs, THE SYSTEM SHALL scan both pages with `@axe-core/playwright` and fail on unresolved serious or critical violations in covered states.
2. WHEN navigating by keyboard, THE SYSTEM SHALL expose named controls, visible focus, a usable engine switch and a complete record, replay and cancel path.
3. WHEN reduced motion is enabled at launch or during simulation, THE SYSTEM SHALL pause live progression and prevent automatic restart until the user explicitly resumes.
4. WHEN the production HTML loads, THE SYSTEM SHALL enforce a content security policy before any resource-bearing element on each route.
5. WHEN optional capabilities are exercised, THE SYSTEM SHALL allow the required local worker, model, WASM, camera preview, graphics, replay and file operations without unexpected policy violations.

## Failure Modes & Edge Cases

1. WHEN WebGL2, a simulation capability, camera permission or export support is unavailable, THE SYSTEM SHALL expose a named recovery or fallback path without trapping focus.
2. WHEN a preference changes during manual pause, recording, preview or export, THE SYSTEM SHALL preserve user intent, completed motion and offline frame order.
3. WHEN an unapproved resource is requested, THE SYSTEM SHALL block it and make its effective directive observable to the browser test.
4. WHEN a required scan fails to run, THE SYSTEM SHALL fail the check and identify the missing state.

## Acceptance Criteria

- **R1, F4** — Scan CPU, each of the four WebGL2 modes, the expanded recording controls, playback dialog, active export and error states. Report route, state, rule, impact and failing nodes. Missing expected scans fail independently of the violation count.
- **R2, F1** — Use Tab, Shift+Tab, Enter, Space and Escape as applicable. Confirm the engine link, CPU Stir, mode selection, recording start/stop, replay, cancellation and return focus. Check unavailable graphics, denied camera and unsupported export. At 320 CSS pixels and 200% zoom, focus stays visible and controls remain reachable.
- **R3, F2** — Both pages start paused under reduction. A false → true change pauses an active simulation by the next displayed frame. After true → false the tick stays fixed for at least three animation frames. Explicit Resume works. Manual pause survives either transition.
- **R4, F3** — Inspect built HTML on both routes. A controlled cross-origin script probe fails with the expected violation and never executes. Isolate the negative probe from normal navigation.
- **R5, F2** — Complete synthetic camera detection, switch modes, save and import JSON, replay and exercise supported WebM and PNG paths. Capture zero unexpected violations. Verify frame count and timestamps during an export preference change. Retain the 500 KiB initial and 25 MiB deferred transfer limits.

## Refactor Baseline & Rollback

- Pre-Change Baseline: At `d89afcb` both entry points sample `matchMedia` once. Run the existing navigation, recording and tracking tests against `npm run build`.
- Preserved Invariants: Opt-in resource loading, local files, focus restoration, fresh engine sessions and the 13 import guard.
- Call-Site Migration: Subscribe once per entry point. Feed the existing pause and synchronization paths. Reuse the session panel's cancellation path for visible preview.
- Rollback Criteria: Block release on a masked scan failure, unsolicited resume, inaccessible action, blocked required resource or changed export. Revert the offending change independently and retain its regression case.

## Design

### Coverage and motion

Install axe as a development dependency only. Run scans through the existing browser suite on built assets. Wait for each state explicitly. Hold short-lived dialogs open with controlled fixtures. Exercise unavailable modes separately from supported ones. Report lower-impact and inconclusive results for review. Record the exact rule, selector, reason, manual evidence and revisit condition for any exception. Never disable a rule globally to pass CI.

Check contrast against actual rendered backgrounds, including gradient extrema, focus and selected states. Use 4.5:1 for normal text, 3:1 for large text and meaningful UI boundaries. Manually check the canvas alternatives and screen reader announcements where automation cannot verify meaning.

The shared helper reports the initial preference and subsequent changes and returns a cleanup function. Remove listeners on teardown and restore them once on page restoration. Separate user pause from temporary suspension. Enabling reduction pauses live ticks without finalizing a recording. If preview is moving, stop the preview and restore focus. Keep an explicitly requested offline export running with its original timing. Closing a dialog, regaining visibility or restoring graphics must respect the pause.

### Production resource policy

Inventory requests from both built pages and each lazy feature. Put an enforcing CSP meta element immediately after charset. Start with default deny, forbid objects and base URL changes, and allow only required same-origin scripts, styles, connections, images and workers. Determine the smallest additional allowances by testing the pinned detector, WASM compilation, generated styles and local Blob operations. Document each exception with the feature and test that requires it. Avoid broad wildcards, general script evaluation and inline script exemptions.

Collect `securitypolicyviolation` events before navigation and monitor worker failures and unexpected requests. Keep the probe local and deterministic. Document protections that require response headers separately in CONTRIBUTING. A meta tag cannot enforce framing restrictions. Keep development-only tooling out of production permissions.

## Current State

- [verified] At `d89afcb` 12 covers keyboard engine selection, current-page indication and narrow layout. Recording tests already check focus restoration and accessible values.
- [verified] Both built pages now declare an enforcing policy immediately after charset and observe motion preference changes. Record preserves a pause. Reduction cancels active preview and keeps offline exports running.
- [verified] The synthetic detector and both export formats work with same-origin sources. Eleven axe states reported no violations. Gradient contrast and policy scope are documented in [CONTRIBUTING](../../../CONTRIBUTING.md#browser-checks).
- [verified] Chromium keyboard navigation at 320 CSS pixels and a separate 200% browser zoom check (1280 to 640 CSS pixels) kept focus visible.
- [unverified] Physical assistive technology and spoken announcements require manual checks.

## Tests

- `accessibleStates (R1, F4)`, `keyboardStudio (R2, F1)`, `liveMotionPreference (R3, F2)`
- `policyBlocksProbe (R4, F3)`, `localFeaturePolicy (R5, F1, F2)`

Mutants to kill — skip a mode, swallow a scan error, resume on preference removal, duplicate the listener after restoration, drop the selected page marker or place the policy after a module.

## Constraints

- Dependencies: [03](03-webcam-hand-tracking.md), [06](06-motion-recording-offline-rerender.md), [12](12-green-engine-switch.md), [13](13-recording-safety.md).
- Backward compatibility: Keep existing URLs, native navigation, explicit camera permission and recording versions 1–4.
- Oracle Contract: [Replay timing and same-backend comparisons](../../../README.md#differential-oracle-contract) apply during preference changes.
