# Spec: Motion recording and offline rendering

## Objective

Save the control stream and the settings needed to reproduce a performance. Render it offline at live or higher resolution.

## Scope

- Package / Module: `fluid-sim-webcam` / `src/record/`
- Modifies (creates):
  - `src/record/Recorder.ts` — captures the `ControlSample` stream into a `MotionRecording`
  - `src/record/serialize.ts` — `MotionRecording` ⇄ JSON (with schema version)
  - `src/record/OfflineRenderer.ts` — deterministic fixed-`dt` replay → timed video or frame dump
  - `test/record/replayDeterminism.test.ts`, `test/record/serialize.test.ts`
  - `src/record/diagnostics.ts` and `test/record/exportLimits.test.ts`
- Modifies (edits): `src/app/FluidApp.ts` (05) to attach recorder callbacks and supply the fluid replay factory.
- Off-limits:
  - `src/gpu/GpuFluidSolver.ts` — owned by `02`; the offline renderer instantiates it at a larger
    `GridConfig`, it does not modify the solver.
  - `src/app/SplatController.ts` and the scheduling algorithm in `FluidApp.ts` — owned by `05`; reuse fluid conversion through the factory.
    Offline replay advances recorded ticks without a wall clock.
  - `src/tracking/**` — owned by `03`/`04`; record the *output* `ControlSample`, not raw frames.

## Non-Goals

Cloud storage, video editing, raw camera recording and bitwise equality across devices or different resolutions are excluded.

## Invariants

Recording starts from a fresh initialized simulation. Replay uses recorded tick assignments and never filters input again.

## Requirements

1. WHEN a session is recorded, THE SYSTEM SHALL preserve every accepted sample and state transition in versioned JSON.
2. WHEN a session replays at original settings, THE SYSTEM SHALL reconstruct live state and timing.
3. WHEN resolution increases, THE SYSTEM SHALL scale controls and radii consistently.
4. WHEN a quality override applies, THE SYSTEM SHALL increase work independently of playback time.
5. WHEN rendering finishes, THE SYSTEM SHALL offer the selected download.
6. WHEN an export runs, THE SYSTEM SHALL stream output with bounded frame queues and explicit timestamps.
7. WHEN a user requests diagnostics, THE SYSTEM SHALL offer a local download after disclosing its contents.
8. WHEN live processing suspends or drops time, THE SYSTEM SHALL record only executed ticks and reset the stroke at the discontinuity.

## Failure Modes & Edge Cases

1. WHEN schema, mode, parameters, timestamps or event order are invalid, THE SYSTEM SHALL reject with the failing field before stepping.
2. WHEN scale exceeds capacity or requested iterations fall below live settings, THE SYSTEM SHALL reject with an actionable error.
3. WHEN timed video encoding is unavailable, THE SYSTEM SHALL offer ordered PNG frames within the fallback limits.
4. WHEN export is cancelled or graphics are lost, THE SYSTEM SHALL release pending frames and abort the incomplete output.

## Acceptance Criteria

- **R1** — Serialize and deserialize a session with idle ticks, two modes, pose and slider edits with deep equality.
- **R2** — A fresh live run and two replays on the same backend produce identical per-tick field hashes even with artificial delays.
- **R3** — At 4× a 512² grid becomes 2048², (128,256) becomes (512,1024), velocity quadruples and normalized hue and pose stay fixed.
- **R4** — 60 sweeps replace 30 on request and a 120-tick clip still lasts two seconds.
- **R5** — Decoded video or ordered frames match requested canvas size and totalTicks.
- **R6** — A 120-tick 2048² video decodes to 120 ordered frames over two seconds with at most three submitted but unconsumed frames.
- **R7** — The opt-in file contains the motion recording, revision and selected device details without camera frames or network requests.
- **R8** — A 30-second hidden interval adds zero ticks and the resumed trajectory matches replay.
- **F1** — A requested rate of 30, a fluid segment needing 513 centers, unknown versions, duplicate sequence IDs, out-of-range ticks, empty sessions and unsupported modes produce zero draws.
- **F2** — No partial export is offered and live state survives.
- **F3** — All frames and timestamps survive an eligible fallback and excess requests fail before allocation.
- **F4** — No truncated download is offered, cancellation preserves live state and graphics loss leaves the last complete recording readable.

