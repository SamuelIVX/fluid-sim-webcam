# Vorticity calibration

[Spec 22](../../specs/active/22-vorticity-confinement.md) supports **0, 0.25, 0.5, 1, 2 and 4**. The default is zero. Every positive candidate retained more rotation at tick 120 on both backends and met the accuracy, stability and completed-frame budgets on the reference machine.

Measurements used an Apple M4 with 10 GPU cores and 16 GiB of memory, macOS 27.3.1 (26C91), Chrome 159.0.8154.113 and ANGLE Metal. These results cover one device. The forced R16F curl tests exercise that format on the same GPU.

## Precision decision

The first implementation kept RG16F velocity. At 0.25, normalizing small gradients amplified rounding errors enough to exceed the 2% trajectory limit with either curl format. That eliminated the entire positive prefix. Higher precision divergence alone still produced 2.54% error. Explicit rounding of divergence and splats gave 2.32%.

The released path uses RG32F velocity while enabled. Pressure, divergence and dye retain their existing formats. Switching precision copies the current field once. The live grid and v6 offline budget reserve 60 bytes per cell including the retained velocity pair (16 additional bytes) and curl (up to 4). Earlier offline clips use 40. The extra targets are allocated on first use.

### Accuracy

Each trajectory uses the [60-tick differential fixture](../../../README.md#differential-oracle-contract) on a 128² grid. Columns labeled 32 and 16 identify the curl target. The last two columns give the worse isolated error across both curl formats for the released solver, normalized by max(1, peak reference magnitude). The limit is 0.001. At zero both passes are skipped.

| Strength | Released 32 | Released 16 | Rejected 32 | Rejected 16 | Curl | Force |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 0.3608% | 0.3608% | 0.3608% | 0.3608% | 0 | 0 |
| 0.25 | 0.0146% | 0.1487% | 4.0239% | 3.5583% | 0 | 2.91e-11 |
| 0.5 | 0.0095% | 0.0319% | 0.2867% | 0.2835% | 0 | 9.3e-10 |
| 1 | 0.0091% | 0.0198% | 0.3323% | 0.3402% | 0 | 2.97e-08 |
| 2 | 0.0090% | 0.0244% | 0.1989% | 0.2036% | 0 | 5.94e-08 |
| 4 | 0.0117% | 0.0425% | 0.1930% | 0.2014% | 0 | 2.96e-08 |

On the same device, parent `b28488e` and the disabled solver produced identical 60-tick error (0.0036077051242104723) and five successive dye and velocity hashes from `compareReplay(false)` at 64². The sequence was `1796228244, 2097428805, -1996058453, 842309382, -1339509593`. Disabled ticks still take 68 draws with injection and 66 without.

### Rotation

Mean squared curl at ticks 0 / 60 / 120, excluding the outer ring of the 128² Gaussian vortex defined in Spec 22. The fixture applies no further input. High settings add rotational energy and can exceed the initial value.

| Strength | CPU | GPU R32F curl | GPU R16F curl |
| ---: | ---: | ---: | ---: |
| 0 | 0.056694 / 0.051136 / 0.046376 | 0.056696 / 0.051018 / 0.046393 | 0.056696 / 0.051018 / 0.046393 |
| 0.25 | 0.056694 / 0.054084 / 0.051728 | 0.056696 / 0.054084 / 0.051726 | 0.056696 / 0.054082 / 0.051724 |
| 0.5 | 0.056694 / 0.057551 / 0.058374 | 0.056696 / 0.057534 / 0.058313 | 0.056696 / 0.057531 / 0.058308 |
| 1 | 0.056694 / 0.066014 / 0.074970 | 0.056696 / 0.065906 / 0.075070 | 0.056696 / 0.065892 / 0.075088 |
| 2 | 0.056694 / 0.089466 / 0.127286 | 0.056696 / 0.089137 / 0.127053 | 0.056696 / 0.089069 / 0.127094 |
| 4 | 0.056694 / 0.169329 / 0.277081 | 0.056696 / 0.165178 / 0.288221 | 0.056696 / 0.165230 / 0.285587 |

### Completed frames

Times in milliseconds at 512² with a 1920 × 1080 display and tracking off. Each frame applies one impulse at (i + 64, 256) with velocity (1, 0.5), steps, renders and reads one pixel synchronously. Discard 30 warmup frames, then use the middle pair for the median and nearest ranks for P95 and P99 over 300 frames. The median limit is 16.6 ms. Single runs include timing noise.

| Strength | Median | P95 | P99 | Rejected median | Rejected P95 | Rejected P99 |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0 | 9.30 | 10.00 | 11.00 | 7.70 | 11.30 | 12.50 |
| 0.25 | 8.15 | 11.30 | 12.50 | 8.40 | 11.00 | 11.70 |
| 0.5 | 8.40 | 10.80 | 12.50 | 8.10 | 11.40 | 12.10 |
| 1 | 9.40 | 11.20 | 12.50 | 8.90 | 11.60 | 12.40 |
| 2 | 7.90 | 10.40 | 12.40 | 8.50 | 11.30 | 12.30 |
| 4 | 8.25 | 10.70 | 12.30 | 8.10 | 10.90 | 12.90 |

### Stability

Each run completed ten 1,000-tick cycles without nonfinite fields. Peak speeds are in cells/s. CPU peaks sample projected velocity. GPU peaks include intermediate draws and injected velocity, so the columns measure different stages. The GPU soak uses the default curl allocation.

| Strength | CPU | GPU | Rejected GPU |
| ---: | ---: | ---: | ---: |
| 0 | 12.8105 | 69.6569 | 69.6569 |
| 0.25 | 12.7234 | 69.6251 | 69.5806 |
| 0.5 | 12.6350 | 69.5810 | 69.5660 |
| 1 | 12.4386 | 69.4865 | 69.4781 |
| 2 | 12.0973 | 69.3065 | 69.2981 |
| 4 | 11.3796 | 68.9940 | 68.9330 |

## Reproduce

Run the timing fixture on the reference device without competing GPU work. The calibration tests log JSON rows for both numerical formats and completed frames.

```sh
GPU_HARDWARE=1 CALIBRATE=1 npm run test:gpu -- parity.test.ts -g 'calibrate'
for strength in 0 0.25 0.5 1 2 4; do
  STRENGTH=$strength npm run test:soak -- --maxWorkers=1
  STRENGTH=$strength GPU_HARDWARE=1 GPU_SOAK=1 npm run test:gpu -- parity.test.ts -g 'gpuSoak$'
done
```
