# M4 samples

Median / P95 / P99 in milliseconds, nearest rank. Each cell covers 300 completed frames. [Protocol and decisions](README.md).

Fluid 512² with display **8.7 / 11.9 / 13.0**. Physarum, one million agents **8.6 / 11.7 / 13.0**.

| Gray–Scott | Run | Full | Flag read wait within full | Inspect only | Bare |
| --- | --- | --- | --- | --- | --- |
| 256² idle | 1 | 1.9 / 4.7 / 5.6 | 1.1 / 3.2 / 4.2 | 1.8 / 4.9 / 5.3 | 1.6 / 4.3 / 5.1 |
| 256² idle | 2 | 1.9 / 5.4 / 6.5 | 1.1 / 3.6 / 5.2 | 1.9 / 5.0 / 5.8 | 1.5 / 4.5 / 5.0 |
| 256² idle | 3 | 2.6 / 5.7 / 7.1 | 1.5 / 4.1 / 5.3 | 1.8 / 4.6 / 5.2 | 1.5 / 4.8 / 5.7 |
| 256² active | 1 | 2.7 / 6.2 / 6.7 | 1.6 / 4.2 / 5.0 | 2.0 / 5.0 / 5.5 | 1.6 / 4.6 / 5.4 |
| 256² active | 2 | 2.7 / 5.5 / 6.7 | 1.7 / 3.1 / 5.3 | 2.0 / 5.0 / 5.8 | 1.2 / 4.1 / 5.0 |
| 256² active | 3 | 2.7 / 6.2 / 6.8 | 1.6 / 4.7 / 5.4 | 1.9 / 5.0 / 5.8 | 1.7 / 4.6 / 5.3 |
| 512² idle | 1 | 3.8 / 7.0 / 7.6 | 2.0 / 5.0 / 5.7 | 3.1 / 6.2 / 7.1 | 2.3 / 4.6 / 5.7 |
| 512² idle | 2 | 3.8 / 6.7 / 7.6 | 2.0 / 4.7 / 5.7 | 3.2 / 6.0 / 6.9 | 2.4 / 5.2 / 6.2 |
| 512² idle | 3 | 3.8 / 7.1 / 8.1 | 2.0 / 5.1 / 5.8 | 3.1 / 6.2 / 7.1 | 2.4 / 5.1 / 6.0 |
| 512² active | 1 | 3.9 / 7.4 / 8.2 | 2.1 / 5.2 / 6.1 | 3.3 / 6.3 / 7.5 | 2.5 / 5.4 / 6.8 |
| 512² active | 2 | 3.8 / 7.1 / 7.8 | 2.1 / 5.3 / 5.8 | 3.3 / 6.2 / 7.4 | 2.5 / 5.3 / 6.1 |
| 512² active | 3 | 3.9 / 7.6 / 8.6 | 2.1 / 5.4 / 6.2 | 3.3 / 6.3 / 6.9 | 2.4 / 5.1 / 5.8 |

## Generated video

| Scenario | Active ms | Results | Losses | Timeouts | Timeouts/min | Stale |
| --- | --- | --- | --- | --- | --- | --- |
| normal | 3051 | 91 | 0 | 0 | 0.00 | 0 |
| capture-gap | 3053 | 70 | 1 | 0 | 0.00 | 0 |
| constrained | 3052 | 4 | 4 | 0 | 0.00 | 0 |
| blocked | 2043 | 0 | 1 | 1 | 29.37 | 0 |
| manual-retry | 3051 | 91 | 0 | 0 | 0.00 | 0 |

## Fixed two-hand image

Software timings in ms, median / P95 / P99.

| Path | Frame interval | Inference | Capture to result | Capture to submission | Two hands / results | Dropped ticks |
| --- | --- | --- | --- | --- | --- | --- |
| off | 16.7 / 17.4 / 17.6 | — | — | — | 0 / 0 | 0 |
| worker | 16.7 / 17.5 / 17.7 | 32.4 / 33.9 / 34.5 | 32.8 / 34.2 / 34.7 | 33.9 / 50.4 / 50.8 | 148 / 148 | 0 |
| main | 35.1 / 40.8 / 43.8 | 34.9 / 41.1 / 44.4 | 35.0 / 41.1 / 44.5 | 70.5 / 76.9 / 80.7 | 299 / 299 | 0 |

## VP9 trials in execution order

| Pair | Path | Render ms | Peak MiB | File bytes | Frames | Seconds |
| --- | --- | --- | --- | --- | --- | --- |
| 1 | baseline | 3005.5 | 1210.2 | 3325289 | 180 | 3.000 |
| 1 | quality | 2946.3 | 1208.3 | 3325289 | 180 | 3.000 |
| 1 | batch | 2053.5 | 1220.9 | 3325289 | 180 | 3.000 |
| 2 | batch | 1982.0 | 1220.7 | 3325289 | 180 | 3.000 |
| 2 | quality | 2902.6 | 1209.8 | 3325289 | 180 | 3.000 |
| 2 | baseline | 2984.1 | 1211.3 | 3325289 | 180 | 3.000 |
| 3 | baseline | 2961.0 | 1208.6 | 3325289 | 180 | 3.000 |
| 3 | quality | 3009.7 | 1210.2 | 3325289 | 180 | 3.000 |
| 3 | batch | 2019.0 | 1222.4 | 3325289 | 180 | 3.000 |

Mean absolute error in 8-bit channel values, common to all nine runs.

| Tick | Red | Green | Blue |
| --- | --- | --- | --- |
| 39 | 0.147 | 0.099 | 0.182 |
| 99 | 0.392 | 0.200 | 0.386 |
| 159 | 0.519 | 0.296 | 0.532 |
