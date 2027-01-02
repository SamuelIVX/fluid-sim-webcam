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

The browser tests measure the actual shell and perform an RGBA16F draw and readback. A local HTTP fixture checks both transfer limits in Chromium with real worker requests, retries and a missing stylesheet. The capture fixture uses a synthetic video stream, the real worker and a cold cache. It checks pre- and post-opt-in bytes, local requests, storage and track release. Use a fresh browser context and account for every request including workers and retries.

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

Run `GPU_HARDWARE=1 npm run test:gpu -- chemistry.spec.ts` to check Gray–Scott on the local GPU. Both presets start from the same 64² patch fixture and run for 10,000 chemical substeps. Compare the V histograms within one run. Exact bin counts can vary by GPU.

Run `GPU_HARDWARE=1 SWARM_BUDGET=1 npm run test:gpu -- physarum.spec.ts` in Chrome to measure one million agents at 512². After 30 warmup frames, the fixture times 300 updates and draws, waiting for a one-pixel readback each frame. Record the renderer, OS, driver, Chrome version, median and p95. Software rendering and smaller swarms cannot qualify. The reference desktop is listed in the README.

For the large export check, run `GPU_HARDWARE=1 EXPORT_2048=1 npm run test:gpu -- export.spec.ts`. This scales a generated 512² recording to 2048², streams 120 VP9 frames to a temporary browser file and decodes each frame to verify dimensions and timing. The regular suite uses three frames at 64² for each format. The fixtures remove the temporary files after decoding.

Use the reported renderer to distinguish Metal from SwiftShader. Keep hardware timing outside CI. Stryker covers the deterministic pass schedule in `src/gpu/steps.ts`. Browser tests cover GPU resources, shaders and DOM wiring.

## Tracking checks

`npm run test:browser` uses generated video without a camera permission prompt. `npm test` covers identity assignment, timestamps, one pending frame, deadlines and shutdown. Production loads the [MediaPipe hand detector](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker?tab=Web) only in a dedicated worker. The pinned package references WebGPU types already supplied by TypeScript 7, so the local type root resolves that reference without installing duplicate DOM definitions.

