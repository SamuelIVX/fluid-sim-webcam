# Spec: Conditional engineering improvements

## Objective

Resolve measured reliability and performance problems without introducing speculative complexity. Give every [conditional item](../../ROADMAP.md#conditional-work) an explicit decision even when no production change qualifies.

## Scope

- Package / Module — reliability (H1, B3), simulation performance (M4, B2, D2–D3), mode ownership (D4), resource and input policies (C) and architectural deferrals (D8).
- Modifies — the roadmap decision record and supporting evidence first. Eligible code owners include `src/tracking/`, `src/gpu/`, `src/sim/`, `src/app/`, `src/record/` and the CPU reference. Name exact callers, tests and affected specs for each accepted change before implementation.
- Off-limits — automatic retries without a trigger, disabling validation, changing repository protections, application rewrites and cloud storage.

## Non-Goals

Do not repeat [Spec 26](26-computational-research.md) experiments without a changed hypothesis or missing measurement. Do not combine unrelated refactors with a measured fix.

## Invariants

Keep the existing path as a comparison control. Preserve explicit camera stop, local processing, fixed ticks, recording compatibility, bounded resource ownership and the numerical oracle. Rejection and deferral are valid outcomes.

## Requirements

1. WHEN reviewing an item, THE SYSTEM SHALL document the symptom, reproduction, affected devices, baseline, target, correctness limits, evidence source, owner and decision. Missing triggers keep the existing behavior.
2. WHEN routine tracking timeouts justify recovery, THE SYSTEM SHALL allow at most one controlled restart per explicit tracking session. Terminate the old worker, reject stale results and honor stop throughout recovery.
3. WHEN chemistry or pressure experiments qualify, THE SYSTEM SHALL verify the candidate against the shipping control on the target workload before adoption.
4. WHEN measured stalls or repeated allocations justify caching, pooling or pass consolidation, THE SYSTEM SHALL bound retained resources and invalidate incompatible or lost-context objects.
5. WHEN new modes expose duplication or demand for larger grids and adjustable physics, THE SYSTEM SHALL demonstrate the specific limitation and update all affected integration and replay contracts before exposure.
6. WHEN physical evidence justifies adaptive tracking cadence, THE SYSTEM SHALL bound rate changes, protect capture and verify end-to-end response.

## Failure Modes & Edge Cases

1. WHEN evidence is missing, mismatched or inconclusive, THE SYSTEM SHALL retain the baseline and record what would reopen the item.
2. WHEN the user stops, permissions change or a retry fails, THE SYSTEM SHALL cancel pending work, release resources and return to manual recovery without another automatic attempt.
3. WHEN a change violates correctness, latency, resource, privacy or recording guarantees, THE SYSTEM SHALL withhold it and preserve existing readers and controls.

## Acceptance Criteria

- **R1, F1** — Every row below has a disposition and evidence or an explicit missing trigger. With no qualifying items the review ends with a documentation update and no production diff.
- **R2, F2** — Reproduce timeout, late completion, second timeout, explicit stop during restart, permission loss and source switch. Assert at most one replacement, no stale input and zero live tracks after stop.
- **R3–4, F3** — Repeat the matched research workload. Require exact chemistry failure ticks, applicable solver tolerances, a measured gain against the declared target and no regression outside the declared limits. Repeat Spec 20 lifecycle cycles, resize, failed allocation, context restoration and disposal. Count live resources after each cycle.
- **R5, F3** — Run each registered mode through selection, capability failure, controls, validation, save, replay and teardown. Reject invalid coefficients and over-budget grids before mutation. Test old clips and new settings at live and scaled replay sizes.
- **R6, F1–3** — Compare fixed and adaptive traces and repeat the [physical protocol](../../ROADMAP.md#hardware-validation). Meet the hand median below 100 ms with zero misses on the acceptance fixture. Check hidden return and unchanged recording behavior.

## Refactor Baseline & Rollback

- Pre-Change Baseline — Pin the affected parent revision, trigger fixture and comparable device measurements under Specs 16 and 20.
- Preserved Invariants — Explicit stop wins, existing clips stay readable and unsupported options stay unavailable.
- Call-Site Migration — For each eligible row, identify the smallest shared owner, add a failing test, change callers together and rerun combined checks. Use reviewable commits.
- Rollback Criteria — Revert a failing change independently. Release cached resources, restore manual or original behavior, retain necessary playback support and record the reason.

## Design

### Decision record

For each row record the observed problem, reproduction link, predeclared success criterion, measured result, remaining uncertainty and one decision. Adopt only after the trigger and verification both pass. Reject a tested candidate that misses its target. Defer missing evidence and specify the next measurement. Keep architectural requests outside this implementation.

| Candidate | Trigger | Verification before adoption |
| --- | --- | --- |
| Tracking restart | Reproducible ordinary-use inference timeouts | Use worker generation IDs, clear pending inputs, terminate before replacing and keep a single retry budget until explicit restart by the user |
| Chemistry readback | Spec 26 shows faster complete validation | Preserve the first invalid tick and prevent unverified display or export |
| Shader caching | Cold or repeated switches show compilation stalls | Compare cold and warm switches, key by context and program variant, bound entries and invalidate on loss |
| Pressure solver | Spec 26 demonstrates better convergence or throughput at target resolution | Repeat independent parity, stability and memory checks. Version any replay-visible solver choice |
| Mode registry | A real new mode duplicates control, validation, capability or registration logic | Identify the repeated decision and migrate only that responsibility. Preserve mode IDs and file semantics |
| Pass consolidation or pooling | Profiling identifies bandwidth or allocation pressure | Compare draw order, texture aliasing, retained bytes, teardown and completed-frame tails |
| Larger grids | A target workload fits time and memory limits | Include simultaneous live and export targets, device limits and allocation failures. Keep current caps until separately validated |
| Viscosity and diffusion | A defined use case passes parity and frame budgets | Replace zero-only recording constraints through a versioned change. Check coefficient units, stability, scratch and scale behavior |
| Tracking cadence | Physical latency or sustained-load measurements show a problem | Use bounded rates and cooldown, compare misses and freeze input-affecting changes during recording |
| Rewrite or remote storage | An unresolved technical blocker for a rewrite, or demand plus a privacy design for remote storage | Require a separate owner decision and scope. Keep both outside this phase |

### Evidence ownership

Link outcomes from the roadmap to the original raw runs. Distinguish baseline, rejected control and shipped path. Keep browser timing advisory in shared CI. If a later device contradicts an earlier result, publish both identities and narrow the support claim.

## Current State

- [verified] The [audit disposition](../../ROADMAP.md#audit-disposition) retains manual tracking recovery and the synchronous chemistry guard. The [hardware study](../../evidence/hardware/README.md) reports comparison controls.
- [unverified] The later research outcomes and device-specific triggers require evidence at phase review.

## Tests

- `decisionCoverage` (R1, F1, documentation review), `singleRestart` (R2, F2), `validatedSpeedup` and `boundedResources` (R3–4, F3), `modeAndPhysicsReplay` (R5, F3), `physicalCadence` (R6, F1–3). Add executable cases only for promoted behavior.
- Mutants to kill — reset the retry budget on worker creation, reuse a stale context, skip a validation tick, omit scratch memory or adapt during recording.

## Constraints

- Dependencies — Specs 03–07, 13, 16, 18–20 and the reviews of Specs 23–26. Use Spec 24 for quality policy and Spec 25 for format compatibility.
- Keep the evidence threshold specific to the problem. A single-device result cannot establish general support.
- Follow the [phase delivery rules](../../ROADMAP.md#delivery) and [physical validation plan](../../ROADMAP.md#hardware-validation).
