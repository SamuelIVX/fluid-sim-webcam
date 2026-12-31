// Run only on the machine being reported. The hardware suites are opt-in.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { cpus, platform, release, totalmem } from "node:os";
import { chromium } from "playwright";
import { createServer } from "vite";

const directory = process.env.EVIDENCE_DIR || "reports/evidence";
await mkdir(directory, { recursive: true });
const save = (name, data) => writeFile(`${directory}/${name}`, data);
const json = (name, value) => save(name, `${JSON.stringify(value, null, 2)}\n`);
const sha = (data) => createHash("sha256").update(data).digest("hex");
const revision = execFileSync("git", ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
const mac = platform() === "darwin";
const server = await createServer({
  server: {
    host: "127.0.0.1",
    port: 4187,
    strictPort: true,
    hmr: false,
    watch: null,
  },
});
await server.listen();
let browser;
try {
  browser = await chromium.launch({
    channel: "chrome",
    args: mac ? ["--use-angle=metal"] : [],
  });
  const machine = {
    revision,
    cpu: cpus()[0].model,
    gpu: "",
    memory: `${totalmem() / 2 ** 30} GiB`,
    os: mac
      ? execFileSync("sw_vers", ["-productVersion"], { encoding: "utf8" })
          .trim()
          .replace(/^/, "macOS ")
      : `${platform()} ${release()}`,
    driver:
      process.env.GPU_DRIVER ||
      (mac
        ? "System Metal " +
          execFileSync("sw_vers", ["-buildVersion"], {
            encoding: "utf8",
          }).trim()
        : ""),
    browser: `Chrome ${browser.version()}`,
  };
  const page = await browser.newPage();
  page.on("console", (event) => {
    if (event.type() === "info") console.log(event.text());
  });
  page.on("pageerror", (error) => console.error(error));
  await page.goto("http://127.0.0.1:4187/fluid-sim-webcam/test/gpu/");
  switch (process.argv[2]) {
    case "sweep": {
      const { csv, table, ...raw } = await page.evaluate(
        async (machine) => (await import("./evidence.ts")).sweep(machine),
        machine,
      );
      await save("sweep.csv", csv);
      await json("sweep.json", raw);
      console.table(table);
      console.log(raw.machine, raw.displayStats);
      break;
    }
    case "tracking": {
      const data = await readFile(process.env.HAND_FIXTURE);
      const digest = sha(data);
      if (
        digest !==
        "4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f"
      )
        throw new Error("Tracking fixture mismatch");
      const runs = [];
      for (const mode of ["off", "worker", "main"]) {
        const result = await page.evaluate(
          async ({ source, mode }) =>
            (await import("./trackingBenchmark.ts")).compare(source, mode),
          { source: `data:image/jpeg;base64,${data.toString("base64")}`, mode },
        );
        if (
          result.frames !== 300 ||
          (mode !== "off" &&
            (!result.two || !result.submitMs || !result.inferenceMs))
        )
          throw new Error("Incomplete tracking run");
        runs.push(result);
        console.log(mode, result.intervalMs, result.tickHz);
      }
      await json("tracking.json", {
        machine: { ...machine, gpu: runs[0].renderer },
        source: {
          kind: "fixed",
          reference: "right_hands.jpg",
          version: 1,
          digest,
        },
        runs,
      });
      break;
    }
    default:
      throw new Error("Choose sweep or tracking");
  }
} finally {
  await browser?.close();
  await server.close();
}
