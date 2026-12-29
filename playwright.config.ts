// Exercise the built artifact using isolated Chromium software rendering.
import { defineConfig } from "@playwright/test";

const url = "http://127.0.0.1:4173/fluid-sim-webcam/";
export default defineConfig({
  testDir: "test/browser",
  workers: 1,
  use: {
    baseURL: url,
    launchOptions: {
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
  },
  webServer: {
    command: "npm run preview -- --host 127.0.0.1 --strictPort",
    url,
  },
});
