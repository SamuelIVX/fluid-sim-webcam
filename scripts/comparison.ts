// Native Node 24 TypeScript. Keep historical readers independent of this format.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import * as v from "valibot";

const text = v.pipe(v.string(), v.trim(), v.nonEmpty());
const name = v.pipe(text, v.regex(/^[a-zA-Z0-9_.-]+$/));
const integer = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const positive = v.pipe(integer, v.minValue(1));
const hash = v.pipe(v.string(), v.regex(/^[a-f0-9]{64}$/));
const metric = v.strictObject({
  kind: v.picklist(["series", "scalar"]),
  unit: v.picklist(["us", "bytes", "mae", "count", "Hz"]),
  count: positive,
  samples: v.pipe(
    v.array(v.pipe(v.number(), v.finite(), v.minValue(0))),
    v.nonEmpty(),
  ),
  digest: hash,
});
const observation = v.strictObject({
  id: name,
  mode: text,
  backend: text,
  precision: text,
  canvas: v.strictTuple([positive, positive]),
  grid: positive,
  tracking: text,
  fixture: v.union([
    v.strictObject({ seed: integer }),
    v.strictObject({ digest: hash }),
  ]),
  settings: v.pipe(
    v.record(
      name,
      v.union([text, v.boolean(), v.pipe(v.number(), v.finite())]),
    ),
    v.minEntries(1),
  ),
  memoryMethod: text,
  warmup: integer,
  metrics: v.pipe(v.record(name, metric), v.minEntries(1)),
});
const run = v.strictObject({
  version: v.literal(1),
  protocol: text,
  machine: v.strictObject({
    revision: v.pipe(text, v.regex(/^[a-f0-9]{40}$/)),
    cpu: text,
    gpu: text,
    driver: text,
    memory: text,
    os: text,
    browser: text,
  }),
  pair: positive,
  order: v.picklist([1, 2]),
  correct: v.literal(true),
  resources: v.pipe(
    v.record(name, v.strictObject({ created: integer, released: integer })),
    v.minEntries(1),
  ),
  observations: v.pipe(v.array(observation), v.nonEmpty()),
});
export type Observation = v.InferOutput<typeof observation>;
type Metric = v.InferOutput<typeof metric>;
type Run = v.InferOutput<typeof run>;
function digest(samples: number[]) {
  return createHash("sha256").update(JSON.stringify(samples)).digest("hex");
}
export function series(samples: number[]): Metric {
  return {
    kind: "series",
    unit: "us",
    count: samples.length,
    samples,
    digest: digest(samples),
  };
}
export function scalar(value: number, unit: Metric["unit"]): Metric {
  return { ...series([value]), kind: "scalar", unit };
}

export function validate(input: unknown) {
  const parsed = v.safeParse(
    v.pipe(v.array(run), v.nonEmpty()),
    Array.isArray(input) ? input : [input],
  );
  if (!parsed.success)
    throw new Error(
      parsed.issues
        .map((issue) => `${v.getDotPath(issue)}: ${issue.message}`)
        .join("; "),
    );
  const seen = new Set<string>();
  for (const r of parsed.output) {
    for (const [key, value] of Object.entries(r.resources))
      if (value.created !== value.released)
        throw new Error(`pair ${r.pair} resources.${key}: ownership imbalance`);
    for (const o of r.observations) {
      const id = `${r.pair}/${o.id}`;
      if (seen.has(id)) throw new Error(`Duplicate pair/workload ${id}`);
      seen.add(id);
      for (const [label, m] of Object.entries(o.metrics)) {
        const path = `${id}/${label}`;
        if (
          m.count !== m.samples.length ||
          (m.kind === "scalar" && m.count !== 1)
        )
          throw new Error(`${path} count mismatch`);
        if (m.kind === "series" && m.unit !== "us")
          throw new Error(`${path} series unit must be us`);
        if (
          ["us", "bytes", "count"].includes(m.unit) &&
          !m.samples.every(Number.isSafeInteger)
        )
          throw new Error(`${path} invalid integer samples`);
        if (m.digest !== digest(m.samples))
          throw new Error(`${path} digest mismatch`);
      }
    }
  }
  return parsed.output;
}

