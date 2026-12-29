# fluid-sim-webcam

Move a fingertip to stir colored ink in a browser. A TypeScript reference solver defines the motion, WebGL2 runs it at interactive resolution and MediaPipe supplies hand positions. Record the controls locally and render the performance again at higher resolution.

**Status** — Planning only. The 512² grid at 60 fps is a target. No implementation or measurements ship in this PR.

## Spec-set index and dependency DAG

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

```text
01 → 02 ─┐
         ├→ 05 → 06 ┬→ 11
03 → 04 ─┘          └→ 07 → 08, 09, 10 (independent)
```

Individual specs also list direct imports from earlier phases.

- **v0.1** covers 01–02. Compare CPU and GPU fluids on the same grid.
- **v1.0** adds 03–06 and 11. Deliver hand-controlled ink, offline replay, diagnostic panels, benchmarks and a demo. Budget roughly 8–10 weeks part-time for 01–06 plus one week for evidence.
- **Optional extensions** begin with 07. Validate the interface with a fixture mode. Each of 08–10 can ship independently afterward. None gates v1.0.

## Cross-Spec Seams & Interface Registry

| Contract | Owner | Consumers | Stability |
| --- | --- | --- | --- |
| makeGrid(N), SolverParams, snapshots | 01 | 02, 11 | Per-instance grid, fixed tick and shared units |
| GridConfig, Splat, GpuFluidSolver, Fbo, DoubleFbo | 02 | 05–11 | Independent grid and canvas sizes. 07 re-exports GridConfig |
| Camera, HandFrame | 03 | 04 | Raw image coordinates, stable IDs, monotonic ms |
| InputPipeline, ControlSample | 04 | 05–10 | Seconds, continuous grid coordinates, optional full pose |
| FluidApp, SplatController, SplatConfig | 05 | 06, 07 | Each sample assigned once. 07 redirects lifecycle calls |
| MotionRecording, OfflineRenderer | 06 | 07–11 | Versioned events and injected simulation factory |
| Simulation, SimInput, ModeHost, registry | 07 | 08–10 | Append factories without modifying capture or export |
| Benchmark report and panels | 11 | Release documentation | Same tick and comparable workloads |

## Differential Oracle Contract

Compare 01 CPU and 02 WebGL2 using identical inputs. Fix N=128, dt=1/60 s, Jacobi 30 per solve, zero viscosity and dye diffusion, dye decay 0.995 and zero initial state. Refuse mismatched settings. CPU fields store float32 after Number arithmetic. GPU textures may round to half precision. Thresholds are acceptance targets.

1. Add velocity impulses, diffuse, project, self-advect, project again. Add dye, diffuse, advect with final velocity and decay once. Use cells/s. Backtrace dt·v cells or dt·v/N in UV. Reflect the normal component at solid walls and copy tangential and scalar values.
2. With unit cell spacing compute D=(uR−uL+vT−vB)/2. Start pressure at zero for each projection. Update p=(pL+pR+pB+pT−D)/4 with copied scalar edges. Subtract ((pR−pL)/2,(pT−pB)/2) from velocity. Recompute D from the result. For the separate 40-sweep residual test start at rest and set u at one central cell to 0.0025 cells/s. Report peak absolute D before and after.
3. For isolated advection translate an interior dye pulse one cell and half a cell using constant 60 and 30 cells/s horizontal flow. For isolated divergence use a central unit horizontal impulse. Require maximum absolute interior error ≤0.001 against the CPU for each pass.
4. For the 60-tick trajectory add (1,0.5) cells/s and unit scalar dye at zero-based interior (32+k,64) on ticks k=0…29, then coast. Divide the sum of Euclidean velocity error magnitudes by max(1e−12, sum of CPU velocity magnitudes) across interior cells. Require ≤0.02. Reject nonfinite fields. Report the first failing stage.
5. For 08 compare one Euler step against a CPU copy of the equations on a 5×5 field with a central seed. Round the reference to the same texture format and require absolute channel error ≤0.0001. For 09 compare one seeded agent step against CPU steering with position and wrapped angle error ≤0.0001 on a 16² grid.
6. Compare replay hashes only on the same backend, precision, seed, tick stream and quality settings. Across resolutions compare normalized controls, event order and timing. Higher resolution can change the fluid trajectory.
