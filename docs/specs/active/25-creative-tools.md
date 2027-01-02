# Spec: Creative tools and recording

## Objective

Let creators reopen, navigate, edit and export motion locally without losing the source clip. Make the file contract usable by external tools and show output limits before rendering.

## Scope

- Package / Module — export formats (A3), portable schema (A4) and editing (C6).
- Modifies — `src/record/{serialize,limits,Recorder,OfflineRenderer,media,fluid,panel}.ts`, capability probes, studio UI, schema generation tooling and fixtures under `test/record/`, `test/gpu/` and `test/browser/`.
- Off-limits — cloud accounts, remote conversion, automatic uploads and changes to the underlying timestep.

## Non-Goals

Keep 4K deferred pending new device and memory evidence. Exclude arbitrary scriptable presets and destructive overwrites. Codec availability is device-specific.

## Invariants

Keep original bytes available. Preserve the highest required recording version, stable event order and 60 Hz simulation. Respect 36,000 ticks, 60,000 events, 16 MiB files, 4 KiB motion headroom, 2048 pixels per output axis and the 512 MiB estimate. Reuse existing per-format limits.

## Requirements

1. WHEN selecting output, THE SYSTEM SHALL probe MP4/H.264 and short animated image candidates, retain VP9 and PNG, and show compatible choices with duration, frame count, memory and time estimates.
2. WHEN publishing a recording contract, THE SYSTEM SHALL generate versioned JSON Schema for representable Valibot constraints, list runtime-only checks and supply valid and invalid examples for each supported version.
3. WHEN navigating, THE SYSTEM SHALL support a keyboard-accessible timeline, bounded checkpoints, thumbnails, seeking, trimming, speed and looping. Keep edits reversible and the source immutable.
4. WHEN saving locally, THE SYSTEM SHALL support an opt-in IndexedDB library, explicit rename and delete actions, portable preset files and still exports. Revalidate stored content on open.
5. WHEN producing a file, THE SYSTEM SHALL report progress, support cancellation, wait for close and preserve the input and earlier successful outputs on failure.

## Failure Modes & Edge Cases

1. WHEN a probe, encoder, muxer or decoder fails, THE SYSTEM SHALL explain the failure and offer a compatible retry without switching formats silently.
2. WHEN a checkpoint is stale, incomplete or over budget, THE SYSTEM SHALL discard it and reconstruct from a valid earlier state or tick zero.
3. WHEN storage is denied, exhausted, interrupted or corrupt, THE SYSTEM SHALL retain the in-tab clip and offer file download. Do not evict user clips automatically.
4. WHEN a preset, trim or clip fails validation, THE SYSTEM SHALL reject it before replacing session state, allocating a renderer or opening an output.

## Acceptance Criteria

- **R1, R5, F1** — Decode actual outputs and verify container, dimensions, count, ordering, first and final content, timing within format precision and loop behavior. Exercise unsupported profiles, odd dimensions, partial batches, cancellation during write and failed close. Compare quality, time, bytes and peak memory with [VP9](../../evidence/vp9/README.md).
- **R2, F4** — Regenerate twice and require byte-identical artifacts. Check every supported version including 1–6, wrong declarations, unknown fields, invalid transitions, nonfinite inputs and byte boundaries. Every runtime-valid fixture must satisfy its schema. Explain each accepted structural fixture the runtime rejects.
- **R3, F2** — Compare sequential hashes with random seeks before, at and after mode, gradient, obstacle and force edits where supported. Test first and last ticks, single-frame trims, repeated loops, speed changes, invalidations and eviction. Equal source ticks on the same backend must match.
- **R4–5, F3–4** — Reopen after reload, simulate quota failure and interrupted transactions, reject corrupt entries, verify delete isolation, preset round trips and decoded still dimensions. Assert zero external transfers and unchanged source bytes after each failure.

## Refactor Baseline & Rollback

- Pre-Change Baseline — Record parent replay hashes, decoded VP9 and PNG fixtures, export timing, allocation peaks and cancel or close outcomes.
- Preserved Invariants — Keep normal import validation authoritative, isolated playback and explicit file selection.
- Call-Site Migration — Publish the contract and fixtures, add capability-gated writers behind the existing frame interface, then integrate editing, thumbnails and storage.
- Rollback Criteria — Withdraw individual writers on timing or corruption failures. Fall back to sequential replay and downloads. Preserve readers and access to existing library data.

## Design

### Portable files

Generate schemas from the supported structural constraints using a pinned dialect and deterministic ordering. Document semantic checks for event ordering, mode context, feature-version consistency and aggregate budgets. Check generated files for drift. Treat presets as bounded data with allowlisted keys. Share only through explicit file actions.

### Time and memory

Represent a selection as a half-open source tick interval. Reconstruct the prefix before rendering its first frame. Do not drop earlier state-changing events from a saved motion file. Persist edits separately from the source and define any portable edit format before accepting it. Map playback speed to presentation time while evaluating every required simulation tick. Derive timestamps from the absolute output index to avoid drift.

Key checkpoints by source identity, backend, grid, settings, revision and tick. Save all state required for deterministic continuation, including mode state, random generators and display history. Use sequential replay for modes without exact restoration. Bound checkpoint and thumbnail memory with eviction and include them in preflight. Invalidate stale asynchronous seeks on newer requests.

### Outputs and library

Probe the complete encode, package and decode path using a small local fixture. Select and document a short animation format, supported frame and duration caps and quality criteria before exposure. Gate candidates on decoded correctness and measured resource limits. Mark uncertain estimates as ranges or unavailable. Commit library updates transactionally and keep transient caches separate from user-owned clips.

## Current State

- [verified] [Spec 13](13-recording-safety.md) governs imports. [Spec 17](17-vp9-export-optimization.md) covers batching. The current [renderer](../../../src/record/OfflineRenderer.ts) steps sequentially.
- [unverified] Additional codec support, checkpoint cost and persistent storage quotas vary by browser.

## Tests

- `formatRoundTrip` (R1, R5, F1), `schemaMatrix` (R2, F4), `seekEquivalence` (R3, F2), `libraryRecovery` (R4–5, F3–4).
- Mutants to kill — omit the final batch, trust schema alone, seek without the prefix, publish a stale result or replace the source on failed save.

## Constraints

- Dependencies — Specs 06–07, 13–18 and 20–24. Reconcile the actual released versions after [Spec 24](24-portability-and-experience.md).
- Document any new dependency, license, bundle cost and browser fallback before adoption.
- Follow the [phase delivery rules](../../ROADMAP.md#delivery) and [physical validation plan](../../ROADMAP.md#hardware-validation).
