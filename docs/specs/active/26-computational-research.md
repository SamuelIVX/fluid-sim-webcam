# Spec: Computational research and optimization

## Objective

Determine which numerical methods, execution backends and additional simulations justify production work. Publish reproducible comparisons, including negative results, without changing defaults during experiments.

## Scope

- Package / Module — chemistry synchronization (M4, B2), pressure solvers (D3), WebGPU (A1, D7), native Rust (D5), Rust/WASM (D6) and more simulations (C9).
- Modifies — experiment fixtures alongside `test/cpu/`, `test/gpu/`, `test/sim/` and `scripts/comparison.ts` where applicable. Publish protocols and results under `docs/evidence/`. Isolate native or browser prototypes from production entry points.
- Off-limits — replacing the shipping solver, removing WebGL2 or its fallbacks, unguarded chemistry output and mandatory native toolchains for existing contributors.

## Non-Goals

This phase compares candidates. It makes no commitment to ship every prototype. Production changes require a decision against the measurements. Keep shader caching and resource pooling in Spec 27.

## Invariants

Use shared inputs with independent reference implementations. Record units, precision, initial state, seed, timing boundaries and device identity. Keep correctness mandatory and hardware speed advisory in shared CI. A faster invalid run fails.

## Requirements

1. WHEN evaluating chemistry, THE SYSTEM SHALL compare the per-tick guard with fences, asynchronous readback, pixel pack buffers and GPU validation. Identify the exact first failing tick before presentation.
2. WHEN comparing pressure solvers, THE SYSTEM SHALL benchmark Jacobi against multigrid, red-black Gauss–Seidel, conjugate gradient and adaptive stopping in separate matched-accuracy and matched-work trials.
3. WHEN a measured WebGL2 limit and supported device exist, THE SYSTEM SHALL prototype WebGPU compute and storage buffers with explicit precision rules, resource limits, recovery and WebGL2 fallback.
4. WHEN benchmarking native Rust, THE SYSTEM SHALL implement an independent scalar reference and verify fixtures against TypeScript before assessing throughput or parallel execution.
5. WHEN native parity is established, THE SYSTEM SHALL compare Rust/WASM typed views, copies and SIMD with native Rust, TypeScript and GPU execution. Include boundary and display costs.
6. WHEN considering another mode, THE SYSTEM SHALL evaluate its numerical model, interaction, performance budget, capability requirements, replay and correctness fixtures before proposing integration.

## Failure Modes & Edge Cases

1. WHEN validation is delayed, lost or out of order, THE SYSTEM SHALL block unverified frames, retain the earliest failure and bound outstanding work.
2. WHEN a solve stagnates, has an incompatible right-hand side, remains singular after fixing the pressure gauge or produces nonfinite values, THE SYSTEM SHALL report the failing fixture and stop within the declared iteration cap.
3. WHEN an adapter, feature or toolchain is unavailable, THE SYSTEM SHALL mark the run unverified and keep existing browser paths usable.
4. WHEN trials differ in workload or measurement boundaries, THE SYSTEM SHALL report them separately and reject unsupported speedup claims.

## Acceptance Criteria

