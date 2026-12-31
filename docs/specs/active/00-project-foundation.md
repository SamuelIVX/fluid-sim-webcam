# Spec: Project foundation

## Objective

Make a clean checkout reproducible before implementing the solver. Define how browser correctness, performance experiments and publication will be verified.

## Scope

- Package / Module: fluid-sim-webcam root and CI.
- Modifies: package.json, package-lock.json, .nvmrc, .gitignore, tsconfig.json, biome.json, vite.config.ts, playwright.config.ts, stryker.config.mjs, index.html, src/main.ts, src/style.css, src/capabilities.ts, test/capabilities.test.ts, .npmrc, test/browser/capabilities.spec.ts, test/assets.test.ts, test/assetBudget.ts, test/browser/transfers.spec.ts, .github/workflows/{shared-baseline,build,pages}.yml, .github/renovate.json, README.md and CONTRIBUTING.md.
- Off-limits: 01–02 solver modules, 03–04 tracking, 05–06 interaction and recording, 07–10 modes and 11 evidence.

## Non-Goals

No solver, tracking or benchmark implementation. License selection remains with the owner.

## Invariants

Local and CI checks use the same pinned toolchain and lockfile. Hardware results identify the measured environment.

## Requirements

1. WHEN a contributor starts from a clean clone, THE SYSTEM SHALL support the documented install and verification commands.
2. WHEN a change enters CI, THE SYSTEM SHALL run shared safeguards and project checks on the proposed revision.
3. WHEN the browser suite starts, THE SYSTEM SHALL record renderer and probe actual WebGL2 drawing and readback.
4. WHEN testable TypeScript logic lands, THE SYSTEM SHALL exercise the phase mutation targets.
5. WHEN the page loads and again when the user enables tracking, THE SYSTEM SHALL enforce separate shell and tracking budgets.
6. WHEN a verified default-branch commit deploys, THE SYSTEM SHALL publish its exact build to GitHub Pages.
7. WHEN adopting shared CI, THE SYSTEM SHALL verify enrollment, caller pins, compatible jobs and hosted results on the intended repository.
8. WHEN changing repository settings, THE SYSTEM SHALL apply only the reviewed single-repository diff and verify the resulting policy.

## Failure Modes & Edge Cases

1. WHEN the renderer lacks a required format, THE SYSTEM SHALL report an unsupported run and block parity approval.
2. WHEN a PR or failed revision requests deployment, THE SYSTEM SHALL leave the previous site intact.
3. WHEN identity, permissions, eligibility or the saved settings baseline changes, THE SYSTEM SHALL block the affected operation and require a fresh plan.
4. WHEN an expected CI job is missing, skipped or failing, THE SYSTEM SHALL withhold adoption approval and preserve existing protections.

## Acceptance Criteria

- **R1** — The pinned Node version and npm ci reproduce the build, typecheck, lint and tests without global packages.
- **R2** — A type error, a Biome violation and a failed unit assertion each block publication.
- **R3** — A known texel survives a headless Chromium draw and readback with the reported renderer.
- **R4** — The report lists killed and surviving mutants by module, with a regression test or justification for every survivor.
- **R5** — On a cold cache, the shell transfers ≤500 KiB and no tracking assets before opt-in. After opt-in, the model, WASM and tracking code together transfer ≤25 MiB through detector readiness. Test each limit exactly and one byte over, independently.
- **R6** — The project URL and referenced assets return HTTP 200 and the page initializes under its repository subpath.
- **R7** — Installer verification and actionlint pass. On the PR head and merged main revision the expected jobs for each event succeed with the recorded names and app IDs. The main caller matches the reviewed pin and the drift report is clean.
- **R8** — A post-change audit matches the approved fields and preserves unrelated settings. Record the before/after diff privately and verify required checks against actual hosted results.
- **F1** — A masked required capability cannot produce a green comparison.
- **F2** — Deployment runs only for the verified main SHA.
- **F3** — A wrong numeric ID, concurrent edit or deletion request with an open PR produces no settings write.
- **F4** — A missing or renamed required job prevents rollout without relaxing the existing gate.

## Design

### Toolchain and checks

Pin an exact Node patch version in .nvmrc and have CI read that file. Pin npm in package.json and check both versions before installing. Use Vite with TypeScript strict and noUncheckedIndexedAccess. Validate unknown detector and recording inputs before narrowing. Disallow implicit and explicit any. Commit the npm lockfile and configure Renovate. Ignore secrets, dependencies, generated builds and reports. Document setup, module layout and contribution checks in CONTRIBUTING.md.

Use npm ci, npm run dev, npm run typecheck (strict app and script projects, no emit), npm run lint (Biome check), npm run format (Biome write), npm test (Vitest), npm run test:browser (Playwright), npm run test:mutation (Stryker) and npm run build (Vite). Install the pinned Playwright Chromium build before browser tests. Limit Stryker to deterministic TypeScript logic including CPU math, tracking transforms, scheduling and serialization. Exercise GLSL through parity fixtures. Activate mutation checks with the first eligible module.

