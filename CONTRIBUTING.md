# Working on Fluid Sim Webcam

Use Node 24.24.0 with its bundled npm 11.21.3. With fnm installed, run `fnm use --install-if-missing` from the repository root. Keep `.nvmrc`, `engines` and `packageManager` aligned. CI verifies both versions before installing the lockfile.

## Local checks

```sh
npm ci
npx playwright install --with-deps chromium
npm run typecheck
npm run lint
npm test
npm run build
npm run test:browser
npm run test:mutation
```

Use `npm run dev` for development and `npm run preview` for the built artifact. Playwright starts its own preview server on port 4173, so stop a manual preview first. Run `npm run format` before submitting. Biome leaves Markdown and the installer-managed baseline unchanged.

## Adding a phase

Read the [spec index](README.md) and update the relevant spec alongside the change. Keep browser wiring in `src/main.ts`, pure support decisions in `src/capabilities.ts` and regression tests in `test/`. Use the module locations assigned by each phase. Exercise real browser behavior under `test/browser/`. A missing WebGL2 target fails the browser check. Record a supported hardware run separately before accepting numerical parity.

The initial browser tests measure the actual shell and perform an RGBA16F draw and readback. A local HTTP fixture checks both transfer limits in Chromium with real worker requests, retries and a missing stylesheet. Replace the shell-only request list with pre- and post-opt-in network measurements when 03 introduces the detector. Use a fresh browser context and account for every request including workers and retries.

Stryker mutates deterministic production TypeScript, excluding the DOM entry point. Review `reports/mutation/` for surviving mutants even above the 90% floor. The shared action tests changed files on PRs and all eligible files on main, weekly and manually. The scoped minimatch override addresses the advisory affecting Stryker's 10.x dependency. Re-evaluate it on Stryker upgrades.

## CI and publishing

- Require a successful Build / web run, Renovate validation, dependency review and both Shared verification jobs on PRs. Confirm hosted check names and app IDs before enabling protection.
- The shared baseline runs Gitleaks and validates workflow syntax and immutable references. Keep shared pin updates in the manual Renovate group. PR checks are read-only. The local dependency review step avoids the reusable job's PR comment permission.
- On main, CodeQL and the web and Renovate jobs must succeed. Pages checks the separate baseline for the same push SHA before deploying the tested artifact. It checks the live HTML and linked assets afterward. Investigate missing or failed checks before release. To roll back, revert through a PR and publish the newly verified build.

Keep inventory, credentials and settings snapshots outside this repository. Follow the owner review procedure in [Spec 00](docs/specs/active/00-project-foundation.md).

## WebGL2 checks

Run `npm run test:gpu` after Chromium installation for the browser fixtures. Playwright serves test modules locally through Vite on port 4174. Only the two demo pages ship in the production build. Run `npm run test:browser` after building to check both pages and their transfer budgets.

On the reference Mac with Chrome installed, run the following separately to keep readbacks out of the timing run except for the one-pixel completion check.

```sh
GPU_HARDWARE=1 npm run test:gpu
GPU_HARDWARE=1 GPU_SOAK=1 npm run test:gpu -- -g gpuSoak
```

Use the reported renderer to distinguish Metal from SwiftShader. Keep hardware timing outside CI. Stryker covers the deterministic pass schedule in `src/gpu/steps.ts`. Browser tests cover GPU resources, shaders and DOM wiring.
