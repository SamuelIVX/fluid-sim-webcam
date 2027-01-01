// Only the expanded disclosure owns samples and a refresh timer.
import { download } from "./download";
import { Metrics } from "./performance";

export interface Workload {
  backend: "CPU" | "WebGL2";
  mode: string;
  grid: number;
  precision: string;
  capabilities: string;
  storageBytes: number | null;
  sweeps?: number;
  agents?: number;
}

const format = (value: number | null | undefined, unit: string) =>
  value == null ? "Unavailable" : `${Number(value.toFixed(2))} ${unit}`.trim();

export function performancePanel(workload: () => Workload) {
  const panel = document.querySelector<HTMLDetailsElement>("#performance");
  if (!panel) throw new Error("Missing performance disclosure");
  panel.insertAdjacentHTML(
    "beforeend",
    `
 <strong></strong>
 <svg aria-hidden="true" viewBox="0 0 300 64" preserveAspectRatio="none"><polyline fill="none" stroke="currentColor" stroke-width="1.5" vector-effect="non-scaling-stroke"/></svg>
 <p>Browser frame intervals, oldest to newest. Includes scheduling and does not measure GPU completion.</p>
 <dl></dl>
 <p>Tracking times are medians. Capture starts at the video callback. The summary contains only aggregate timings and workload settings.</p>
 <div class="controls"><button type="button" id="reset-performance">Reset stats</button><button type="button" id="save-performance">Save summary</button></div>
 <p role="status"></p>`,
  );
  const graph = panel.querySelector("polyline");
  const title = panel.querySelector("strong");
  const list = panel.querySelector("dl");
  const status = panel.querySelector('[role="status"]');
  if (!graph || !title || !list || !status)
    throw new Error("Missing performance fields");
  const cells = new Map<string, HTMLElement>();
  function row(label: string, value: string) {
    let cell = cells.get(label);
    if (!cell) {
      const term = document.createElement("dt");
      term.textContent = label;
      cell = document.createElement("dd");
      cells.set(label, cell);
      list?.append(term, cell);
    }
    if (cell.textContent !== value) cell.textContent = value;
  }
  let current: Metrics | undefined;
  let timer: number | undefined;
  const refresh = () => {
    if (!current) return;
    const w = workload(),
      s = current.summary(),
      history = current.history();
    title.textContent = `${format(s.fps, "FPS")} · ${s.frameIntervals}/300 intervals`;
    const max = Math.max(1, ...history);
    const spacing = 300 / Math.max(1, history.length - 1);
    graph.setAttribute(
      "points",
      history
        .map((ms, i) => `${spacing * i},${63 - (62 * ms) / max}`)
        .join(" "),
    );
    row(
      "Range",
      history.length
        ? `${format(Math.min(...history), "")}–${format(Math.max(...history), "ms")}`
        : "Unavailable",
    );
    row("Median", format(s.intervalMs?.median, "ms"));
    row("P95", format(s.intervalMs?.p95, "ms"));
    row("P99", format(s.intervalMs?.p99, "ms"));
    row("Simulation", format(s.ticksPerSecond, "ticks/s"));
    row("Dropped ticks", format(s.droppedTicks, ""));
    row(
      "Workload",
      `${w.backend} · ${w.mode} · ${w.grid}²` +
        (w.sweeps
          ? ` · ${w.sweeps} sweeps`
          : w.agents
            ? ` · ${w.agents.toLocaleString()} agents`
            : ""),
    );
    row("Precision", w.precision);
    row("Support", w.capabilities);
    row(
      "Est. storage",
      format(w.storageBytes === null ? null : w.storageBytes / 2 ** 20, "MiB"),
    );
    row("Inference", format(s.inferenceMs, "ms"));
    row("Tracking", format(s.resultsPerSecond, "results/s"));
    row("Capture to submission", format(s.captureToSubmissionMs, "ms"));
  };
  const reset = () => {
    if (!panel.open) return;
    current = new Metrics(performance.now());
    refresh();
  };
  panel.ontoggle = () => {
    clearInterval(timer);
    current = undefined;
    if (panel.open) {
      reset();
      timer = window.setInterval(refresh, 250);
    }
  };
  panel.querySelector("#reset-performance")?.addEventListener("click", reset);
  panel.querySelector("#save-performance")?.addEventListener("click", () => {
    if (!current) return;
    try {
      download(
        JSON.stringify(
          {
            version: 1,
            scope:
              "Live browser frame intervals including scheduling, latest 300 samples per series. Tracking medians in ms from worker duration and video callback to display submission.",
            workload: workload(),
            ...current.summary(),
          },
          null,
          2,
        ),
        "performance.json",
      );
      status.textContent = "";
    } catch {
      status.textContent = "Could not save performance summary. Try again.";
    }
  });
  return {
    get current() {
      return panel.open && !document.hidden ? current : undefined;
    },
    reset,
  };
}
