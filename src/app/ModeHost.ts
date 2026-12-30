// One host per canvas. Resolve the next mode before releasing the current GPU allocation.
import type { Registry } from "../sim/registry";
import type { GridConfig, SimParams, Simulation } from "../sim/Simulation";
import type { ControlSample } from "../tracking/InputPipeline";
export class ModeHost {
  private active?: Simulation;
  private latest: ControlSample | null = null;
  private selection?: { id: string; seed: number };
  tick = 0;
  constructor(
    private registry: Registry,
    private gl: WebGL2RenderingContext,
    public grid: GridConfig,
  ) {}
  get id() {
    return this.selection?.id;
  }
  get seed() {
    return this.selection?.seed ?? 0;
  }
  get mode() {
    if (!this.active) throw new Error("Simulation stopped");
    return this.active;
  }
  select(id: string, seed: number) {
    if (!Number.isSafeInteger(seed) || seed < 0)
      throw new Error("Invalid seed");
    const next = this.registry.create(id);
    this.stop();
    this.selection = { id, seed };
    try {
      this.checkGraphics();
      next.init(this.gl, this.grid, seed);
      this.checkGraphics();
      this.active = next;
      this.tick = 0;
    } catch (error) {
      next.dispose();
      throw error;
    }
  }
  private checkGraphics() {
    if (this.gl.isContextLost()) throw new Error("Graphics context lost");
  }
  restore() {
    if (this.selection) this.select(this.selection.id, this.selection.seed);
  }
  clearInput() {
    this.latest = null;
  }
  /** Only live control admission can skip a segment. Replay is already validated. */
  accept(sample: ControlSample, params: SimParams) {
    if (this.latest && sample.active && !sample.strokeStart)
      this.mode.validateControl?.(this.latest, sample, params);
    this.latest = sample.active ? sample : null;
  }
  step(dt: number, controls: readonly ControlSample[], params: SimParams) {
    this.checkGraphics();
    const last = controls.at(-1);
    if (last) this.latest = last.active ? last : null;
    this.mode.step(dt, {
      controls,
      latest: this.latest,
      landmarks: this.latest?.landmarks,
      params,
    });
    this.tick++;
  }
  intro() {
    if (this.mode.intro) {
      this.mode.intro();
      this.tick++;
    }
  }
  render() {
    this.mode.render(null);
  }
  resize(grid: GridConfig) {
    this.mode.resize(grid);
    this.grid = grid;
    this.clearInput();
  }
  stop() {
    this.active?.dispose();
    this.active = undefined;
    this.clearInput();
  }
}
