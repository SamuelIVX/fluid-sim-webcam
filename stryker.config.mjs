// The shared PR runner imports these production globs to narrow the mutation run.
export default {
  mutate: [
    "src/**/*.ts",
    "!src/main.ts",
    // DOM and WebGL bindings require a live browser. Mutate the pass schedule in steps.ts.
    "!src/gpuDemo.ts",
    "!src/gpu/gl.ts",
    "!src/gpu/programs.ts",
    "!src/gpu/GpuFluidSolver.ts",
  ],
  testRunner: "vitest",
  reporters: ["clear-text", "html", "json"],
  thresholds: { high: 100, low: 90, break: 90 },
};