## Design

### Recording format and compatibility

All fields below are required unless marked optional. Reject unknown fields. A motion file contains `schemaVersion`, `tickRate` (60), `captureFps` (positive nominal rate), `liveGridN`, `liveCanvas` with `w` and `h`, `totalTicks`, initial `mode`, `seed`, `params` and an `events` array. Each axis is an integer from 1 through 2048. Seeds, ticks and sequence numbers are nonnegative safe integers. Numbers must be finite. Capture rate and control coordinates have magnitude at most 1,000,000.

A diagnostics envelope contains `revision` (string), `device` (object with optional string keys `browser` and `gpu`) and `recording` (the motion file). Device data describes the source only. Import never applies it to the current device.

| Minimum version | Mode ID | Required parameters and inclusive bounds |
| --- | --- | --- |
| 1 | fluid | `solver` = jacobi, `visc` = `diff` = 0, integer `iters` 1–256, `decay` 0.98–1, `forceGain` and `maxDelta` in (0, 1000000], `radiusFrac` in (0, 1], `colorScheme` speed or fixed, `fixedColor` three channels 0–1 |
| 2 | grayscott | `du` and `dv` 0–0.25, `feed` and `kill` 0–0.1, `radiusFrac` 0.002–0.08 |
| 3 | physarum | integer `count` 1–2000000, `sensorAngle` and `turnAngle` 0–180, `distance` 0–64, `stepSize` 0–8, `deposit` 0–2, `diffuse` and `decay` 0–1 |
| 4 | lsystem | `minAngle` and `maxAngle` 0–90, `minSpread` and `maxSpread` 0–1, integer `minDepth` 1–8 and `maxDepth` 1–9. Each minimum must be strictly below its maximum. |
| 5 | fluid | Same parameters as v1 with a [gradient](21-visual-customization.md) for `colorScheme`. Store `{kind: "gradient", stops: [{position, rgb}, …]}` with 2–8 strictly increasing positions from 0 through 1 and three finite channels in [0, 1]. |
| 6 | fluid | Optional `vorticityStrength` with positive values 0.25, 0.5, 1, 2 or 4, alongside legacy or gradient ink. Omit zero on entry. A zero setting turns an active force off. |

Use the **highest minimum version** among initial settings, mode entries and committed setting changes. A gradient requires v5 even after a return to fixed color. Coalesce pending gradient edits before the next tick and save the stops independently of the palette catalog. Reject both higher and lower declarations, including future versions. The [versionMatrix test](../../../test/record/serialize.test.ts) builds one valid single-mode clip per row from its defaults, then rejects each with any other declared version. Additional examples with valid mode defaults and ordered events follow.

| Recorded modes | Valid version | Invalid variation |
| --- | --- | --- |
| Fluid with legacy ink | 1 | `iters` = 0 |
| Fluid → Gray–Scott | 2 | `feed` = 0.2 |
| Physarum → fluid | 3 | `count` = 1.5 |
| L-system → Physarum | 4 | Equal depth endpoints |
| Gradient → fixed | 5 | Duplicate stop positions |
| Positive vorticity → zero | 6 | Strength 0.75 |

Every event contains `kind`, `tick` in [0, totalTicks), strictly increasing `sequence` and `tSec` between 0 and (tick + 1) / tickRate. Ticks never decrease. A `mode` event carries a new mode, seed and complete parameters. A `setting` carries a key and value valid for the active mode. A `control` carries booleans `active` and `strokeStart`, `gridPos` and `gridVel` with x/y components, and optionally 21 x/y/z landmarks. An inactive control has zero velocity, no landmarks and no stroke start. Apply edits before controls at the same tick, preserving each group's order.

After each tick’s edits, scale the recorded strength by the new simulation grid width divided by the recorded grid width. Use a fresh settings copy. Canvas scaling never multiplies the strength. Reserve 60 bytes per grid cell for the live grid and for v6 replay, including retained RG32F velocity and R32F curl even if first enabled by a later event. Earlier replay grids keep the 40-byte estimate. Keep the larger swarm estimate where applicable.

For incompatible changes, assign a new version, document its keys and migration rules and add old-reader rejection and backward-reading fixtures. Keep earlier formats readable within the resource limits below.

### Recording limits