Use software WebGL2 in an isolated CI browser and log capabilities. Require a supported browser run for parity if CI lacks the necessary draw targets. Keep timing tests on physical devices. Serve Vite under /fluid-sim-webcam/ and publish only the successful main artifact.

Provisional transfer limits on a cold cache are 500 KiB compressed for initial HTML, JS and CSS combined and 25 MiB for deferred model, WASM and tracking code. Measure compressed response body bytes across all origins. Sum deferred requests separately from the shell, including worker imports and retries. Use controlled responses for the boundary tests in 00. Repeat with the real tracking bundle in 03 and fail if readiness or byte accounting is incomplete.

### Shared CI adoption

1. Verify authorship, exact owner/name, repository ID, admin access, public visibility and main branch. Exclude forks, mirrors and archives. Enroll only this approved repository through private inventory review. Synchronize the local audit inventory, digest and identity tests privately. Keep inventories, credentials and settings snapshots out of the public repository. Review any reporting app access separately.
2. From a clean branch based on current main, record existing triggers, permissions, jobs, required checks, artifacts and deployment gates. Use the reviewed SamuelIVX/workflows release (initial reference v1.3.0, `1773994fe354f1ac215a9e12c7d59903b9d26195`). Run the installer’s `plan`, inspect the diff, then `install --apply` with the same profile, `verify` and `actionlint`. Pin callers to the full reviewed SHA with a version comment.
3. Install baseline Gitleaks, actionlint and immutable-reference validation. Use shared Node checks only when runtime pins, root lockfile and script contracts match. Otherwise run project checks locally in the consumer workflow. Evaluate shared CodeQL, dependency review, Renovate validation and Stryker jobs against their prerequisites. Keep WebGL2 and Playwright tests, mutation thresholds and Pages publication under project control. Use read-only PR permissions without deployment credentials. [Spec 15](15-ci-integrity-verification.md) runs the equivalent no-build CodeQL steps locally in the PR workflow for main targets, keeping the reusable write-scoped scan on main pushes only. See the [event matrix](../../../CONTRIBUTING.md#verification-before-merge).
4. Verify checks on the exact PR and main commits before marking adoption complete. Review shared pin updates separately in Renovate. Run installer drift checks after updates and periodically. Preview updates or rollback, repeat verification and revert the adoption commit if the first installation breaks existing checks.

### Repository settings

Run `repoctl.py audit` and `plan` for this repository only. Save prior state and review the diff with the owner before applying. Recheck state immediately before writes. Stop on concurrent edits, verify afterward with audit and drift, and use a separately reviewed restore plan for mismatches.

Target a concise description, squash-only merging and a homepage once the deployed URL is verified. Plan automatic branch deletion separately when no PRs are open and only one branch remains. Manage main protection, required status checks and dependency auto-merge outside repoctl. Review these changes separately after stable check names and app IDs are verified. Require green checks for eligible Renovate updates and manual review of shared workflow pins.

### Early experiments

The owning phases run these experiments as soon as the named paths exist. Record configurations, failures and resulting decisions before extending each path.

1. In 02, test just the CPU and half-float GPU advection fixtures before building the remaining passes. Investigate sampling or storage differences before adjusting tolerances.
2. In 03 and 05, compare a worker with throttled main-thread inference under a 512² loop with two 30-sweep projections. Use the main-thread path only as a benchmark. Tune the production worker cadence using the measurements in spec 11. Report missed budgets and fallback behavior.
3. In 06, round-trip a recording, verify same-setting hashes and decode a 120-frame 2048² export on both reference platforms. Check duration, peak memory and PNG fallback. Revise the export limits if required.

## Current State

- [verified] Local Chromium with SwiftShader drew and read back RGBA16F (0.25, 0.5, 1, 1). The masked extension test showed the unsupported state. The shared workflow installer verified the baseline against v1.3.0.
- [verified] The owner approved squash-only merging, automatic branch deletion and Pages via Actions. The settings audit matched the plan.
- [unverified] Hosted PR and main checks, deployed asset responses and protection rules require follow-up on the corresponding GitHub revisions. Measure actual tracking transfers in 03.
- [verified] The shared Stryker action imports stryker.config.mjs and shared Renovate validation reads .github/renovate.json. The project build reads .nvmrc directly to enforce the exact npm and Node versions.

## Tests

- `cleanCheckout` (R1)
- `ciFailures` (R2)
- `browserProbe` (R3)
- `mutationReport` (R4)
- `assetBudget` (R5)
- `pagesSmoke` (R6)
- `sharedCiAdoption` (R7)
- `repositorySettingsAudit` (R8)
- `unsupportedRenderer` (F1)
- `deployGuard` (F2)
- `staleSettingsPlan` (F3)
- `missingHostedCheck` (F4)

Mutants to kill — disable strict checks, eagerly load the detector, treat missing GPU support as a pass, deploy a PR, skip deferred bytes, trust a stale plan, accept missing jobs.

## Constraints

- Dependencies: None. Both 01 and 03 follow this phase.
- Backward compatibility: Publish command changes in the contributor guide and keep browser checks available to all later specs.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) defines fixtures for subsequent phases.

## Context

The [release plan](../../../README.md) separates browser correctness checks from measurements on reference hardware.