function identity(r: Run) {
  const { revision, ...machine } = r.machine;
  return { machine, protocol: r.protocol };
}
function conditions(o: Observation) {
  const { metrics, ...settings } = o;
  return {
    ...settings,
    metrics: Object.fromEntries(
      Object.entries(metrics).map(([key, { kind, unit, count }]) => [
        key,
        {
          kind,
          unit,
          count:
            o.tracking !== "off" &&
            ["inference", "submission", "result"].includes(key)
              ? undefined
              : count,
        },
      ]),
    ),
  };
}
function differences(
  a: unknown,
  b: unknown,
  path: string,
  reasons: Set<string>,
) {
  if (isDeepStrictEqual(a, b)) return;
  if (a && b && typeof a === "object" && typeof b === "object") {
    for (const key of new Set([...Object.keys(a), ...Object.keys(b)]))
      differences(
        Reflect.get(a, key),
        Reflect.get(b, key),
        `${path}.${key}`,
        reasons,
      );
  } else reasons.add(`${path}: ${JSON.stringify(a)} vs ${JSON.stringify(b)}`);
}
function summarize(o: Observation) {
  const result: Record<string, { unit: string; value: number; count: number }> =
    {};
  for (const [key, m] of Object.entries(o.metrics)) {
    const sorted = [...m.samples].sort((a, b) => a - b);
    const ranks =
      m.kind === "scalar"
        ? { value: 1 }
        : { median: 0.5, p95: 0.95, p99: 0.99 };
    for (const [rank, p] of Object.entries(ranks)) {
      result[[o.id, key, rank].join("/")] = {
        unit: m.unit,
        count: m.count,
        value: Number(sorted[Math.ceil(p * m.count) - 1]),
      };
    }
  }
  return result;
}
type Pair = {
  pair: number;
  baseline: number;
  candidate: number;
  delta: number;
  percent: number | null;
};
function classify(pairs: Pair[], threshold: number | null, complete: boolean) {
  if (!complete || pairs.length < 3)
    return {
      status: "inconclusive",
      reason: "Incomplete or non-alternating pairs",
    };
  if (pairs.some((p) => p.baseline === 0))
    return { status: "inconclusive", reason: "Zero baseline" };
  if (threshold === null) return { status: "descriptive" };
  const values = pairs.map((p) => p.baseline);
  const range = Math.max(...values) - Math.min(...values);
  if (pairs.every((p) => p.delta === 0)) return { status: "no-regression" };
  if (pairs.some((p) => p.delta > 0) && pairs.some((p) => p.delta < 0))
    return { status: "inconclusive", reason: "Conflicting directions" };
  if (pairs.some((p) => Math.abs(p.delta) <= range))
    return { status: "inconclusive", reason: "Change within baseline range" };
  const flag = pairs.every((p) => 100 * p.delta > threshold * p.baseline);
  return { status: flag ? "regression" : "no-regression" };
}
type ReportMetric = { unit: string; status: string; pairs: Pair[] };
export function compareEvidence(baseline: unknown, candidate: unknown) {
  const a = validate(baseline),
    b = validate(candidate);
  const reasons = new Set<string>();
  const expected = identity(a[0] as Run);
  const workloads = new Map<string, ReturnType<typeof conditions>>();
  function index(runs: Run[]) {
    const entries = new Map<
      string,
      { order: number; values: ReturnType<typeof summarize> }
    >();
    for (const r of runs) {
      differences(expected, identity(r), "run", reasons);
      if (r.machine.revision !== runs[0]?.machine.revision)
        reasons.add("Mixed revisions within a build");
      for (const o of r.observations) {
        const config = conditions(o);
        if (!workloads.has(o.id)) workloads.set(o.id, config);
        differences(workloads.get(o.id), config, o.id, reasons);
        entries.set(`${r.pair}/${o.id}`, {
          order: r.order,
          values: summarize(o),
        });
      }
    }
    return entries;
  }
  const left = index(a),
    right = index(b);
  const numbers = [...new Set([...a, ...b].map((r) => r.pair))].sort(
    (x, y) => x - y,
  );
  const metrics: Record<string, ReportMetric> = {};
  const matched = numbers.filter((n) =>
    [...workloads.keys()].every(
      (id) => left.has(`${n}/${id}`) && right.has(`${n}/${id}`),
    ),
  );
  const describe = (records: Run[], values: typeof left) => ({
    records: records.map(({ observations, ...metadata }) => ({
      ...metadata,
      workloads: observations.map(conditions),
    })),
    results: Object.fromEntries(values),
  });
  const runs = { baseline: describe(a, left), candidate: describe(b, right) };
  for (const id of workloads.keys()) {
    if (
      ![left, right].every((map) => numbers.some((n) => map.has(`${n}/${id}`)))
    )
      reasons.add(`Missing workload ${id}`);
  }
  if (reasons.size)
    return {
      status: "incompatible",
      reasons: [...reasons],
      pairCount: matched.length,
      runs,
      metrics,
    };
  const notes = new Set<string>();
  for (const id of workloads.keys()) {
    let previousOrder: number | undefined;
    let complete = true;
    if (numbers.some((n, i) => i > 0 && n !== Number(numbers[i - 1]) + 1)) {
      notes.add("Missing pair number");
      complete = false;
    }
    const grouped = new Map<string, ReportMetric>();
    for (const n of numbers) {
      const x = left.get(`${n}/${id}`),
        y = right.get(`${n}/${id}`);
      if (!grouped.size) {
        for (const [key, m] of Object.entries(x?.values ?? y?.values ?? {}))
          grouped.set(key, { unit: m.unit, status: "inconclusive", pairs: [] });
      }
      if (!x || !y) {
        complete = false;
        notes.add(`${id} missing pair ${n}`);
        continue;
      }

      if (x.order === y.order || x.order === previousOrder) {
        complete = false;
        notes.add(`${id} requires alternating order`);
      }
      previousOrder = x.order;
      for (const [key, m] of Object.entries(x.values)) {
        const value = y.values[key]?.value;
        if (value === undefined) throw new Error(`Missing metric ${key}`);
        const delta = value - m.value;
        grouped.get(key)?.pairs.push({
          pair: n,
          baseline: m.value,
          candidate: value,
          delta,
          percent: m.value ? (100 * delta) / m.value : null,
        });
      }
    }
    for (const [key, metric] of grouped) {
      const threshold =
        metric.unit !== "us" || key.endsWith("/p99")
          ? null
          : key.endsWith("/p95")
            ? 15
            : 10;
      const decision = classify(metric.pairs, threshold, complete);
      metrics[key] = { ...metric, ...decision };
      if (decision.reason && threshold !== null)
        notes.add(`${key}: ${decision.reason}`);
    }
  }
  if (matched.length < 3) notes.add("Fewer than three complete pairs");
  const times = Object.entries(metrics)
    .filter(([key, m]) => m.unit === "us" && !key.endsWith("/p99"))
    .map(([, m]) => m.status);
  const status = times.includes("regression")
    ? "regression"
    : !times.length || times.includes("inconclusive")
      ? "inconclusive"
      : "no-regression";
  return {
    status,
    reasons: [...notes],
    pairCount: matched.length,
    runs,
    metrics,
  };
}
