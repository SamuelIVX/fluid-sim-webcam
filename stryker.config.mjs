// The shared PR runner imports these production globs to narrow the mutation run.
export default {
  mutate: ["src/**/*.ts", "!src/main.ts"],
  testRunner: "vitest",
  reporters: ["clear-text", "html", "json"],
  thresholds: { high: 100, low: 90, break: 90 },
};