| Inclusive limit | Value | Enforcement |
| --- | ---: | --- |
| Selected or downloaded file | 16,777,216 UTF-8 bytes (16 MiB) | Before reading a File and before creating a download URL |
| Compact motion payload | 16,773,120 UTF-8 bytes | Reserve 4 KiB for diagnostic wrapping and escaped metadata |
| Committed events | 60,000 | Check array length before traversing events. Include pending events in capture decisions. |
| Completed ticks | 36,000 | Ten minutes at 60 Hz, including idle ticks. At least one tick is required. |

A file that fits on disk can expand when numbers are written back as JSON. Check the compact representation too. A failed import leaves the previous clip and unsaved warning intact. Legacy files beyond these limits require a shorter recording or an offline conversion. Do not truncate a file on import.

Capture reserves the widest tick counter in the empty header and counts each serialized event plus its comma. If the next event exceeds a cap, discard the entire pending tick. At the duration cap keep the last completed tick. If no tick completed, retain the previous clip. Check the actual wrapped download even when device strings exceed the reserve. A failed download keeps the warning active.

### Calibration (Spec 13)

Baseline `6275c98` on the M4 laptop, Node 24.24.0. Each row used a fresh Node process with Vite SSR, an explicit GC and one timed local read, JSON parse and `validated` call on the nested motion. RSS is the process high-water mark in MiB including Node and Vite. These are single calibration samples, not browser memory guarantees.

| Workload | Ticks | Events | Motion bytes | Diagnostics bytes | ms | Peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| [Published loop](../../evidence/motion.json) | 180 | 158 | 33740 | 33869 | 1.5 | 117.8 |
| Fluid | 600 | 1 | 451 | 580 | 0.7 | 117.4 |
| Gray–Scott | 600 | 1 | 357 | 486 | 0.6 | 118.0 |
| Physarum | 600 | 1 | 407 | 536 | 0.6 | 116.9 |
| L-system | 600 | 1 | 379 | 508 | 0.6 | 117.1 |
| Four switches | 600 | 4 | 1090 | 1219 | 0.7 | 117.3 |
| Idle | 36000 | 0 | 321 | 450 | 0.5 | 117.8 |
| Pointer, 120 samples/s | 30000 | 60000 | 9177856 | 9177985 | 106.4 | 244.5 |
| Hand, 30 poses/s | 18000 | 9000 | 14751005 | 14751134 | 107.3 | 262.8 |
| Hand stress, 30 poses/s | 24000 | 12000 | 19671947 | 19672076 | 133.9 | 312.9 |

Use [clip and point](../../../test/record/fixture.ts) with the mode defaults and `recordingVersion`. Switch every 120 ticks through L-system, Physarum, Gray–Scott and fluid. For sample i, set sequence i, tick floor(i/2) for pointer or 2i for hand, and time tick/60. For hand landmark j=0…20 use (32+sin(i+j), 32+cos(i+j), (j+1)/23). Measure compact JSON with a 40-character ASCII revision, browser `Chrome 159` and GPU `Apple M4 · 測試`. The observed wrapper used 129 bytes.

The byte cap allows about 2 MB beyond five minutes of dense hand input while rejecting the larger stress case. The event ceiling admits 500 seconds of 120 Hz pointer input and bounds validation work separately. Ten minutes allows twice the hand benchmark duration while bounding the cost of replaying nearly empty files. The wrapper reserve exceeds 30 times the observed overhead.

### Replay and export

Recorder.start resets state, ingest stages accepted inputs and complete commits a tick after a successful simulation step. Stop drops uncommitted events. End capture before a live resize. Never store camera pixels. OfflineRenderer.render receives a simulation factory, recording and OfflineOpts {gridScale, canvasScale, jacobiIters, tickRate, output}. Require recorded and requested tickRate to equal 60 before any GPU work. Nominal capture fps does not affect tick timing. Use the Spec 07 registry for mode lookup. Rebuild the mode on each switch. Replay ticks 0 through totalTicks−1. Use the effective N′/N for positions, grid velocities, pose x/y and all cell-valued controls. Preserve z, angles, normalized settings and time. Recompute radius once from radiusFrac·N′. Use recorded iterations unless overridden upward. Encode frames with presentation time k/tickRate or return an ordered PNG sequence with timing manifest. Before allocating simulation or export buffers, validate the full event stream. For fluid segments, apply the 05 count check at the requested resolution using the effective radius after each parameter change. Observe stroke and mode resets. Reject an excessive count with the offending event index before any GPU work.

