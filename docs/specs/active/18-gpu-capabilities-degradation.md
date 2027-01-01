# Spec: GPU capabilities and graceful degradation

## Objective

Show what this device can run and explain why a feature is unavailable. Recover automatically inside WebGL2 while keeping completed motion available to save.

## Scope

- Package / Module: `fluid-sim-webcam` / capability decisions and browser wiring.
- Modifies: `src/capabilities.ts`, `src/app/deviceSupport.ts`, `src/gpuDemo.ts`, `src/record/panel.ts`, `gpu.html`, `src/style.css`, `test/browser/capabilities.spec.ts`, `test/browser/gpu.spec.ts` and `test/browser/recording.spec.ts`. Share export limits and codec settings with `src/record/OfflineRenderer.ts` and `src/record/media.ts`. Expose pressure precision and identify graphics failures in `src/gpu/` and `src/sim/`. Cover the decisions in unit and accessibility tests. Update [12](12-green-engine-switch.md).
- Off-limits: solver math (02), mode algorithms (08–10), camera acquisition (03), encoder internals (17).

## Non-Goals

Exclude automatic cross-page navigation, silent recording conversion, persistent hardware profiles and automatic tracking restarts. This work is independent of 17.

## Invariants

Live mode availability follows actual rendering probes. Offline playback preserves every requested mode or fails before rendering. CPU navigation remains explicit. A reset is announced and never presented as continued simulation state.

## Requirements

1. WHEN initializing or restoring graphics, THE SYSTEM SHALL report context, float draw support, pressure precision, texture and application limits, additive blending and per-mode support.
2. WHEN inspecting export or camera capabilities, THE SYSTEM SHALL report current encoder configuration support, streaming file picker and camera API availability without requesting permission.
3. WHEN an active mode becomes unsupported on a usable context, THE SYSTEM SHALL preserve motion, cancel interruptible work, preserve any pending file close outcome and select a verified compatible mode automatically.
4. WHEN graphics are lost, THE SYSTEM SHALL suspend work and await restoration before rebuilding resources and rechecking the requested mode.
5. WHEN no compatible mode remains, THE SYSTEM SHALL keep the page and clip accessible with Save JSON, retry when possible and explicit CPU navigation.
6. WHEN status changes, THE SYSTEM SHALL expose the reason, active mode and any precision change or tank reset in an accessible status region.

## Failure Modes & Edge Cases

1. WHEN extensions exist but drawing fails, THE SYSTEM SHALL mark only affected features unsupported and explain the failed probe.
2. WHEN context loss interrupts recording or export, THE SYSTEM SHALL retain complete ticks, preserve the prior clip if no tick completed and prevent partial export success.
3. WHEN a probe is unavailable, pending or stale, THE SYSTEM SHALL distinguish unknown support from failure and discard results from a previous context.
4. WHEN every candidate fails initialization, THE SYSTEM SHALL stop after one bounded pass and offer recovery without a retry loop.

## Acceptance Criteria

- **R1, R3, F1** — With successful R32F pressure allocation and an available float-blend extension, fail the additive draw probe. Physarum disables with its reason, Fluid retains R32F without a pressure warning and the other supported modes remain selectable.
- **R1, R6, F1** — In a separate run, pass the additive probe and fail only the R32F pressure pair allocation. Verify Fluid runs with R16F, the fallback warning appears once and Physarum remains available.
- **R2, F3** — Deny codec and picker separately. JSON and local replay remain usable with sufficient graphics. Count zero camera prompts, automatic downloads or outgoing device reports.
- **R3–R5, F2–F4** — Trigger failures with zero and multiple completed ticks, a pending stroke, unsaved prior motion and a slow export before file close. Verify the saved clip, aborted job, one attempt per candidate, no stale selection and no page navigation. Repeat across two context restorations.
- **R6** — Check keyboard navigation, visible focus and announced fallback reason under reduced motion and at 200% zoom.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `b195e46`, the failed additive probe, context recovery, mode-switch retry and unsaved navigation cases in `npm run test:browser`.
- Preserved Invariants: completed ticks, unsaved navigation warning, explicit camera consent, manual retry on unrelated faults.
- Call-Site Migration: retain `graphicsStatus` for the CPU page. Feed live selection, capability display and export controls from shared facts. Update the failed-switch retry test to cover both automatic capability fallback and unexpected errors.
- Rollback Criteria: if a clip is lost or retry loops occur, disable automatic selection and retain recording protection, probes and explicit retry.

## Design

Use a pure capability decision module. Each result carries a state (`supported`, `unsupported`, `temporarily-unavailable` or `unchecked`) and a display reason. Reuse the initialized context and existing allocation and `probeSwarm` tests. Derive maximum dimensions from the smaller of device and application limits. Key async codec checks by configuration and context generation. Feature detection does not imply camera authorization or a successful file save.

On a capability failure, stop through the session panel before replacing live resources. Preserve pause and reduced-motion behavior, clear stale input, dispose affected resources and announce the reset. Prefer Fluid, then Gray–Scott, Physarum and L-system, skipping failed or incompatible entries. On restoration try the requested compatible mode first. A lost context waits for restoration with the CPU link and clip available. Unexpected simulation errors, invalid chemistry and bad imports follow their existing error paths. Never retry those as capability failures.

Use the existing unsaved-work warning for explicit CPU navigation. Do not mark a clip saved when a download fails. Hide unavailable actions only if an accessible explanation remains available.

## Current State

- [verified] The studio probes additive blending separately from the selected pressure format. Modes are verified on use. Recovery checks the current context again and stops recording before live substitution. Replay retains the recorded mode sequence.
- [verified] CPU and WebGL2 occupy separate pages. Switching pages resets simulation state.
- [unverified] Physical Firefox, Safari and mobile recovery remain open in [16](16-hardware-performance.md).

## Tests

- `capabilityStates (R1–R2, F1, F3)`, `pressureFallbackOnly (R1, R6, F1)`, `fallbackOrder (R3, F4)`, `preserveMotionOnLoss (R3–R5, F2)`, `accessibleRecovery (R5–R6)`.
- Mutants to kill — infer pressure precision from blending, accept extension presence alone, reuse a stale result, overwrite saved motion with an empty clip, loop back to the failed mode or initiate navigation.

## Constraints

- Dependencies: [02](02-gpu-webgl2-port.md), [07](07-simulation-mode-interface.md), [09](09-physarum-mode.md), [12](12-green-engine-switch.md), [13](13-recording-safety.md), [14](14-accessibility-browser-hardening.md).
- Backward compatibility: Existing replay, JSON and navigation protections apply even when a live mode cannot start.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) and [hardware protocol](../../evidence/hardware/README.md).
