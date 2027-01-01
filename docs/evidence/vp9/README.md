# VP9 export with up to three frames in flight

On the reference M4, batching reduced elapsed time by **30.8%** at the median of three paired runs. The production writer met the [Spec 17 criteria](../../specs/active/17-vp9-export-optimization.md#acceptance-criteria) on this device. Other devices remain unverified.

| Pair | First writer | Single ms | Batch ms | Reduction | Single MiB | Batch MiB | Extra MiB |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | Single | 3009.6 | 2081.6 | 30.8% | 1208.3 | 1220.6 | 12.3 |
| 2 | Batch | 3022.0 | 2118.1 | 29.9% | 1214.8 | 1221.2 | 6.4 |
| 3 | Single | 3001.2 | 2013.5 | 32.9% | 1209.8 | 1222.6 | 12.8 |

Each gain exceeded the 20.8 ms range of the single-frame runs. The median reduction exceeded 20% and each increase in sampled peak RSS stayed below 32 MiB. Compute each reduction as 100 × (1 − batch / single) using unrounded timings.

## Protocol

[Raw runs in execution order](runs.jsonl) · [Motion fixture](../motion.json) · [Original experiment](../hardware/README.md#vp9-throughput-and-image-quality)

Measured January 1, 2027 at revision `413eefcb2cbbca3004fb3c0c89b349bd0c893fb7`. The single-frame control freezes the original writer from `b195e46`. The batch arm uses the production writer. Both use realtime VP9 at 12 Mbps and 60 fps with a keyframe every 60 ticks. Double the recorded grid to 512² and render at 2048². The host used Chrome 159.0.8154.113, macOS 27.3.1 (26C91), Apple M4 with ANGLE Metal and 16 GiB RAM.

Each process times rendering through closing a browser-private file, including reference captures. Decode and comparison happen afterward. Sum the initial Chrome processes' RSS every 200 ms through comparison, excluding cancellation trials. This estimate can count shared pages twice and miss short peaks, later processes and GPU allocations.

## Correctness

All six files contained 3,325,289 bytes and decoded to 180 ordered frames over 3.000 seconds. Every timestamp was within 1 ms of its target. All 12 cancellations during encoding or writing left zero bytes committed, a closed encoder and no tracked live GL resources.

At ticks 39, 99 and 159, per-channel mean absolute errors against lossless references were identical between writers. Each comparison sheet matched the [retained sheet](../hardware/comparison.png) by SHA-256. The amplified differences show small errors along the filaments. These three samples cannot establish pixel equivalence for the entire clip. The [cancellation probe](../../../test/gpu/exportStudy.ts) checks the destination size after abort and throws on any committed bytes before returning a release result. Independent 2D and WebGL2 clips use a moving white cell to check every batch position and both partial tails.

## Reproduce

Follow the [hardware setup](../../../CONTRIBUTING.md#hardware-studies) on a clean checkout. Use Bash and run each writer in a fresh browser.

```bash
d=$(mktemp -d)
for pair in 1 2 3; do
  order=(baseline batch)
  if [ "$pair" = 2 ]; then order=(batch baseline); fi
  for variant in "${order[@]}"; do
    EVIDENCE_DIR="$d/matched$pair" node scripts/evidence.mjs vp9 "$variant" || exit 1
  done
done
GPU_HARDWARE=1 EXPORT_2048=1 npm run test:gpu -- export.spec.ts
npm test -- --maxWorkers=2 test/evidence/vp9.test.ts
```

Each JSONL row contains the writer's JSON plus its one-based pair and the SHA-256 of its PNG. The unit test checks archived outcomes independently of current host speed.