The unreleased draft using fixedDt is superseded. Reject that field and unsupported rates. Derive dt from tickRate and set presentation timestamps to round(k·1000000/tickRate) microseconds, using adjacent differences for durations. Hash a 64² live run and two same-backend replays including idle ticks, mode edits, stroke resets and pose. Run scaling and export tests separately. Encode a suspension as an inactive control on the next executed tick before new input. Seal recording at the last complete tick on graphics loss.

Probe WebCodecs VP9 encoding and WebM muxing before allocation. Stream chunks to a writable sink with backpressure. Keep at most three frames outstanding, closing each after handoff. Use an isolated export context. Proposed caps are 2048 per grid or canvas axis, 512 MiB estimated working storage across live and export allocations, and device texture limits, whichever binds first. Check integer dimensions and positive finite scales. Stream fallback PNGs in order with a timing manifest. Require at most 120 frames and width × height × 4 × frames ≤512 MiB, plus a hard 512 MiB encoded-output limit for PNGs. Reject oversized fallback jobs with the maximum permitted frame count and a smaller-size option. If no streaming sink is available, report the limitation before starting. Cancel outstanding writes and discard incomplete output on failure.

Diagnostics include saved controls, optional landmarks, seeds, settings, version and only user-selected browser/GPU metadata. Preview the fields before download. Loading a diagnostic recording follows the same validation as any other replay.

## Current State

- [verified] Flushing every three frames reduced M4 render time by 31.7–33.6% in a separate experimental writer. [Production batching](../../evidence/vp9/README.md) now drains up to three frames, including partial tails. Cancellation ends when irreversible file close starts. See the [hardware study](../../evidence/hardware/README.md).
- [verified] Ink studio records accepted controls and settings locally. Browser tests cover diagnostic downloads, cancellation, context loss and matching per-tick field hashes across two replays.
- [verified] On the [M4 laptop](../../../README.md), Chrome encoded and decoded 120 ordered VP9 frames at 2048² over two seconds of playback in 4.79 seconds. The PNG fixture decoded three 64² frames over 50 ms of playback.
- [verified] The large fixture estimates 235.5 MiB for simulation and canvas buffers including a reserved 256² live grid and 768² canvas. Peak summed RSS for Chrome processes under the hardware test runner was 977.5 MiB sampled every 200 ms. This includes the browser, decoder and shared pages, which can be counted more than once. The 512 MiB allocation check covers estimated buffers only.
- [unverified] Fedora/Radeon measurements and codec availability outside desktop Chrome remain open.

## Tests

- `roundTripSession` (R1)
- `sameBackendReplay` (R2)
- `scaleControls` (R3)
- `offlineQuality` (R4)
- `exportFrames` (R5)
- `boundedExport` (R6)
- `diagnosticDownload` (R7)
- `recordPause` (R8)
- `rejectRecording` (F1)
- `rejectQuality` (F2)
- `frameFallback` (F3)
- `abortExport` (F4)

Mutants to kill — rescale only radius, apply filtering twice, omit seed or parameter events, truncate idle ticks, accept fractional tick rates, retain all frames, interpolate past a pause.

## Constraints

- Dependencies: [01-cpu-reference-solver.md](01-cpu-reference-solver.md), [02-gpu-webgl2-port.md](02-gpu-webgl2-port.md), [04-input-smoothing-coordinate-transform.md](04-input-smoothing-coordinate-transform.md), [05-force-injection-dye-rendering.md](05-force-injection-dye-rendering.md)
- Backward compatibility: Bump schemaVersion for incompatible changes. Register new modes via the injected factory. Keep recorded values independent of live settings.
- Oracle Contract: [Differential Oracle Contract](../../../README.md#differential-oracle-contract).

## Context

- Jos Stam, "Real-Time Fluid Dynamics for Games" (GDC 2003) — fixed-timestep stepping that makes
  deterministic re-simulation possible.
- Mark Harris, "Fast Fluid Dynamics Simulation on the GPU", *GPU Gems* ch. 38 — the GPU-resident
  loop the offline renderer reuses at higher resolution.
