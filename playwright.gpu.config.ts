// Serve fixture modules only during GPU tests. Keep them out of the Pages build.
import { defineConfig } from "@playwright/test";

const baseURL = "http://127.0.0.1:4174/fluid-sim-webcam/test/gpu/";
const hardware = process.env.GPU_HARDWARE === "1";
export default defineConfig({
  testDir: "test/gpu",
  workers: 1,
  timeout: 120000,
  use: {
    baseURL,
    channel: hardware ? "chrome" : undefined,
    launchOptions: {
      args: hardware
        ? process.platform === "darwin"
          ? ["--use-angle=metal"]
          : []
        : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  webServer: {
    command: "npm run dev -- --host 127.0.0.1 --port 4174 --strictPort",
    url: baseURL,
  },
});
