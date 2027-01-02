# Fluid Sim Webcam after v1

**Specs 17–22 have merged.** The [production VP9 comparison](evidence/vp9/README.md) measured a median 30.8% time reduction with an extra 6.4–12.8 MiB sampled peak browser RSS on the reference M4. The studio now reports device support and recovers compatible live modes. Both engines offer opt-in performance diagnostics. Matched performance reports and lifecycle checks are available. Fluid supports [editable speed gradients](specs/active/21-visual-customization.md) and [calibrated vorticity confinement](evidence/vorticity/README.md).

Next, review the first milestone’s release evidence and [outstanding hardware checks](#hardware-validation) before promoting numerical visualization. Specs 23–27 define five planned phases. Review each phase before starting the next.

[Audit disposition](#audit-disposition) · [First milestone](#first-milestone) · [Later milestones](#later-milestones) · [Conditional work](#conditional-work) · [Hardware validation](#hardware-validation) · [Delivery](#delivery)

## Audit disposition

The independent audit's numbered findings describe the pre-remediation application. The audit implementation series [13](specs/active/13-recording-safety.md), [14](specs/active/14-accessibility-browser-hardening.md), [15](specs/active/15-ci-integrity-verification.md) and [16](specs/active/16-hardware-performance.md) has merged. Physical acceptance remains partial.

| Finding | Disposition |
| --- | --- |
| H1 · Inference timeout | Keep termination, track release and manual retry. Revisit automatic restart under B3. |
| M1 · Registry drift and M2 · recording format gaps | Spec 13 synchronized the four-mode contract and versions 1–4. |
| M3 · Corner sampling | Spec 15 covered solid-wall corner parity. |
| M4 · Chemistry readback | Measured in 16. Keep the per-tick guard pending B2. |
| M5 · PR analysis and M6 · accessibility | Specs 15 and 14 added read-only PR analysis and automated accessibility checks. |
| L1 · Recording imports | Spec 13 bounded import and capture. |
| L2 · Asset integrity and L3 · license | Spec 15 added independent integrity checks and MIT licensing. |
| L4 · Motion preferences and L7 · browser policy | Spec 14 covered live preference changes and browser hardening. |
| L5 · Video throughput | Spec 16 found a batching gain. Latency-mode changes alone were inconclusive. Spec 17 adopted bounded batches of three. |
| L6 · Script typing | Spec 15 extended type checking to build tooling. |

**Reading the source column.** A1–A5 follow the audit's five future directions. B1–B4 come from the Spec 16 investigation. C identifies additional product and engineering recommendations. D tracks earlier deferrals in the [project design](../README.md#why-this-stack) and original specs. Multiple sources on one row describe one initiative. P0 is immediate, P1 is high value, P2 is expansion and P3 is exploratory. Dependency order takes precedence over rank.

## First milestone

| Implementation order | Source | Priority | Release evidence | Estimated days |
| --- | --- | --- | --- | --- |
| [17 · Production VP9 export optimization](specs/active/17-vp9-export-optimization.md) | L5, B1 | P0 | Bounded queue, decoded quality, cancellation and ≥20% median paired time reduction | 2–4 |
| [18 · GPU capabilities and graceful degradation](specs/active/18-gpu-capabilities-degradation.md) | A2 | P0 | Real capability probes, automatic WebGL2 fallback and protected motion | 3–5 |
| [19 · Real-time performance diagnostics](specs/active/19-performance-diagnostics.md) | C1 | P0 | Accessible bounded timing history, private summary and ≤5% median overhead | 3–5 |
| [20 · Performance regression and resource profiling](specs/active/20-performance-regression.md) | C10 | P1 | Comparable artifacts, advisory timing comparisons and deterministic cleanup checks | 3–5 |
| [21 · Visual customization and editable gradients](specs/active/21-visual-customization.md) | C3 | P1 | Seven presets, editable speed gradients and v5 replay | 4–6 |
| [22 · Vorticity confinement](specs/active/22-vorticity-confinement.md) | D1 | P1 | Calibrated CPU/GPU confinement, retained rotation and v6 replay | 5–8 |

Specs 17–22 shipped in separate PRs. Spec 19 uses the capability decisions from 18, and 20 compares performance across 17–19. Specs 21 and 22 extended the recording format while preserving older clips. The original estimate was 21–35 engineering days including planning, excluding review turnaround and device availability.

### Compatibility decisions

- Preserve the browser-local TypeScript application, independent CPU reference, WebGL2 modes and existing simulation interface. Diagnostics observe workload without driving it.
- If a mode fails a capability probe, preserve completed motion before automatically selecting a supported WebGL2 mode. A full graphics failure keeps the clip in the current tab with Save JSON and an explicit CPU link. Switching pages starts a fresh tank.
- Use the maximum version required by the initial state and committed events. Original Fluid requires 1, Gray–Scott 2, Physarum 3 and L-system 4. Custom gradients require 5 and positive confinement requires 6. A gradient followed by Gray–Scott still requires 5. A clip that later turns confinement off still requires 6.
- Retain 60 Hz ticks, 36,000 ticks, 60,000 events, 16 MiB imports, 4 KiB diagnostic headroom, 2048 pixels per offline axis and the 512 MiB working-storage estimate. Keep old recordings readable without rewriting them.

## Later milestones

The former proposals 23–38 are now work items within Specs 23–26. The last column maps the old numbers for readers of earlier reviews. Use the linked phase numbers in new work.

| Phase spec | Review question | Former proposals |
| --- | --- | --- |
| [23 · Numerical visualization and simulation depth](specs/active/23-numerical-visualization.md) | Can we explain and change the flow while preserving numerical parity? | 23–25 |
| [24 · Portability and user experience](specs/active/24-portability-and-experience.md) | Which devices and input mappings have physical evidence? | 26–29 |
| [25 · Creative tools and recording](specs/active/25-creative-tools.md) | Can users edit and export without losing their original clips? | 30–32 |
| [26 · Computational research and optimization](specs/active/26-computational-research.md) | Which experiments justify a change to the production solver or backend? | 33–38 |
| [27 · Conditional engineering improvements](specs/active/27-conditional-improvements.md) | Which measured problems still need a fix? | Conditional backlog |

### Work items by phase

Each row retains its original source and priority. Research may end with a measured rejection. Keep any untested capability explicitly unverified.

| Spec | Work item | Source | Priority | Deliverable and condition |
| --- | --- | --- | --- | --- |
| 23 | Educational fields | C8 | P1 | Build on 19 and 22 to inspect pressure, velocity, curl, divergence before and after projection, convergence, passes and CPU/GPU error. Explain the math beside each view. |
| 23 | Rendering | C4 | P2 | Offer bloom, glow, lighting, shading, tone mapping, trails, antialiasing and higher-quality offline display independently of simulation state. |
| 23 | Obstacles | C5 | P1 | Draw and erase solid cells, rectangles and circles. Verify advection, diffusion, projection, boundary conditions, editing and replay. Evaluate moving solids and inlet/outlet conditions separately. |
| 24 | Mobile | A5, B4 | P1 | Verify touch, camera, orientation, memory, battery, endurance and export on actual phones before claiming support. |
| 24 | Adaptive quality | C2 | P1 | Performance, balanced, quality, automatic and custom profiles. Measure sustained load with hysteresis and cooldown. Evaluate resolution, iterations, agents, tracking rate and effects. Freeze simulation-changing adjustments while recording until replay supports them. |
| 24 | Gestures | C7 | P2 | Calibrate pinch radius, velocity intensity, sensitivity, smoothing, confidence and two-hand mappings. Establish stable recorded identity before hand-specific colors. |
| 24 | Presentation | C11 | P2 | Fullscreen, collapsible controls, keyboard shortcuts, onboarding, example clips, responsive errors and an offline feasibility check. Include backgrounds, brush styles and color cycling as follow-ups to 21. |
| 25 | Export formats | A3 | P1 | Probe MP4/H.264 and short animated image support. Compare quality, cancellation and memory with VP9. |
| 25 | Portable schema | A4 | P2 | Generate versioned JSON Schema from representable Valibot constraints. Document remaining semantic checks with valid and invalid fixtures. |
| 25 | Editing | C6 | P2 | Checkpoint-based seeking, timeline, trimming, speed, looping, thumbnails, local IndexedDB library, export estimates, shareable presets and stills. Require new device and memory evidence before 4K. |
| 26 | Chemistry synchronization | M4, B2 | P2 | Compare fences, asynchronous reads, pixel pack buffers and GPU validation while preserving the exact failing tick before presentation. |
| 26 | Pressure solvers | D3 | P2 | Compare multigrid, red-black Gauss–Seidel, conjugate gradient and adaptive convergence with Jacobi on divergence, stability, memory and resolution scaling. |
| 26 | WebGPU | A1, D7 | P3 | Require a measured WebGL2 limit and supported devices. Prototype compute and storage buffers with parity fixtures, precision policy, backend-specific hashes and WebGL2 fallback. |
| 26 | Native Rust | D5 | P3 | Independent reference solver and native benchmark reusing fixtures. Measure numerical error and throughput before parallelization. |
| 26 | Rust/WASM | D6 | P3 | After the native Rust benchmark, evaluate typed views, SIMD and boundary costs against native Rust, TypeScript and GPU implementations. |
| 26 | More simulations | C9 | P3 | Evaluate smoke and buoyancy, boids, waves, Lenia or SmoothLife, cellular automata and falling sand, N-body gravity, then lattice Boltzmann. Require a budget, controls, replay contract and correctness fixtures for each. |

## Conditional work

[27 · Conditional engineering improvements](specs/active/27-conditional-improvements.md) owns these decisions. Experiments in Spec 26 supply evidence for chemistry and pressure changes. An unmet trigger keeps the item deferred.

| Source | Candidate | Evidence required before promotion |
| --- | --- | --- |
| H1, B3 | One controlled tracking restart | Reproducible ordinary-use timeouts. Terminate the old worker, reject late results, respect explicit stop and bound retries. |
| M4, B2 | Replace synchronous chemistry checks | Beat full validation without displaying invalid frames. Active 512² medians were 3.8–3.9 ms full, 3.3 ms inspection only and 2.4–2.5 ms unguarded. Neither control is safe to ship. |
| D2 | Shader caching | Measured compilation stalls during cold or repeated switches. Include context invalidation. |
| D3 | Replace Jacobi | Show better convergence or throughput at a target resolution without breaking parity. |
| D4 | Registry restructuring | A new mode demonstrates duplicated controls, registration, validation or capability logic. |
| C | Consolidate passes or pool GPU resources | Profile bandwidth, repeated allocations and cleanup first. |
| C | Larger grids or adjustable viscosity and diffusion | Preserve frame and memory budgets. Extend zero-only recording constraints and parity before enabling new physics. |
| C | Adaptive tracking frequency | Physical measurements identify a latency or sustained-load problem. |
| D8 | Application rewrite or cloud storage | A specific unresolved technical limitation for a rewrite, or demonstrated demand and a privacy design for remote storage. Both remain outside scope. |

## Hardware validation

Run [Spec 16](specs/active/16-hardware-performance.md) alongside delivery. The [hardware report](evidence/hardware/README.md) distinguishes M4 Chrome results from open acceptance items. Keep unavailable targets marked unverified and continue independent work.

- Repeat M4 numerical, tracking and export runs on relevant changes. Verify a real hidden-tab transition and return. A synthetic capture gap alone cannot establish visibility recovery.
- With consent, film 20 isolated swipes each by hand and mouse at ≥120 fps with the display visible. Require a hand median below 100 ms and zero misses. Check lighting, occlusion, crossings, identity swaps, wrist gate, re-entry and gestures in every mode. Keep footage local and publish anonymous measurements only.
- Confirm Fedora CPU, Radeon, driver and browser before checking fluid, chemistry, tracking, plant lines, export and one million agents at ≤33.33 ms median. M4 swarm results cannot establish desktop acceptance.
- Check Firefox and Safari for manual input, permissions, rendering, codecs, downloads, playback and fallback. Verify screen-reader announcements with physical assistive technology.
- On iOS Safari and Android Chrome run separate ten-minute pointer and camera sessions. Compare first and last minutes of cadence, dropped ticks and inference. Record power state, warnings, interruptions, orientation, import memory and export support. Investigate causes before attributing slowdowns to temperature.

## Delivery

1. Review the five specs together in one documentation PR. Before starting Spec 23, check the [first milestone](#first-milestone) evidence for 17–22, recording versions 1–6, numerical tolerances, resource limits, protected clips and public documentation. Log unavailable physical targets separately.
2. Default to one implementation PR per phase. Group changes into focused commits by work item. Split only when complexity prevents useful review or independent research or device dependencies would block unrelated work. Keep the phase spec, link the split PRs and identify what remains.
3. Record the parent revision, fixtures and baseline before changing behavior. Start behavior changes with failing regression cases and research with reproducible control runs. Verify it in isolation, then check the combined phase using [local checks](../CONTRIBUTING.md#local-checks) with at most two workers. Include relevant GPU, browser, accessibility, soak, security and mutation coverage. Keep shared CI, protection and Pages settings unchanged.
4. Update the spec, README, recording matrix and evidence with the implementation. Review locally and run CodeRabbit CLI before publication. Address verified feedback. Keep hardware timings advisory in shared CI.
5. At each phase review, record each item's outcome (shipped, rejected with evidence, deferred or unverified), acceptance results, user experience, performance, browser gaps, risks and rollback options. Resolve failed required checks before release. Review the results with the owner before promoting the next phase. If no conditional change qualifies, record the decisions without manufacturing an implementation PR.
