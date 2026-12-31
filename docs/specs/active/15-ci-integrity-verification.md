# Spec: CI, supply-chain integrity and numerical verification

## Objective

Report CodeQL results before merge, verify every staged detector asset independently and typecheck the build scripts. Require an explicit project license and protect the existing CPU/GPU corner rule with a differential test.

## Scope

- Package / Module: `fluid-sim-webcam` / repository checks, staged assets, licensing and the numerical oracle.
- Modifies: `.github/workflows/build.yml`, `scripts/tracking-assets.mjs`, `scripts/evidence.mjs`, `package.json`, `package-lock.json`, `README.md`, `CONTRIBUTING.md` and [00](00-project-foundation.md).
- Add `scripts/tracking-assets.json`, `test/scripts/tracking-assets.test.ts`, `tsconfig.scripts.json` and an owner-approved `LICENSE`. Extend `test/gpu/operators.ts`, `test/gpu/parity.test.ts` and `test/cpu/solver.test.ts`.
- Off-limits: Settings changes, deployment credentials and the shared repository itself (00), solver and shader behavior (01–02), detector internals (03) and benchmark values (11).

## Non-Goals

No dependency upgrade, new solver rule, change of hosting provider or automatic license selection. Repository ownership and third-party terms stay separate.

## Invariants

The existing browser, GPU, soak, mutation, dependency and baseline checks remain enforced. The 90% mutation floor and numerical tolerances stay fixed. Only a verified main revision may publish. Both the npm integrity check and independent runtime asset checks remain required.

## Requirements

1. WHEN a PR targets main, THE SYSTEM SHALL run one compatible JavaScript/TypeScript CodeQL analysis for each eligible revision and surface the outcome before merge.
2. WHEN preparing a development or production build, THE SYSTEM SHALL check the SHA-256 of the model, WASM module and JavaScript loader against independently reviewed expected values before staging and again before success.
3. WHEN `npm run typecheck` runs, THE SYSTEM SHALL check both JavaScript entry scripts and their local helpers under strict settings alongside existing TypeScript checks.
4. WHEN a backtrace samples a corner, THE SYSTEM SHALL match independently calculated velocity and scalar results on CPU and WebGL2 for all four corners.
5. WHEN the owner selects a license, THE SYSTEM SHALL ship its approved text, consistent SPDX metadata, usage guidance and separate third-party notices.

## Failure Modes & Edge Cases

1. WHEN a fork or restricted token cannot upload analysis, THE SYSTEM SHALL keep the contribution path unprivileged and make incomplete coverage visible.
2. WHEN a manifest entry is missing, duplicated, malformed or mismatched, THE SYSTEM SHALL fail staging without accepting the affected output or printing its contents.
3. WHEN a script has an invalid Node or browser-boundary type, THE SYSTEM SHALL fail the same typecheck command used by CI.
4. WHEN a field comparison fails, THE SYSTEM SHALL report backend, precision, corner, field and first failing sample.
5. WHEN license selection or attribution review is incomplete, THE SYSTEM SHALL leave the licensing requirement open and preserve existing notices.

## Acceptance Criteria

- **R1, F1** — Capture a trigger and permissions matrix for a same-repository PR, fork, dependency bot, main push, schedule and manual run. Demonstrate one analysis on an eligible PR and the existing main analysis. A failed analysis blocks publication on main. No PR can deploy or read deployment credentials. Report any untested restricted path explicitly.
- **R2, F2** — Clean staging and a warm cache produce identical verified bytes. Flip one byte independently in each input and output. A bad source or staged file fails before consumption. A corrupt model cache may recover only through a newly verified download. Missing or mismatched manifest versions fail.
- **R3, F3** — Demonstrate a failing temporary type error in each script and a clean pass after removal. Existing strictness and the 14 policy tests remain intact.
- **R4, F4** — For each corner, check horizontal, vertical and scalar results for a diagonal and a single-wall sample. CPU and GPU each match the independent oracle within 0.001 absolute error, then match one another within that tolerance. Reject nonfinite results.
- **R5, F5** — Compare the full license text, root package metadata, applicable lockfile root entry and README against the owner's choice. Check source and built third-party notices separately. Verify GitHub detection on the default branch after merge or record it as pending with the reason. Licensing is required for completion.

## Refactor Baseline & Rollback

- Pre-Change Baseline: `d89afcb` runs CodeQL on main pushes, checks the downloaded model and copies the loader and module from the locked package. Reproduce with `npm ci`, `npm run typecheck` and `npm run build`.
- Preserved Invariants: Immutable shared action references, existing required checks, read-only untrusted contributions, trusted deployment and unchanged field values.
- Call-Site Migration: Keep `predev` and `prebuild` on the same staging entry point. Extend the local typecheck command. Update the workflow caller, setup guide and 00 together. Document 15 as the approved extension to 00 once license selection is complete.
- Rollback Criteria: Revert a broken workflow caller to the reviewed pin if checks disappear, permissions expand unexpectedly or publishing bypasses verification. Block invalid assets. Restore the last trusted package and manifest together. Resolve licensing discrepancies with the owner before publication.

