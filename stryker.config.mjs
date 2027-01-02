// The shared PR runner imports these production globs to narrow the mutation run.
export default {
  mutate: [
    "src/**/*.ts",
    "!src/main.ts",
    // Browser coverage for the disclosure, graph and native JSON download.
    "!src/app/performancePanel.ts",
    // Native color and file controls are exercised by gradient.spec.ts.
    "!src/app/gradientEditor.ts",
    "!src/app/download.ts",
    // Browser tests exercise the camera panel and the native detector in its worker.
    "!src/trackingPanel.ts",
    "!src/tracking/inference.worker.ts",
    "!src/tracking/detector.ts",
    // DOM and WebGL bindings require a live browser. Mutate the pass schedule in steps.ts.
    "!src/gpuDemo.ts",
    // Browser tests exercise native codecs, file streams, DOM and isolated GPU contexts.
    "!src/record/panel.ts",
    "!src/record/media.ts",
    "!src/record/fluid.ts",
    "!src/gpu/gl.ts",
    "!src/gpu/programs.ts",
    "!src/gpu/GpuFluidSolver.ts",
  ],
  testRunner: "vitest",
  reporters: ["clear-text", "html", "json"],
  thresholds: { high: 100, low: 90, break: 90 },
};
