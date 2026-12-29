// The preview and browser checks use the same project path as Pages.
import { defineConfig } from "vitest/config";
export default defineConfig({
  base: "/fluid-sim-webcam/",
  test: { include: ["test/**/*.test.ts"] },
});