## Design

### CodeQL and script checks

Compare the pinned [shared workflow](https://github.com/SamuelIVX/workflows/blob/1773994fe354f1ac215a9e12c7d59903b9d26195/.github/workflows/codeql.yml) with the consumer. Retain the main push job and extend eligibility to PRs targeting main. Check for duplicate default scanning first. Keep the existing language and no-build analysis. Scope any necessary upload permission to the analysis job. Preserve the read-only PR policy in 00. If the pinned workflow needs a write grant that conflicts with that policy, require an owner-reviewed policy decision or compatible read-only workflow before enabling it. Never use a privileged checkout of untrusted code.

Validate syntax, pins, hosted job names and app IDs before recommending a required-check change. Distinguish a completed scan from a branch rule that blocks findings. Document restricted-token behavior and avoid a required check that can never report. Settings changes require separate owner review.

Use a separate no-emit TypeScript project with `allowJs`, `checkJs`, strict checks and Node types for `scripts/*.mjs`. Type browser callbacks and external inputs at their boundaries. Keep Vite and app compiler settings intact. Include the new manifest reader. Do not use blanket suppression.

### Asset integrity

| Runtime file | Source of expected bytes |
| --- | --- |
| hand_landmarker.task | Versioned model URL and existing pinned SHA-256 |
| vision_wasm_module_internal.wasm | Reviewed distribution of the locked MediaPipe release |
| vision_wasm_module_internal.js | Loader from the same reviewed release |

Commit one manifest with fixed names, versions, sources and lowercase 64-digit SHA-256 values. During upgrades verify the candidate package against its trusted distribution and lockfile, derive hashes in a clean environment, review the diff and update fixtures together. Never learn expected values from the current build output.

Verify the bytes to be written, stage through temporary files, re-read and verify the destination before returning success. Clean incomplete outputs on failure. Preserve the local cache and existing model timeout. Test missing files, truncation, bad downloads, stale versions and write corruption with isolated fixtures.

### Corners

At each interior corner with scalar 8 and velocity (4, −2), the two neighboring ghost faces copy the scalar and negate opposite velocity components. Their mean is scalar 8 and velocity (0, 0). The shader's diagonal clamp and zero velocity give the same values. Add this derivation to the README oracle.

For an isolated advection test, supply an independent flow that moves the backtrace half a cell outward on each axis at dt=1/60. Use unit decay. The four equal weights yield scalar 8 and velocity (1, −0.5) after interpolation. A half-cell crossing of the x wall alone yields (0, −2), and of the y wall alone yields (4, 0). Mirror the driving flow for each corner. Compute expected values without calling either implementation.

### Licensing

Record the owner's exact license, attribution and year before adding the root text. The owner selected MIT with Copyright (c) 2026 Samuel Hernandez. Keep `private` unchanged. Inventory the model, loader, WASM and bundled dependencies, retain required notices in the production artifact and document their terms separately. Do not relicense third-party material or claim that a later repository revert withdraws rights already granted.

## Current State

- [verified] The pinned reusable workflow requests security-events write access. At `9848589` the caller limited CodeQL to pushes. The default branch build depends on that job for publishing.
- [verified] The package lock pins MediaPipe. The staging script copies one WASM module and one JavaScript loader plus LICENSE and NOTICE. Before this change only the separately fetched model had a dedicated digest.
- [verified] At `d89afcb` 01 specifies averaged corners and `ghostCells` exercises them. The root package at that revision had no selected license.
- [verified] Default scanning was unconfigured. The [main scan](https://github.com/SamuelIVX/fluid-sim-webcam/actions/runs/53039551630/job/164235370987) succeeded under GitHub Actions app 15368. The owner chose local read-only PR steps. See the [event matrix](../../../CONTRIBUTING.md#verification-before-merge). No branch rules changed.
- [verified] The registry tarball matched the lockfile SHA-512 for Tasks Vision 1.5.0 before extracting the two runtime files for SHA-256. The source and destination corruption tests cover all three pins. CPU and WebGL2 passed all 12 corner samples.
- [verified] The project uses MIT. [Third-party notices](../../../public/THIRD-PARTY.txt) identify separately distributed material.
- [unverified] Hosted PR upload requires a PR revision. Fork and bot token behavior needs corresponding contributions. GitHub license detection requires the license on main.

## Tests

- `codeqlEventMatrix (R1, F1)`, `stagedAssetIntegrity (R2, F2)`, `scriptTypecheck (R3, F3)`
- `diagonalCornerParity (R4, F4)`, `licenseAndNotices (R5, F5)`

Mutants to kill — skip the loader, hash the source twice, accept an unpinned version, bypass a failed upload, swap reflected signs, zero the scalar corner or copy diagonal velocity.

## Constraints

- Dependencies: [00](00-project-foundation.md), [01](01-cpu-reference-solver.md), [02](02-gpu-webgl2-port.md), [03](03-webcam-hand-tracking.md), [14](14-accessibility-browser-hardening.md).
- Backward compatibility: Preserve published asset locations, script entry points, trusted main checks and the existing permission boundary.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract), items 1 and 3.
