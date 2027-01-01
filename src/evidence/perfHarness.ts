// Time completed ticks, including synchronization but excluding diagnostic snapshots.
import { stats } from "../app/performance";
import {
  benchmarkInput,
  type EventInput,
  grids,
  inputSource,
  type Pattern,
  patterns,
} from "./benchmarkInput";

export type Source = {
  kind: string;
  version: number;
  seed?: number;
  reference?: string;
  digest?: string;
};
export interface Machine {
  revision: string;
  cpu: string;
  gpu: string;
  memory: string;
  os: string;
  driver: string;
  browser: string;
}
// Reject masked adapters and known software renderers in physical GPU reports.
export function eligibleRenderer(renderer: string) {
  return (
    !!renderer.trim() &&
    !/masked|unknown|swiftshader|llvmpipe|microsoft basic render driver|\bwarp\b|unavailable|^webgl/i.test(
      renderer,
    )
  );
}
export function identified(
  machine: Machine,
  source: Source,
  actualDigest?: string,
) {
  if (
    ![
      machine.revision,
      machine.cpu,
      machine.gpu,
      machine.memory,
      machine.os,
      machine.driver,
      machine.browser,
      source.kind,
    ].every((v) => v?.trim()) ||
    !Number.isSafeInteger(source.version) ||
    source.version < 1
  )
    return false;
  if (!eligibleRenderer(machine.gpu)) return false;
  if (source.kind === "fixed")
    return Boolean(
      source.reference?.trim() &&
        source.digest &&
        /^[a-f0-9]{64}$/.test(source.digest) &&
        source.digest === actualDigest,
    );
  return (
    patterns.some((kind) => source.kind === kind) &&
    Number.isSafeInteger(source.seed)
  );
}

export { stats };
export interface Runner {
  precision: string;
  step(input: EventInput): void | Promise<void>;
  verify?(): void;
  dispose(): void;
}
export type Backend = "cpu" | "gpu" | "display";
export async function measure(
  runner: Runner,
  events: EventInput[],
  clock = () => performance.now(),
) {
  const times: number[] = [];
  try {
    for (const event of events) {
      const start = clock();
      const pending = runner.step(event);
      if (pending) await pending;
      if (!event.warmup) times.push(clock() - start);
    }
    runner.verify?.();
    return { precision: runner.precision, times };
  } finally {
    runner.dispose();
  }
}
export type Measurement = Awaited<ReturnType<typeof measure>>;
export function compare(
  cpu: Measurement,
  gpu: Measurement,
  qualified: boolean,
) {
  const a = stats(cpu.times),
    b = stats(gpu.times);
  const status =
    !qualified ||
    !a ||
    !b ||
    !cpu.precision ||
    !gpu.precision ||
    cpu.times.length !== 300 ||
    gpu.times.length !== 300
      ? "incomplete"
      : a.median > 1000
        ? "below 1 fps"
        : "measured";
  return {
    cpu: a,
    gpu: b,
    status,
    speedup: status === "measured" && a && b ? a.median / b.median : null,
  };
}
export async function runPerfSweep(
  machine: Machine,
  create: (backend: Backend, n: number) => Runner,
  kind: Pattern = inputSource.kind,
) {
  const source = { ...inputSource, kind };
  const rows = [];
  for (const n of kind === inputSource.kind ? grids : [128]) {
    const events = benchmarkInput(n, kind);
    const cpu = await measure(create("cpu", n), events);
    const gpu = await measure(create("gpu", n), events);
    rows.push({
      n,
      source,
      cpu,
      gpu,
      summary: compare(cpu, gpu, identified(machine, source)),
    });
  }
  return rows;
}
export type Row = Awaited<ReturnType<typeof runPerfSweep>>[number];
export function table(rows: Row[]) {
  return rows.map(({ n, summary: { cpu, gpu, status, speedup } }) => [
    n,
    status === "below 1 fps" ? "n/a" : (cpu?.median ?? "n/a"),
    status === "below 1 fps" ? "n/a" : (cpu?.fps ?? "n/a"),
    gpu?.median ?? "n/a",
    gpu?.fps ?? "n/a",
    speedup ?? "n/a",
    status,
  ]);
}
export function csv(rows: Row[], machine: Machine) {
  const header = [
    "grid",
    "cpu_ms",
    "cpu_fps",
    "gpu_ms",
    "gpu_fps",
    "speedup",
    "status",
    "source",
    "version",
    "seed",
    "cpu_samples",
    "gpu_samples",
    "cpu_precision",
    "gpu_precision",
    "revision",
    "cpu",
    "gpu",
    "memory",
    "os",
    "driver",
    "browser",
  ];
  const values = table(rows).map((cells, i) => {
    const row = rows[i] as Row;
    return [
      ...cells,
      row.source.kind,
      row.source.version,
      row.source.seed,
      row.cpu.times.length,
      row.gpu.times.length,
      row.cpu.precision,
      row.gpu.precision,
      machine.revision,
      machine.cpu,
      machine.gpu,
      machine.memory,
      machine.os,
      machine.driver,
      machine.browser,
    ];
  });
  const lines = [header, ...values].map((row) =>
    row
      .map((value) =>
        typeof value === "string" ? `"${value.replaceAll('"', '""')}"` : value,
      )
      .join(","),
  );
  return `${lines.join("\n")}\n`;
}
export function verifyClip(
  live: number,
  size: number,
  ticks: number,
  frames: number[],
  duration: number,
) {
  if (
    !(size > live && live > 0) ||
    ticks <= 0 ||
    frames.length !== ticks ||
    !frames.every((time, i) => Math.abs(time - i / 60) < 0.001) ||
    !(Math.abs(duration - ticks / 60) < 0.001)
  )
    throw new Error("Incomplete offline replay");
}
