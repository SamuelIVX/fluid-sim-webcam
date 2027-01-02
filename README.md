# fluid-sim-webcam

[Open Ink studio](https://samuelivx.github.io/fluid-sim-webcam/gpu.html) to paint with your index finger, a mouse, touch or a pen. Choose **Enable camera** and hold your hand in view to start drawing. Drag on the tank to take over, then choose **Use hand** to switch back. Speed controls brightness by default. Pick a fixed color, change the brush radius or adjust how much dye remains after each tick.

Choose **Gradient** under **Ink** to map slow and fast strokes to different colors. Start with one of seven presets, then adjust two to eight stops with the color picker or a hex value. Existing dye keeps its color. **Export preset** saves just the stops and format version. **Import preset** reads a local JSON file up to 4 KiB. **Reset** restores the selected preset or Aurora after an import.

In WebGL2 Fluid, raise **Vorticity** to keep swirls spinning longer. Start at 0.25 for a subtle effect or try 2 for stronger curls. Zero restores the original solver. The [calibration report](docs/evidence/vorticity/README.md) covers the six settings, their memory cost and measured accuracy.

[Explore the benchmark report](docs/evidence/README.md) for CPU and GPU timings, four views of a single fluid tick and a [2048² replay](docs/evidence/replay.webm).

Choose **Gray–Scott** under **Mode** to grow patterns from a central patch. Draw to seed new regions, then lift your finger and watch them spread. **Coral** and **Cells** change Feed and Kill while preserving your diffusion rates and brush radius. Switching modes clears the grid.

Choose **Physarum** to steer a million agents through their own trails. Hold your finger in view or drag to attract the swarm. Release the pointer or move your hand out of view to let the trails guide it. The **Agents** slider shows the exact population and lets you reduce the workload or increase it to two million. Sensor reach and step size use grid cells. If your GPU fails the floating-point blending check, the studio disables Physarum and explains why.

Choose **L-system** to grow a branching plant. Raise your index finger to add branches. Spread your thumb and index finger to open the angle, or bring them together to narrow it. Drag up or down with a mouse, pen or touch to change depth at the last angle. The six sliders set the ranges for spread, angle and depth. Growth stops at depth 8 to stay within the geometry budget.

The [CPU demo](https://samuelivx.github.io/fluid-sim-webcam/) lets you inspect the solver fields and preview tracking. Choose **WebGL2** in the header to draw with your index finger. Switching engines starts a fresh simulation, so use **Save JSON** first to keep a recording.

Open **Device support** in the studio to see which modes have run successfully, the pressure precision, export limits and browser support for camera and file access. Checking support never opens the camera. A mode marked **Check on selection** still needs to start on your device.

Open **Performance** on either page for the last 300 browser frame intervals, tick rates, dropped ticks, workload and estimated storage. FPS includes browser scheduling. The tracking delay runs from the video callback to submission of a frame using that input. Neither number measures GPU completion or physical latency. Leave the panel open when exporting to see frames per second and estimated time remaining.

**Reset stats** starts a fresh window without changing the simulation. Closing the panel stops measurements. **Save summary** downloads aggregate timings and workload settings locally. It excludes recordings, camera input and device identifiers.

If a live mode fails a graphics check, the studio stops recording and tries another WebGL2 mode with a fresh tank. Choose **Retry mode** to try the original again. If none can start, keep the tab open and choose **Save JSON** before leaving for the CPU demo. Replay always uses the recorded modes.

## Record and replay

Open **Record & replay** in Ink studio. **Record** clears the tank and starts a new performance. **Stop recording** keeps the completed ticks in memory. Save the JSON before recording again or closing the page. **Open JSON** accepts motion files and local diagnostics. Replay pauses the live tank and uses a separate simulation.

Record up to **10 minutes** or **60,000 events**. Dense hand input may reach the size limit sooner. Files can be up to **16 MiB**, with 4 KiB reserved in the compact motion budget for diagnostics. Capture keeps the last complete tick at the limit. If an older file exceeds these limits, opening it leaves the current clip intact. See the [format and limits](docs/specs/active/06-motion-recording-offline-rerender.md#recording-limits).

Fluid recordings with Vorticity off and only Speed gradient or Fixed color keep the version 1 JSON format. Gray–Scott requires version 2, Physarum requires version 3 and L-system requires version 4. Custom gradients require version 5 and store the actual colors and positions. Positive vorticity requires version 6 even after a return to zero. During replay the effective strength scales with the simulation grid. Changing output dimensions alone leaves the force unchanged. Recordings use the highest version needed by any mode or setting in the clip. When replaying at a larger grid size, sensor reach and step size scale with the grid. The agent count stays fixed.

Keep the original settings to reproduce a run on the same device. A larger simulation grid or more pressure sweeps can change the flow. Output size controls the image dimensions independently. Timing stays at 60 ticks per second, even if rendering takes longer.

Use desktop Chrome on HTTPS or localhost for streaming file saves. **Save WebM** uses VP9 in batches of up to three frames. You can cancel until the final Saving step, when the file closes. **PNG archive** saves numbered frames and a timing manifest for up to 120 frames, or 32 at 2048². Without a streaming file picker you can still save JSON and replay locally.

**Local diagnostics** saves a copy of the motion, settings, seeds and build revision. Preview optional browser and GPU details before saving. Nothing is uploaded. Review the file before sharing it.

## Commands

Use Node 24.24.0 and npm 11.21.3.

```sh
npm ci
npm run dev
```

Open [the local studio](http://localhost:5173/fluid-sim-webcam/gpu.html) or [the local CPU demo](http://localhost:5173/fluid-sim-webcam/). Run `npm run typecheck`, `npm run lint`, `npm test` and `npm run build` for the core checks. See [CONTRIBUTING.md](CONTRIBUTING.md) for browser and mutation tests.

Drag to stir the 128² tank. Pause to inspect dye, speed, pressure or divergence before and after projection at the same tick. Stir adds a spiral and advances one tick, even while paused. Clear resets to zero. The demo runs 20 Gauss–Seidel sweeps per solve. Use `npm run test:soak` for the separate 10,000-tick Jacobi stress run.

On HTTPS or localhost, choose **Enable camera** to request video access. After permission, the browser loads MediaPipe and its hand model from this site and processes frames locally in a worker. The preview is mirrored. Camera frames stay on your device and are never recorded. If you choose **Record**, the motion file can contain hand landmarks. Choose **Stop camera** to release the stream. You can keep stirring with the mouse even if tracking fails.

The first dev server start or build downloads the [versioned hand model](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) from Google and verifies its SHA-256 digest. Further builds reuse the verified local copy. The generated detector files stay outside Git.

## Why this stack

TypeScript keeps camera, presentation and export in one browser application. WebGL2 and GLSL ES 3.00 put the repeated grid solves on the GPU. Keep the CPU reference independent. Revisit WebGPU only if measured limits justify a compute backend and target devices support it. Any replacement must pass the same numerical fixtures.

## Spec-set index and dependency DAG

- [00 · Project foundation](docs/specs/active/00-project-foundation.md)
- [01 · CPU reference solver](docs/specs/active/01-cpu-reference-solver.md)
- [02 · WebGL2 fluid solver](docs/specs/active/02-gpu-webgl2-port.md)
- [03 · Webcam hand tracking](docs/specs/active/03-webcam-hand-tracking.md)
- [04 · Input smoothing and coordinate transforms](docs/specs/active/04-input-smoothing-coordinate-transform.md)
- [05 · Force injection and dye rendering](docs/specs/active/05-force-injection-dye-rendering.md)
- [06 · Motion recording and offline rendering](docs/specs/active/06-motion-recording-offline-rerender.md)
- [07 · Shared simulation interface](docs/specs/active/07-simulation-mode-interface.md)
- [08 · Gray–Scott reaction–diffusion](docs/specs/active/08-gray-scott-mode.md)
- [09 · Physarum trail networks](docs/specs/active/09-physarum-mode.md)
- [10 · L-system branching art](docs/specs/active/10-lsystem-mode.md)
- [11 · Field diagnostics, benchmarks and demonstration](docs/specs/active/11-evidence-artifact.md)
- [12 · Green theme and engine navigation](docs/specs/active/12-green-engine-switch.md)

Audit follow-up merged. Hardware coverage remains partial.

- [13 · Recording safety and specification consistency](docs/specs/active/13-recording-safety.md)
- [14 · Accessibility and browser hardening](docs/specs/active/14-accessibility-browser-hardening.md)
- [15 · CI, supply-chain integrity and numerical verification](docs/specs/active/15-ci-integrity-verification.md)
- [16 · Hardware validation and performance investigation](docs/specs/active/16-hardware-performance.md)

[Post-v1 roadmap](docs/ROADMAP.md) — first milestone, in delivery order

- [17 · Production VP9 export optimization](docs/specs/active/17-vp9-export-optimization.md)
- [18 · GPU capabilities and graceful degradation](docs/specs/active/18-gpu-capabilities-degradation.md)
- [19 · Real-time performance diagnostics](docs/specs/active/19-performance-diagnostics.md)
- [20 · Performance regression and resource profiling](docs/specs/active/20-performance-regression.md)
- [21 · Visual customization and editable gradients](docs/specs/active/21-visual-customization.md)
- [22 · Vorticity confinement](docs/specs/active/22-vorticity-confinement.md)

[Planned phases](docs/ROADMAP.md#later-milestones) — one implementation PR per phase by default

- [23 · Numerical visualization and simulation depth](docs/specs/active/23-numerical-visualization.md)
- [24 · Portability and user experience](docs/specs/active/24-portability-and-experience.md)
- [25 · Creative tools and recording](docs/specs/active/25-creative-tools.md)
- [26 · Computational research and optimization](docs/specs/active/26-computational-research.md)
- [27 · Conditional engineering improvements](docs/specs/active/27-conditional-improvements.md)

```text
    ┌→ 01 → 02 ─┐
00 ─┤           ├→ 05 → 06 ┬→ 11 (v1 evidence), 12 (navigation)
    └→ 03 → 04 ─┘          └→ 07 → 08, 09, 10 (independent)
```

The graph shows the original prerequisite chains. Each spec lists its direct dependencies. The four audit phases build on the shipped modes and navigation.

```text
06–10, 12 → 13 → 14 → 15 → 16 ← 11
16 → 17 ──────────┐
14 → 18 → 19 ─────┴→ 20 → 21 → 22
16 ───────↑
```

Spec 15 covers PR scanning, independent detector checksums and corner parity. Spec 16 records outstanding hardware measurements and evaluates possible optimizations before any production changes.

| Release | Phases | Deliverable |
| --- | --- | --- |
| v0.0 | 00 | Build and browser test environment, experiment plan |
| v0.1 | 01–02 | CPU reference and validated GPU solver |
| v0.2 | 03–05 | Camera, mouse, touch and pen controls |
| v1.0 | 06, 11 | Replay, export, measured evidence and public demo |
| v1.1 | 07 | Optional mode interface verified with a fixture |
| v1.2–1.4 | 08–10 | Optional chemical, trail and branching simulations |

The [roadmap](docs/ROADMAP.md) tracks the audit findings, hardware gaps and conditions for revisiting deferred work. Shader caching, pressure solver changes and registry restructuring still require evidence. Native Rust and WASM remain exploratory. The application stays local-first.

## Repository onboarding

[Spec 00](docs/specs/active/00-project-foundation.md) covers private enrollment, pinned shared workflows, hosted verification and a separate settings review. Verify the required checks on GitHub before enforcing branch protection. The baseline caller is installer-managed. The project owns its exact Node pin, browser tests and deployment gates.

## Reference configurations

The [hardware study](docs/evidence/hardware/README.md) covers completed frames, worker recovery and export tradeoffs. [Production VP9 batching](docs/evidence/vp9/README.md) reduced export time by a median 30.8% in three paired M4 runs. Physical response and cross-device acceptance remain open.

| Target | Configuration | Measurements |
| --- | --- | --- |
| Laptop | Apple M4, 10-core GPU, 16 GiB, macOS 27.3.1, Chrome 159.0.8154.113 | 02 fluid budget, 05 tracking and response, 06 export |
| Desktop candidate | Ryzen 5 7600X, Radeon RX 6750 XT, 32 GiB, Fedora and Chrome | 09 swarm budget, second run of 02, 05 and 06 |

Laptop configuration checked locally. Desktop details are provisional. Verify the components and record exact OS, driver and browser builds on the desktop before claiming results. Report configuration changes as separate runs. [Spec 02](docs/specs/active/02-gpu-webgl2-port.md) records the laptop measurement for fluid simulation and display without tracking.

## Cross-Spec Seams & Interface Registry

| Contract | Owner | Consumers | Stability |
| --- | --- | --- | --- |
| Build, shared CI adoption, repository settings, asset budgets and experiments | 00 | 01–11 | Browser correctness in CI, device timings locally |
| Live tick policy | 01 | 05, 06 | 60 ticks/s, bounded live catch-up only |
| makeGrid(N), SolverParams, snapshots | 01 | 02, 11 | Per-instance grid, fixed tick and shared units |
| GridConfig, Splat, GpuFluidSolver, Fbo, DoubleFbo | 02 | 05–11 | Independent grid and canvas sizes. 07 re-exports GridConfig |
| Camera, HandFrame | 03 | 04 | Raw image coordinates, stable IDs, monotonic ms |
| PointerAdapter, InputPipeline, ControlSample | 04 | 05–10 | Seconds, continuous grid coordinates, stroke boundaries and optional full pose |
| FluidApp, SplatController, SplatConfig | 05 | 06, 07 | Each sample assigned once. Only fluid converts to splats |
| MotionRecording, OfflineRenderer | 06 | 07–13 | Integer tick rate, ordered events and injected factory |
| Simulation, SimInput, ModeHost, registry | 07 | 08–10 | Ordered controls and pose without fluid splats |
| Benchmark report and panels | 11 | 16, release documentation | Same tick and versioned inputs |
| Engine navigation and unsaved motion warning | 12 | 13–14 | Native routes and protected local work |
| Recording limits and version compatibility | 13 | 14, 16 | Atomic imports and complete recorded ticks |
| Accessibility checks and browser policy | 14 | 15–16 | Both production pages and optional features |
| Build integrity and corner parity | 15 | 16 | Verified assets and unchanged solver tolerances |
| Hardware investigation | 16 | 17, 19–20, 22 | Immutable reference evidence and open device matrix |
| VP9 batching | 17 | 20 | Bounded writer behind the existing Frames interface |
| Graphics capabilities | 18 | 19–22 | Shared probe outcomes, local fallback and preserved clips |
| Live metrics | 19 | 20 | Bounded local aggregates independent of recorded inputs |
| [Performance comparisons](CONTRIBUTING.md#compare-performance-evidence) | 20 | 21–22 | Matched workloads, explicit identities and resource lifetimes |
| Gradient brush | 21 | 22 | New dye only and version 5 feature detection |
| [Vorticity confinement](docs/evidence/vorticity/README.md) | 22 | 23 | Optional pre-projection force and version 6 playback |

## Differential Oracle Contract

Compare 01 CPU and 02 WebGL2 using identical inputs. Fix N=128, dt=1/60 s, Jacobi 30 per solve, zero viscosity and dye diffusion, dye decay 0.995, confinement off unless explicitly tested and zero initial state. Refuse mismatched settings. CPU fields store float32 after Number arithmetic. GPU textures may round to half precision. Thresholds are acceptance targets.

1. Add velocity impulses, diffuse, project, self-advect, apply optional confinement and project again. Add dye, diffuse, advect with final velocity and decay once. Use cells/s. Backtrace dt·v cells or dt·v/N in UV. Reflect the normal component at solid walls and copy tangential and scalar values.
2. With unit cell spacing compute D=(uR−uL+vT−vB)/2. Start pressure at zero for each projection. Update p=(pL+pR+pB+pT−D)/4 with copied scalar edges. Subtract ((pR−pL)/2,(pT−pB)/2) from velocity. Recompute D from the result. For the separate 40-sweep residual test start at rest and set u at one central cell to 0.0025 cells/s. Report peak absolute D before and after. The expected change from 0.00125 to about 0.000757 is a reduction of roughly 39.5%. This small impulse checks the sign and scale. Run the 01 stress fixture separately.
3. For isolated advection translate an interior dye pulse one cell and half a cell using constant 60 and 30 cells/s horizontal flow. For isolated divergence use a central unit horizontal impulse. Require maximum absolute interior error ≤0.001 against the CPU for each pass. At each corner start with velocity (4, −2) and scalar 8. The wall reflections (−4, −2) and (4, 2) average to (0, 0) at the diagonal ghost cell. Scalar stays 8. Backtracing half a cell outward on both axes gives four equal weights and velocity (1, −0.5). Crossing only x gives (0, −2), only y gives (4, 0). Check CPU and both GPU precisions against these values and each other within 0.001.
4. For the 60-tick trajectory add (1,0.5) cells/s and unit scalar dye at zero-based interior (32+k,64) on ticks k=0…29, then coast. Divide the sum of Euclidean velocity error magnitudes by max(1e−12, sum of CPU velocity magnitudes) across interior cells. Require ≤0.02. Reject nonfinite fields. Report the first failing stage.
5. For 08 compare one Euler step against a CPU copy of the equations on a 5×5 field with a central seed. Round the reference to the same texture format and require absolute channel error ≤0.0001. For 09 compare one seeded agent step against CPU steering with position and wrapped angle error ≤0.0001 on a 16² grid.
6. Use the 06 integer tick rate to derive dt. Compare replay hashes only on the same backend, precision, seed, tick stream and quality settings. Across resolutions compare normalized controls, event order and timing. Higher resolution can change the fluid trajectory.

## License

Fluid Sim Webcam is available under the [MIT License](LICENSE), copyright © 2026 Samuel Hernandez. Keep the copyright and permission notice with copies or substantial portions of the software. See [third-party notices](public/THIRD-PARTY.txt) for the detector, model and bundled libraries, including the source for Mediabunny. The build includes these notices in `dist/THIRD-PARTY.txt` and the referenced license files in `dist/mediapipe/`.