For the M4 comparison, download the [MediaPipe two-hand test image](https://storage.googleapis.com/mediapipe-assets/right_hands.jpg) outside the repository. The test verifies its SHA-256 digest. Run the following with an absolute path.

```sh
GPU_HARDWARE=1 HAND_FIXTURE=/path/to/right_hands.jpg npm run test:gpu -- -g 'tracking comparison'
```

The benchmark moves the fixture across a 640×480 surface at a target 30 Hz while rendering the 512² WebGL2 solver at 1920×1080 with two 30-sweep projections. After 60 warmup frames it measures 300 intervals with tracking off, in a worker and on the main thread. The worker fixture times the detector call inside the production worker. Report frame intervals, executed and discarded ticks, inference duration, capture to result and capture to render submission separately. Software submission excludes display scanout. The main-thread comparison uses the classic WASM loader only in the test harness. Neither path opens a camera.

## Browser checks

Run `npm run build` and `npm run test:browser` against the Pages artifact. The accessibility suite lists each required state, logs rules that need manual review and attaches their selectors to the Playwright result. Missing scans and serious or critical axe findings fail the suite. No rule is disabled.

Axe cannot resolve text over the radial gradient. Recheck both ends whenever the palette or backgrounds change. Against the brightest stop (`#175454`), the lowest text contrast is 4.77:1 for the recording marker. Muted copy reaches 5.85:1, focus outlines 6.54:1 and control edges 3.87:1. The selected engine uses dark ink on mint at 14.04:1.

Also tab through both pages at 320 CSS pixels and 200% browser zoom. Check Stir, mode selection, Resume, Record, Replay and Escape. With a screen reader, verify the canvas name and current instructions, camera denial, recording status and focus return after cancellation. Confirm the tick counter never announces each frame.

### Production content security policy

Keep the enforcing meta element immediately after charset in both HTML files. Default loading, objects and base URL changes are denied. Scripts and styles load from the same origin, as do icons, the inference worker and local fetches. The worker fetches its model and compiles WASM in its own context. The document policy controls worker creation. It does not govern the separately served worker's own requests. The synthetic capture test checks those requests and successful inference.

The camera uses a MediaStream. Local files, Blob downloads and streaming exports work without broad Blob, inline script or evaluation permissions. Keep development tooling out of these permissions. The negative probe is isolated from normal resource checks. Recheck both paths after dependency changes.

Framing protection via `frame-ancestors`, report-only monitoring and a policy for the worker response require HTTP headers at the host. Meta elements do not provide those protections.

## Verification before merge

Run `npm run typecheck` for both the app and the strict no-emit JavaScript project. Browser imports inside the evidence script use the Pages base path, mapped to the checked-out TypeScript sources in `tsconfig.scripts.json`.

| Event | JavaScript and TypeScript CodeQL | Permissions and publication |
| --- | --- | --- |
| Same-repository PR to main | Local `codeql-pr`, no build | Contents and actions read only. No deployment. |
| Fork PR to main | Same after any required approval | Read-only token, no secrets. A rejected upload fails the job. |
| Dependency bot PR to main | Same when Actions runs | Same read-only path. No token upgrade or deployment. |
| Main push | Shared `codeql / analyze` | Only the scan gets security-events write. Publishing requires a successful scan, web, Renovate and baseline checks. |
| Schedule or manual dispatch | No CodeQL job runs | Existing verification jobs only. No publication. |

GitHub [allows PR-triggered code scanning uploads](https://docs.github.com/en/enterprise-cloud%40latest/code-security/reference/code-scanning/troubleshoot-analysis-errors/resource-not-accessible). Review the analysis and findings before merging. An incomplete upload is a failed check. No new required check or alert threshold has been configured. Keep the PR actions and queries aligned with the shared pin, without granting write permissions.

## Updating tracking assets

`npm ci` verifies the package archive. Independently verify the release tarball against the registry metadata and the lockfile's SHA-512 integrity in a clean directory. Extract the two `wasm/vision_wasm_module_internal.*` files there. Fetch the versioned model separately and compare its digest to the reviewed model pin. Compute SHA-256 on those inputs, never on staged outputs. Review all three ordered entries in `scripts/tracking-assets.json`, their source and version constraints in the script, the corruption fixtures and `public/THIRD-PARTY.txt` together.

Run `npm run build` twice, first from a clean checkout and then with the cache. Compare the three published hashes to the manifest. Compare the notice index, project license, package license files and MediaPipe NOTICE in the artifact against their sources. Keep the MPL source link aligned with the shipped version.

## Compare performance evidence

Use two clean checkouts on the same physical machine, with the same Chrome build, driver, OS, dependencies and fixture. Install the pinned dependencies in each. Keep generated files outside tracked paths. Run one collector at a time on an otherwise idle machine. New runs write a version 1 JSON file alongside the original report. Historical reports lack the full workload and ownership metadata, so they remain ineligible for automated comparison.

The example below measures mode changes and plant geometry. Set `BASE` and `CANDIDATE` to the two checkout paths. Both need the version 1 collector. The loop alternates which build goes first. Pair numbers begin at 1. The individual commands default to pair 1 and order 1 for exploratory runs.

```sh
set -e
out=$(mktemp -d)
for pair in 1 2 3; do
  order=1
  builds="baseline candidate"
  if [ "$pair" = 2 ]; then builds="candidate baseline"; fi
  for build in $builds; do
    checkout=$BASE
    if [ "$build" = candidate ]; then checkout=$CANDIDATE; fi
    (cd "$checkout" && EVIDENCE_PAIR="$pair" EVIDENCE_ORDER="$order" \
      EVIDENCE_DIR="$out/$build/$pair" node scripts/evidence.mjs modes)
    order=$((order + 1))
  done
done
for build in baseline candidate; do
  jq -s '.' "$out/$build"/*/modes.v1.json > "$out/$build.json"
done
node scripts/compare-evidence.mjs "$out/baseline.json" "$out/candidate.json"
```

Run this example under a POSIX shell with `jq` for grouping. The comparison command itself only requires Node and the project dependencies. It accepts a single sidecar or a JSON array per input. Preserve all individual runs and keep the two inputs separate. Replace `modes` and the corresponding file name with another collector as needed.

| Command suffix | Sidecar | Measurements |
| --- | --- | --- |
| `sweep` | `sweep.v1.json` | CPU and completed GPU ticks by grid and input, completed GPU display |
| `hardware` | `hardware.v1.json` | Fluid, fixed-population swarm when supported and guarded chemistry by input and repetition |
| `modes` | `modes.v1.json` | First selection on this context, repeated switches, plant geometry and completed draws |
| `tracking` | `tracking.v1.json` | Cadence, detector and submission timings using the pinned image |
| `vp9 batch` | `vp9-batch.v1.json` | Duration, bytes, per-channel error against references, estimated allocation and sampled RSS |
| `art` | `art.v1.json` | Duration, bytes, estimated allocation and sampled RSS |

Use the hardware setup below for camera fixtures and non-Mac driver identity. Use the same VP9 variant in both builds. Estimated working bytes come from the renderer plan. Peak RSS sums Chrome processes sampled every 200 ms and can miss short peaks. Neither measures live object ownership.

### Reading a comparison

The command prints JSON. Exit 0 covers valid results, including advisory regressions and inconclusive measurements. Exit 1 indicates malformed data, a failed correctness check or unbalanced ownership. Exit 2 lists incompatible conditions and suppresses comparative percentages. Sample SHA-256 digests cover the JSON encoding of each raw number array. They detect accidental changes, and cannot authenticate a report.

Timings use integer microseconds. The tool calculates nearest-rank median, P95 and P99 per series within each run. P99 and non-timing outcomes are descriptive. A median or scalar duration must worsen by more than 10% in every pair, or P95 by more than 15%, with every increase larger than the range of the corresponding baseline statistic. A zero baseline, insufficient pairing, mixed direction or a change within that range makes the metric inconclusive. Check individual metrics even when the overall result is inconclusive. Review numerical parity and decoded quality before attributing any improvement to a change.

Run `npm run test:gpu -- lifecycle.spec.ts` to check release on success, cancellation and failure. Counters observe explicit WebGL create/delete calls on the application’s HTML canvases, generated capture tracks, workers, video frames, encoders and file writers. They exclude detector-internal offscreen WebGL allocations and browser or driver caches. CI runs these checks and deterministic comparison fixtures without timing gates.

## Hardware studies

Run from a clean checkout with dependencies installed, a hardware-backed Chrome session and the verified MediaPipe image described above. Run the following commands in Bash, separately from other benchmarks. Keep new output outside the checkout.

On systems other than macOS, export `GPU_DRIVER` with the verified graphics driver name and version before running these commands. The harness detects the system Metal build automatically on macOS. The first command prepares the local MediaPipe files required by the tracking worker.

```bash
node scripts/tracking-assets.mjs || exit 1
d=$(mktemp -d)
EVIDENCE_DIR="$d" node scripts/evidence.mjs hardware
HAND_FIXTURE=/path/to/right_hands.jpg EVIDENCE_DIR="$d" node scripts/evidence.mjs tracking
for pair in 1 2 3; do
  variants=(baseline quality batch)
  if [ "$pair" = 2 ]; then variants=(batch quality baseline); fi
  for variant in "${variants[@]}"; do
    EVIDENCE_DIR="$d/matched$pair" node scripts/evidence.mjs vp9 "$variant" || exit 1
  done
done
GPU_HARDWARE=1 npm run test:gpu -- lsystem.spec.ts
RECOVERY_STUDY=1 GPU_HARDWARE=1 npm run test:gpu -- --headed -g workerRecoveryStudy
```

For [Spec 17](docs/evidence/vp9/README.md#reproduce), `baseline` uses the frozen single-frame writer, `quality` changes only its latency mode and `batch` exercises the production writer. The original experimental writer remains reproducible at the revision recorded in the Spec 16 data.

For Firefox, run `npx playwright install firefox`, `npm run build` and `PLATFORM_STUDY=firefox npm run test:browser -- platform.spec.ts`. Check Safari automation availability with `safaridriver --version`. Record skipped sessions and absent visibility events as unverified.

Follow the [hardware protocol](docs/evidence/hardware/README.md). Preserve machine and revision information. Review samples before publication. The retained JSONL files separate the hardware header from each chemistry group, tracking metadata from individual paths and each VP9 run from its peers. Recalculate the committed tables and verify the comparison digest with `npm test -- --maxWorkers=2 test/evidence`.

For physical response, run `node scripts/physical-response.mjs < annotations.json`. Supply a JSON object with `source` set to `external-video`, `input` set to `hand` or `mouse`, numeric `fps` of at least 120 and exactly 20 `trials` pairs of frame numbers. Use null for a missing response. The calculator multiplies each observed frame difference by 1000/fps, reports nearest ranks over successes and lists one-based missed trials separately. Keep footage private.