- **R1, F1** — Inject faults on first, adjacent and final ticks, reverse completion order and lose the context. Require identical first failure to the synchronous guard, no invalid presentation or export and bounded cleanup. Compare full validation costs on a 512² active workload.
- **R2, F2** — Run the impulse, vortex, wall and available masked fixtures at 128², 256² and 512². Report residual, divergence before and after projection, iterations, elapsed time, memory and stability. Keep the [oracle](../../../README.md#differential-oracle-contract) unchanged for the reference configuration. Publish failures and cap exits.
- **R2, F2** — In `pressureComparison`, add different constant pressure offsets to two disconnected closed chambers. Require unchanged pressure gradients and projected velocities within the fixture tolerance. Then supply equal and opposite nonzero right-hand side sums in the two chambers. Require a compatibility failure even though the global sum is zero.
- **R3–5, F3–4** — Exercise isolated passes, 60-tick trajectories and 10,000-tick finite-field soaks on qualifying implementations. Require the existing 0.001 isolated and 0.02 relative trajectory limits for equivalent Fluid runs. Verify same-backend repeatability, device loss, unsupported features and cleanup. Report cold and warm costs separately.
- **R6, F2–4** — Produce a decision for every candidate family below. Each promoted prototype needs an analytic or independent fixture, deterministic replay where applicable, a finite-state soak, a measured resource budget and an accessible input path.

## Refactor Baseline & Rollback

- Pre-Change Baseline — Record parent Jacobi sweeps, guarded chemistry timing, [M4 calibration](../../evidence/vorticity/README.md) and Spec 20 run identities.
- Preserved Invariants — TypeScript and WebGL2 remain the shipping controls. Store raw results separately from derived summaries.
- Call-Site Migration — Add isolated runners consuming the same fixture definitions. Migrate no production callers until a proposal passes review.
- Rollback Criteria — Remove invalid runners from comparisons, retain failed evidence and restore the last comparable protocol. Preserve existing build and Pages behavior.

## Design

### Experimental protocol

Declare a hypothesis, target device, acceptance metric, tolerances, sample count and stopping condition before measuring. Use matched repeated runs with alternating order and Spec 20 metadata. Report distributions, peak bytes, correctness and limitations. Distinguish solver-only, transfer, synchronization and completed-frame costs. Label different algorithms as experimental variants. Keep mismatched runs out of the regression comparator.

### Numerical experiments

Retain the current guarded chemistry path as the control. Label inspection-only and unguarded runs as diagnostic bounds. Tag each outstanding validation by generation and tick. Commit in order and discard invalid descendants.

Use consistent boundary stencils. Each closed fluid component admits an arbitrary constant pressure offset. Handle this expected nullspace with a documented gauge per component, such as zero mean pressure. Check right-hand side compatibility on each component before fixing the gauge. Compare residual and actual divergence separately. Measure how many sweeps or cycles achieve a fixed target and what accuracy fits a fixed time budget. Report setup and coarse-grid costs. Pass chemistry and pressure recommendations to [Spec 27](27-conditional-improvements.md).

### Backend experiments

Identify the limiting WebGL2 stage before starting WebGPU. Document buffer layout, dispatch bounds and precision per field. Exercise forced device loss and unsupported adapter paths. Keep hashes backend-specific and use error norms across implementations.

Pin the Rust compiler and release flags. Verify scalar outputs before introducing threading or SIMD. Separate native solver timings from browser end-to-end measurements. For WASM, test view invalidation on memory growth and report initialization, copying and JS boundary costs independently.

### Candidate simulations

Screen smoke and buoyancy, boids, waves, Lenia or SmoothLife, cellular automata, falling sand, N-body gravity and finally lattice Boltzmann. For each, identify a meaningful invariant such as symmetry, conservation under specified boundaries or agreement with a small direct calculation. Document control mapping, reset, randomness, memory scaling and failure behavior. Prototype only candidates with a defined question and budget.

## Current State

- [verified] [Spec 16](16-hardware-performance.md) measured chemistry guard overhead. Spec 22 retained Jacobi and calibrated precision on M4.
- [unverified] No cross-backend speedup, solver replacement or new mode is assumed.

## Tests

- `firstInvalidTick` (R1, F1), `pressureComparison` (R2, F2), `backendParity` (R3–5, F3–4), `candidateContract` (R6, F2–4).
- Mutants to kill — present before validation, count only submitted GPU work, compare incompatible fixtures, reuse a detached view or ignore a failed solve.

## Constraints

- Dependencies — Specs 01–02, 07–10, 16, 18, 20, 22–23 and the [Spec 25](25-creative-tools.md) review. Native parity precedes WASM.
- Keep protocols reproducible without shipping experimental binaries, requiring device access in CI or changing the browser privacy model.
- Follow the [phase delivery rules](../../ROADMAP.md#delivery) and [physical validation plan](../../ROADMAP.md#hardware-validation).
