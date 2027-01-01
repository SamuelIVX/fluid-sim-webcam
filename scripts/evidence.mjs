// Run only on the machine being reported. The hardware suites are opt-in.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { cpus, platform, release, totalmem } from "node:os";
import { chromium } from "playwright";
import { createServer } from "vite";

const directory = process.env.EVIDENCE_DIR || "reports/evidence";
await mkdir(directory, { recursive: true });
/** @param {string} name @param {string | Uint8Array} data */
const save = (name, data) => writeFile(`${directory}/${name}`, data);
/** @param {string} name @param {unknown} value */
const json = (name, value) => save(name, `${JSON.stringify(value, null, 2)}\n`);
/** @param {string | Uint8Array} data */
const sha = (data) => createHash("sha256").update(data).digest("hex");
if (execFileSync("git", ["status", "--porcelain"], { encoding: "utf8" }).trim())
  throw new Error("Incomplete revision. Run from a clean checkout.");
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
    cpu: cpus()[0]?.model ?? "",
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
  /** @param {import('../src/evidence/perfHarness').Machine} machine
   * @param {import('../src/evidence/perfHarness').Source} source
   * @param {string} digest */
  async function requireIdentity(machine, source, digest) {
    const valid = await page.evaluate(
      async ({ machine, source, digest }) => {
        const { identified } = await import(
          "/fluid-sim-webcam/src/evidence/perfHarness.ts"
        );
        return identified(machine, source, digest);
      },
      { machine, source, digest },
    );
    if (!valid)
      throw new Error(
        `Incomplete evidence environment for ${source.reference}`,
      );
  }
  switch (process.argv[2]) {
    case "hardware": {
      const capabilities = await page.evaluate(async () =>
        (await import("/fluid-sim-webcam/test/gpu/hardware.ts")).capabilities(),
      );
      machine.gpu = capabilities.gpu;
      if (
        !machine.driver ||
        /swiftshader|llvmpipe|masked|unknown/i.test(machine.gpu)
      )
        throw new Error("Hardware identity unavailable");
      const fluid = await page.evaluate(async () =>
        (await import("/fluid-sim-webcam/test/gpu/fixtures.ts")).budget(),
      );
      if (fluid.renderer !== machine.gpu) throw new Error("Renderer mismatch");
      const swarm = capabilities.blend
        ? await page.evaluate(async () =>
            (await import("/fluid-sim-webcam/test/gpu/physarum.ts")).budget(),
          )
        : null;
      const chemistry = [];
      for (const n of [256, 512])
        for (const active of [false, true]) {
          console.log("Inspecting", n, active);
          chemistry.push(
            await page.evaluate(
              async ({ n, active }) =>
                (
                  await import("/fluid-sim-webcam/test/gpu/hardware.ts")
                ).chemistryInspectionCost(n, active),
              { n, active },
            ),
          );
        }
      const recovery = await page.evaluate(async () =>
        (
          await import("/fluid-sim-webcam/test/gpu/trackingBenchmark.ts")
        ).workerRecoveryStudy(),
      );
      await json("hardware.json", {
        machine,
        capabilities,
        fluid,
        swarm,
        chemistry,
        recovery,
      });
      console.log(machine, fluid.median, swarm?.median, recovery);
      break;
    }
    case "sweep": {
      const { csv, table, ...raw } = await page.evaluate(
        async (machine) =>
          (await import("/fluid-sim-webcam/test/gpu/evidence.ts")).sweep(
            machine,
          ),
        machine,
      );
      await save("sweep.csv", csv);
      await json("sweep.json", raw);
      console.table(table);
      console.log(raw.machine, raw.displayStats);
      break;
    }
    case "tracking": {
      if (!process.env.HAND_FIXTURE) throw new Error("Set HAND_FIXTURE");
      const data = await readFile(process.env.HAND_FIXTURE);
      const digest = sha(data);
      if (
        digest !==
        "4b5134daa4cb60465535239535f9f74c2842aba3aa5fd30bf04ef5678f93d87f"
      )
        throw new Error("Tracking fixture mismatch");
      const runs = [];
      for (const mode of /** @type {const} */ (["off", "worker", "main"])) {
        const result = await page.evaluate(
          async ({ source, mode }) =>
            (
              await import("/fluid-sim-webcam/test/gpu/trackingBenchmark.ts")
            ).compare(source, mode),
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
      const tracking = {
        machine: { ...machine, gpu: runs[0]?.renderer },
        source: {
          kind: "fixed",
          reference: "right_hands.jpg",
          version: 1,
          digest,
        },
        runs,
      };
      if (!runs.every((run) => run.renderer === tracking.machine.gpu))
        throw new Error("Inconsistent tracking renderers");
      await requireIdentity(tracking.machine, tracking.source, digest);
      await json("tracking.json", tracking);
      break;
    }
    case "fixture": {
      const text = await page.evaluate(async () =>
        (await import("/fluid-sim-webcam/test/gpu/evidenceArt.ts")).design(),
      );
      await save(
        "motion.json",
        execFileSync(
          "node_modules/.bin/biome",
          ["format", "--stdin-file-path=motion.json"],
          { input: JSON.stringify(JSON.parse(text), null, 2) },
        ),
      );
      break;
    }
    case "vp9":
    case "art": {
      const motion = await readFile("docs/evidence/motion.json", "utf8");
      const digest = sha(motion);
      if (
        digest !==
        "df9eecb441062afa8dfcec86211eee75e4b81c82b6dc8b2304f8c1a0fcfeec6e"
      )
        throw new Error("Motion fixture mismatch");
      const gpu = await page.evaluate(() => {
        const gl = document.createElement("canvas").getContext("webgl2");
        const debug = gl?.getExtension("WEBGL_debug_renderer_info");
        return debug && gl
          ? String(gl.getParameter(debug.UNMASKED_RENDERER_WEBGL))
          : "masked";
      });
      const identity = {
        machine: { ...machine, gpu },
        source: {
          kind: "fixed",
          version: 1,
          reference: "motion.json",
          digest,
        },
      };
      await requireIdentity(identity.machine, identity.source, digest);
      const cdp = await browser.newBrowserCDPSession();
      const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
      const pids = processInfo.map((p) => p.id).join(",");
      let peakKiB = 0;
      /** @type {unknown} */
      let samplingError;
      const timer = setInterval(() => {
        try {
          const rss = execFileSync("ps", ["-o", "rss=", "-p", pids], {
            encoding: "utf8",
          });
          peakKiB = Math.max(
            peakKiB,
            rss
              .trim()
              .split(/\s+/)
              .reduce((total, v) => total + Number(v), 0),
          );
        } catch (error) {
          samplingError = error;
          clearInterval(timer);
        }
      }, 200);
      try {
        if (process.argv[2] === "vp9") {
          const variant = process.argv[3];
          if (
            variant !== "baseline" &&
            variant !== "quality" &&
            variant !== "batch"
          )
            throw new Error("Choose baseline, quality or batch");
          const result = await page.evaluate(
            async ({ motion, variant }) =>
              (
                await import("/fluid-sim-webcam/test/gpu/exportStudy.ts")
              ).exportStudy(motion, variant),
            { motion, variant },
          );
          clearInterval(timer);
          if (
            !result.sheet ||
            samplingError ||
            !Number.isFinite(peakKiB) ||
            peakKiB <= 0
          )
            throw new Error("Incomplete VP9 measurement");
          const { sheet, ...report } = result;
          const cancellations = [];
          for (const cancel of /** @type {const} */ (["encode", "write"])) {
            const check = await page.evaluate(
              async ({ motion, variant, cancel }) =>
                (
                  await import("/fluid-sim-webcam/test/gpu/exportStudy.ts")
                ).exportStudy(motion, variant, cancel),
              { motion, variant, cancel },
            );
            if (check.cancel !== cancel)
              throw new Error("Missing cancellation");
            cancellations.push(check);
          }
          await save(
            `${variant}.png`,
            Buffer.from(sheet.split(",")[1] ?? "", "base64"),
          );
          await json(`${variant}.json`, {
            ...identity,
            peakKiB,
            ...report,
            cancellations,
          });
          console.log(variant, report.renderMs, report.bytes, peakKiB);
          break;
        }
        const { url, sheet, ...report } = await page.evaluate(
          async (text) =>
            (await import("/fluid-sim-webcam/test/gpu/evidenceArt.ts")).art(
              text,
            ),
          motion,
        );
        clearInterval(timer);
        if (samplingError || !Number.isFinite(peakKiB) || peakKiB <= 0)
          throw new Error("Incomplete Chrome memory measurement", {
            cause: samplingError,
          });
        for (const [name, data] of /** @type {const} */ ([
          ["fields.png", sheet],
          ["replay.webm", url],
        ])) {
          const bytes = Buffer.from(data.split(",")[1] ?? "", "base64");
          if (!bytes.length) throw new Error("Incomplete export");
          await save(name, bytes);
        }
        await json("art.json", {
          ...identity,
          peakKiB,
          ...report,
        });
        console.log(
          report.fields,
          report.residuals,
          report.renderMs,
          report.duration,
          peakKiB,
        );
      } finally {
        clearInterval(timer);
      }
      break;
    }
    default:
      throw new Error("Choose hardware, sweep, tracking, fixture, vp9 or art");
  }
} finally {
  await browser?.close();
  await server.close();
}
