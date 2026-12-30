// The preview and browser checks use the same project path as Pages.
import { defineConfig } from "vitest/config";
export default defineConfig({
  worker: { format: "es" },
  build: { rolldownOptions: { input: ["index.html", "gpu.html"] } },
  base: "/fluid-sim-webcam/",
  test: { exclude: ["test/gpu/**"], include: ["test/**/*.test.ts"] },
});
