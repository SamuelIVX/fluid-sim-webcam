// Constructors are allocation-free. WebGL resources belong exclusively to init().
import { FluidSimulation } from "./FluidSimulation";
import { GrayScottSimulation } from "./modes/GrayScottSimulation";
import { LSystemSimulation } from "./modes/LSystemSimulation";
import { PhysarumSimulation } from "./modes/PhysarumSimulation";
import type { Simulation } from "./Simulation";
export class Registry {
  private factories = new Map<string, () => Simulation>();
  private issued = new WeakSet<Simulation>();
  get ids() {
    return [...this.factories.keys()];
  }
  supports = (id: string) => this.factories.has(id);
  register(id: string, factory: () => Simulation) {
    if (!/^[a-z][a-z0-9-]*$/.test(id) || this.supports(id))
      throw new Error(`Invalid or duplicate mode: ${id}`);
    const create = () => {
      const mode = factory();
      if (
        mode.id !== id ||
        this.issued.has(mode) ||
        !Array.isArray(mode.paramSpec) ||
        (["init", "step", "render", "resize", "dispose"] as const).some(
          (key) => typeof mode[key] !== "function",
        )
      )
        throw new Error(`Invalid or reused simulation: ${id}`);
      const keys = new Set<string>();
      for (const p of mode.paramSpec) {
        if (
          !p.key ||
          keys.has(p.key) ||
          !p.label ||
          ![p.min, p.max, p.step, p.default].every(Number.isFinite) ||
          p.min >= p.max ||
          p.step <= 0 ||
          p.default < p.min ||
          p.default > p.max ||
          !["scalar", "fraction", "cells"].includes(p.units)
        )
          throw new Error(`Invalid parameter: ${p.key}`);
        keys.add(p.key);
      }
      this.issued.add(mode);
      return mode;
    };
    create();
    create();
    this.factories.set(id, create);
  }
  create(id: string) {
    const factory = this.factories.get(id);
    if (!factory) throw new Error(`Unknown mode: ${id}`);
    return factory();
  }
}
/** Create one registry per studio and share it with that studio's playback factory. */
export function createRegistry() {
  const registry = new Registry();
  registry.register("fluid", () => new FluidSimulation());
  registry.register("grayscott", () => new GrayScottSimulation());
  registry.register("physarum", () => new PhysarumSimulation());
  registry.register("lsystem", () => new LSystemSimulation());
  return registry;
}
