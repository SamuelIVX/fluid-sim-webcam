# Where the GPU pulls ahead

See the [hardware follow-up](./hardware/README.md) for repeated measurements, experimental variants and remaining device coverage.

On an Apple M4 the CPU finished a 128² tick in 1.9 ms. Doubling the grid to 256² put the GPU ahead. At 1024² the CPU took **15.09 times as long**. The GPU measurement includes waiting for each tick to finish.

[Download the 2048² replay](./replay.webm) · [Inspect the samples](./sweep.json) · [Open the CSV](./sweep.csv) · [Spec 11](../specs/active/11-evidence-artifact.md)

## Inside tick 130

![Speed and pressure beside divergence before and after the second projection at tick 130](./fields.png)

**R1–R2.** Speed shows how fast each cell moves. Positive divergence marks flow spreading out, negative divergence marks convergence. The solver subtracts the pressure gradient from velocity to reduce that imbalance. Both divergence panels use the same scale and square-root shading. Peak absolute divergence drops from 38 to 11.30 per second in this moving 256² scene.

The [isolated projection test](../../README.md#differential-oracle-contract) starts at rest with a single horizontal impulse of 0.0025 cells/s on a 128² grid. After 40 Jacobi sweeps, [peak absolute divergence](./art.json) fell from 0.0012500 to 0.0007568 per second on [CPU](../specs/active/01-cpu-reference-solver.md) and from 0.0012493 to 0.0007563 on [GPU](../specs/active/02-gpu-webgl2-port.md). Both meet their respective limits of 0.001 and 0.01 per second.

## Completed solver ticks

**R3–R5, R8, F1, F3.** [Raw timings](./sweep.json) and [comparison rows](./sweep.csv) come from revision `b480707` on Apple M4 CPU and GPU, 16 GiB, macOS 27.3.1, system Metal 26C91 through ANGLE, headless Chrome 159.0.8154.113. CPU arrays use Float32. GPU textures use RG16F, RGBA16F, R16F and R32F pressure.

| Interior | CPU median ms | CPU fps | GPU median ms | GPU fps | CPU ms / GPU ms |
|---:|---:|---:|---:|---:|---:|
| 64² | 0.5 | 2000.00 | 4.1 | 243.90 | 0.12× |
| 128² | 1.9 | 526.32 | 4.1 | 243.90 | 0.46× |
| 256² | 7.8 | 128.21 | 4.1 | 243.90 | 1.90× |
| 512² | 31.9 | 31.35 | 4.7 | 212.77 | 6.79× |
| 1024² | 119.2 | 8.39 | 7.9 | 126.58 | 15.09× |

FPS here means 1000 divided by median tick time in milliseconds. Each backend starts empty and consumes the same [precomputed inputs](../../src/evidence/benchmarkInput.ts) for 60 warmup and 300 measured ticks without resetting. The solver uses a 1/60 s step, 30 Jacobi iterations, zero viscosity and diffusion, and 0.995 dye retention. GPU backing dimensions match the grid. Each GPU tick includes a flushed fence and browser scheduling until completion. Display, tracking and field readback are excluded. The similar small-grid GPU times suggest a fixed cost for this measurement method.

For `seeded-impulse-stream` v1, seed 17, advance x and y residues from (17,17) by (7,11) modulo 64. Add 0.5, divide by 64, multiply by grid size N and round down to locate the cell. Inject (N/128, N/256) cells/s and one unit of dye. The GPU uses a Gaussian radius of 0.05 cells. The center weight is 1 and even the nearest neighbor weight exp(−400) rounds to zero in float32. The [independent test](../../test/evidence/benchmarkInput.test.ts) checks all 360 events.

The same CSV includes four 128² controls, all v1 with seed 17. CPU/GPU median milliseconds were 3.0/4.1 at rest, 2.0/4.0 for one central impulse at tick zero, 1.9/4.1 for a circle and 1.9/4.1 for alternating swipes. The separate [64² CPU stress test](../../test/cpu/soak.test.ts) passed 10,000 ticks.

Keep slow rows. A CPU median above 1000 ms yields unavailable CPU throughput and ratio. Invalid timing, incomplete samples or missing hardware identity disqualify comparison. These measurements cover one laptop. The Radeon desktop and a consented recorded session remain unverified.

## Display and tracking

**R9.** At 512² with a 1920×1080 canvas and tracking off, [completed GPU frames](./sweep.json) took **4.20 / 5.00 / 5.50 ms** at median / P95 / P99. This independent run includes drawing. Subtracting the solver median would give a misleading display cost.

The [tracking comparison](./tracking.json) uses the same grid, canvas, hardware and timing revision with a repeated [two-hand image](../../CONTRIBUTING.md#tracking-checks) at 640×480. The JSON records its v1 SHA-256 digest. Each row covers 300 animation frame intervals after 60 warmups. Times are nearest-rank median / P95 / P99 in ms.

| Path | Frame interval | Frames/s | Ticks/s | Discarded ticks |
|---|---|---:|---:|---:|
| Off | 16.7 / 16.8 / 16.9 | 60.00 | 60.00 | 0 |
| Worker | 16.7 / 16.8 / 17.0 | 59.99 | 60.19 | 0 |
| Main thread | 35.1 / 40.4 / 43.5 | 28.02 | 60.06 | 0 |

| Path | Inference | Capture to result | Capture to submission |
|---|---|---|---|
| Worker | 32.0 / 38.2 / 39.0 | 33.9 / 48.0 / 53.0 | 50.0 / 66.8 / 66.9 |
| Main thread | 34.9 / 40.1 / 43.3 | 35.0 / 40.2 / 43.3 | 70.8 / 77.1 / 80.0 |

Both hands appeared in all 149 worker and 300 main-thread results. Submission counts were 149 and 299. The worker sustained about 60 frames/s while main-thread detection reduced cadence to 28.

**Physical latency remains unverified.** Software timing ends at submission. The [hand response test](../specs/active/05-force-injection-dye-rendering.md) requires filming hand and screen together at ≥120 fps for 20 isolated swipes. Divide frames from first motion to first visible dye by capture rate, count misses as failures and compare the median against 100 ms.

## Offline replay

**R6–R7, F2.** The [synthetic looping stroke](./motion.json) contains 156 control samples followed by 24 ticks of coasting. The [offline renderer](../specs/active/06-motion-recording-offline-rerender.md) replayed the saved 256² grid and 768² canvas settings at 512² and 2048² respectively. The [WebM](./replay.webm) took 2.77 s to export. All 180 frames decoded at 2048² with matching timestamps over 3.00 s at 60 fps.

[Export details](./art.json) include revision `2409c5c`, the v1 motion SHA-256, frame timestamps and field peaks. Peak summed Chrome process RSS sampled every 200 ms was 1,170,912 KiB during capture, export and verification. This estimate can double-count shared pages and miss short peaks or newly spawned processes.

## Reproduce

Use a clean checkout with the project Node version and installed Chrome. Download the [tracking fixture](../../CONTRIBUTING.md#tracking-checks) separately. Outside macOS, supply the actual driver version in `GPU_DRIVER`. Run each measurement alone.

```sh
npm ci
npm run build
node scripts/evidence.mjs sweep
HAND_FIXTURE=/absolute/path/right_hands.jpg node scripts/evidence.mjs tracking
node scripts/evidence.mjs art
npm run test:soak -- --maxWorkers=2
npm test -- --maxWorkers=2 test/evidence
```

The [launcher](../../scripts/evidence.mjs) writes to `reports/evidence/`. The art command reads the pinned recording in this directory. To regenerate that input separately, run `node scripts/evidence.mjs fixture` and compare the resulting bytes with [motion.json](./motion.json). Treat any failed capture, digest mismatch or missing decoded frame as incomplete evidence.
