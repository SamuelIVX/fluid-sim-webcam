# Spec: Project foundation

## Objective

Make a clean checkout reproducible before implementing the solver. Define how browser correctness, performance experiments and publication will be verified.

## Scope

- Package / Module: fluid-sim-webcam root and CI.
- Modifies: package.json, package-lock.json, .nvmrc, .gitignore, tsconfig.json, biome.json, vite.config.ts, playwright.config.ts, stryker.config.json, index.html, src/main.ts, test/browser/capabilities.spec.ts, test/assets.test.ts, .github/workflows/{baseline,build,pages}.yml, renovate.json, README.md and CONTRIBUTING.md.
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
5. WHEN the initial page loads, THE SYSTEM SHALL enforce separate shell and tracking budgets.
6. WHEN a verified default-branch commit deploys, THE SYSTEM SHALL publish its exact build to GitHub Pages.

## Failure Modes & Edge Cases

1. WHEN the renderer lacks a required format, THE SYSTEM SHALL report an unsupported run and block parity approval.
2. WHEN a PR or failed revision requests deployment, THE SYSTEM SHALL leave the previous site intact.

## Acceptance Criteria

- **R1** — The pinned Node version and npm ci reproduce the build, typecheck, lint and tests without global packages.
- **R2** — A type error, a Biome violation and a failed unit assertion each block publication.
- **R3** — A known texel survives a headless Chromium draw and readback with the reported renderer.
- **R4** — The report lists killed and surviving mutants by module, with a regression test or justification for every survivor.
- **R5** — Before camera opt-in, no model or inference assets transfer and the shell stays within budget.
- **R6** — The project URL and referenced assets return HTTP 200 and the page initializes under its repository subpath.
- **F1** — A masked required capability cannot produce a green comparison.
- **F2** — Deployment runs only for the verified main SHA.

## Design

### Toolchain and checks

Pin an exact Node patch version in .nvmrc and have CI read that file. Pin npm in package.json and check both versions before installing. Use Vite with TypeScript strict and noUncheckedIndexedAccess. Validate unknown detector and recording inputs before narrowing. Disallow implicit and explicit any. Commit the npm lockfile and configure Renovate. Ignore secrets, dependencies, generated builds and reports. Document setup, module layout and contribution checks in CONTRIBUTING.md.

Use npm ci, npm run dev, npm run typecheck (tsc --noEmit), npm run lint (Biome check), npm run format (Biome write), npm test (Vitest), npm run test:browser (Playwright), npm run test:mutation (Stryker) and npm run build (Vite). Install the pinned Playwright Chromium build before browser tests. Limit Stryker to deterministic TypeScript logic including CPU math, tracking transforms, scheduling and serialization. Exercise GLSL through parity fixtures. Activate mutation checks with the first eligible module.

Adopt the SamuelIVX/workflows baseline for secrets, actionlint and immutable references. Pin reviewed workflows by full SHA. Run project checks on PRs and main. Use software WebGL2 in an isolated CI browser and log capabilities. Require a supported browser run for parity if CI lacks the necessary draw targets. Keep timing tests on physical devices. Serve Vite under /fluid-sim-webcam/ and publish only the successful main artifact.

Provisional transfer limits on a cold cache are 500 KiB compressed for initial HTML, JS and CSS combined and 25 MiB for deferred model, WASM and tracking code. Count same-origin assets too. Test the shell independently of the camera download.

### Early experiments

The owning phases run these experiments as soon as the named paths exist. Record configurations, failures and resulting decisions before extending each path.

1. In 02, test just the CPU and half-float GPU advection fixtures before building the remaining passes. Investigate sampling or storage differences before adjusting tolerances.
2. In 03 and 05, compare a worker with throttled main-thread inference under a 512² loop with two 30-sweep projections. Use the main-thread path only as a benchmark. Tune the production worker cadence using the measurements in spec 11. Report missed budgets and fallback behavior.
3. In 06, round-trip a recording, verify same-setting hashes and decode a 120-frame 2048² export on both reference platforms. Check duration, peak memory and PNG fallback. Revise the export limits if required.

## Current State

- [verified] The repository contains planning documents only.
- [unverified] Check software rendering support, model sizes and installation times in the implementation PR.

## Tests

- `cleanCheckout` (R1)
- `ciFailures` (R2)
- `browserProbe` (R3)
- `mutationReport` (R4)
- `assetBudget` (R5)
- `pagesSmoke` (R6)
- `unsupportedRenderer` (F1)
- `deployGuard` (F2)

Mutants to kill — disable strict checks, eagerly load the detector, treat missing GPU support as a pass, deploy a PR.

## Constraints

- Dependencies: None. Both 01 and 03 follow this phase.
- Backward compatibility: Publish command changes in the contributor guide and keep browser checks available to all later specs.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract) defines fixtures for subsequent phases.

## Context

The [release plan](../../../README.md) separates browser correctness checks from measurements on reference hardware.
