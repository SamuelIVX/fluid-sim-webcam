// The preview and browser checks use the same project path as Pages.
import { defineConfig } from "vitest/config";
export default defineConfig({
  define: {
    "import.meta.env.REVISION": JSON.stringify(
      process.env.GITHUB_SHA ?? "local",
    ),
  },
  worker: { format: "es" },
  build: { rolldownOptions: { input: ["index.html", "gpu.html"] } },
  base: "/fluid-sim-webcam/",
  test: { exclude: ["test/gpu/**"], include: ["test/**/*.test.ts"] },
});
