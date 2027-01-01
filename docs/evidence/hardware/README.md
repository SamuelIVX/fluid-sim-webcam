# What to optimize after the M4 trials

**Investigate flushing VP9 every three frames first.** Each of three exports took 31.7–33.6% less time than its paired baseline, with roughly 9–14 MiB more sampled peak browser memory. Keep the current worker recovery policy and per-tick chemistry guard. All variants here are test-only.

[Individual runs and percentiles](results.md) · [Reproduction](../../../CONTRIBUTING.md#hardware-studies) · [Acceptance criteria](../../specs/active/16-hardware-performance.md#acceptance-criteria)

## Hardware coverage on 2026-12-31

The reference laptop ran macOS 27.3.1 (26C91) with an Apple M4, 16 GiB and Chrome 159.0.8154.113 using ANGLE Metal. [Platform observations](platforms.json) include unsuccessful sessions. Full hardware acceptance remains open.

| Platform | Input and recovery | Simulation | Export and playback |
| --- | --- | --- | --- |
| M4 Chrome | Generated video and fixed image only. Physical mouse, live camera, permissions and hidden return unverified | All four modes exercised on WebGL2 | VP9 decoded from browser storage. User file picker and downloads unverified in this study |
| M4 Safari 27.3.1 | Remote automation disabled. Manual input and permissions unverified | Modes unverified | Playback, codecs, download and fallback unverified |
| M4 Firefox 162.0.1 | Browser exited before session creation. Manual input and permissions unverified | Modes unverified | Playback, codecs, download and fallback unverified |
| Fedora Chrome | No device. Camera and pointer unverified | CPU, Radeon, driver, fluid, chemistry, plant lines and swarm R7 unverified | Unverified |
| iOS Safari | No device. Touch, permission, camera and recovery unverified | Rotation, WebGL2 and sustained cadence unverified | Unverified |
| Android Chrome | No device. Touch, permission, camera and recovery unverified | Rotation, WebGL2 and sustained cadence unverified | Unverified |

For each phone, run the same scene for ten minutes each with pointer and camera. Compare the first and last minute of cadence, dropped ticks and inference time. Log power state, warnings and interruptions before interpreting a slowdown.

## Completed frames and guard cost

[Frame samples](frames.jsonl) start with machine, capabilities, fluid, swarm and recovery data. Subsequent records group matched chemistry runs. Times in sample arrays are microseconds. Revisions are recorded per experiment. Use nearest rank on each run independently.

Fluid at 512² with a moving impulse, two 30-sweep projections and a 1920×1080 display took **8.7 ms median** against the 16.6 ms budget. This exceeds the earlier 6.0 ms observation. Separate sessions cannot establish a cause. One million Physarum agents at 512² with seed 42 took 8.6 ms median. The 33.33 ms desktop target still requires the verified Radeon. Both probes wait for completed work, exclude tracking and use 30 warmups and 300 measured frames. Plant probes at 512² drew six and 195,840 segments without lighting border pixels. Single draws cannot establish sustained performance or line quality across devices.

Gray–Scott used a square canvas matching the grid, 60 warmups and 300 measured steps including display and a final one-pixel synchronization. Active ticks use coordinates ((17 + 7i) mod N + 0.5, (17 + 11i) mod N + 0.5). Idle runs omit controls. Run full guard, inspection without flag read and neither, then reverse order and repeat the initial order. At 512² active, medians were 3.8–3.9, 3.3 and 2.4–2.5 ms respectively. The 2.1 ms median host wait includes queued GPU work. Subtracting that wait would overstate the savings.

Final float readbacks agreed across variants. In separate guarded runs for every grid and input combination, injecting [1, 6] in the far corner before zero-based tick 3 stopped presentation at tick 2 and reported tick 3. Neither diagnostic shortcut preserves this guarantee. Keep checking every tick.

## What the worker measurements establish

[Tracking samples](tracking.jsonl) contain a header and one row per path. A shifted two-hand image at 640×480 and target 30 fps drove a 512² simulation with 1920×1080 display over 60 warmups and 300 animation frames. Median frame intervals were 16.7 ms with tracking off or in the worker and 35.1 ms on the main thread. Both paths found two hands in every returned result. Median capture-to-submission was 33.9 ms in the worker and 70.5 ms on the main thread. Neither includes physical motion or display latency.

The recovery rows use the follow-up revision in `recoveryRevision`. It supersedes an earlier trial that created a fresh tracker for retry. Generated 640×480 video at 30 fps exercised the tracker with controlled worker delays. Normal 10 ms delivery had no losses. A capture gap produced one loss, followed by 40 results after resumption. A 350 ms delay repeatedly crossed the 251 ms loss threshold without reaching the two-second deadline. At 2,500 ms the worker timed out once in 2.043 s and released the track. Restarting the same tracker manually delivered 91 results. The normalized rate describes this short forced stall only. All scenarios released tracks with zero results after stop or from before the last inactivity cutoff. Chrome never emitted a hidden transition during the separate tab trial. Exclude that trial. Reconsider automatic restart only after reproducible stalls in ordinary sessions.

### Physical trials still needed

With consent, keep footage local. For one and two hands record anonymous attempts, detections, identity swaps and reacquisition times in ordinary and dim light, partial occlusion, crossings, rapid swipes and exit/re-entry. Check the 0.20 wrist gate against annotated swipes, drawing, chemical seeding, swarm steering, plant gestures, drag takeover, return to hands and camera restart.

Film input and display together at ≥120 fps for 20 isolated swipes each by hand and mouse. Mark first motion and first corresponding new dye. Run the [annotation calculator](../../../CONTRIBUTING.md#hardware-studies) separately per input. Neither series is available. The strict hand median below 100 ms with zero misses remains unverified.

## VP9 throughput and image quality

[Export samples](vp9.jsonl) retain execution order, source digest, settings and outcomes. Each run opened fresh Chrome with the [fixed replay](../motion.json), doubled the 256² grid to 512² and rendered 2048² at 60 fps, 12 Mbps VP9 with a keyframe every 60 frames. Baseline flushes after every realtime frame. Quality changes only latency mode and its times overlap baseline. The separate realtime writer closes frames immediately, flushes every three frames and writes packets in order. Its improvement exceeds the 44.5 ms baseline spread. Validate the change in the production writer and on other devices before adopting it.

Elapsed time includes rendering, lossless reference copies, muxing and closing the origin-private file. Decode and comparison occur afterward. Peak memory sums Chrome process RSS every 200 ms through comparison, excluding cancellation tests. Shared pages can count twice, short peaks and new processes can be missed, and GPU memory is unaccounted for.

All nine files had 3,325,289 bytes and decoded to 180 distinct timestamps within 1 ms of schedule over 3.000 s. Cancellation after the second encode and during a submitted write left zero committed bytes, closed encoders and no tracked live textures, framebuffers or programs in all 18 attempts.

![Lossless references, decoded VP9 and eightfold absolute differences at ticks 39, 99 and 159](comparison.png)

At display size the sampled frames look alike. Amplifying the error reveals small differences along bright filaments. All nine comparison sheets had the same SHA-256. This comparison covers only the three selected ticks.
