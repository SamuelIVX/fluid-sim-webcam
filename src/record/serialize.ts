// Only versioned control data crosses the file boundary. No opaque fields or camera data.

import * as v from "valibot";
import { gradientSchema } from "../app/gradient";
import { centerCount } from "../app/SplatController";
import { vorticityLevels } from "../common/params";
import { checkPlant } from "../lsystem/pose";
import { checkChemistry } from "../sim/modes/chemistry";

import { checkSwarm } from "../sim/modes/swarm";

import {
  checkFileSize,
  checkMotion,
  maxEvents,
  maxTicks,
  tickRate,
  utf8Bytes,
} from "./limits";

const scalar = v.pipe(
  v.number(),
  v.finite(),
  v.minValue(-1e6),
  v.maxValue(1e6),
);
const positive = v.pipe(scalar, v.gtValue(0));
const index = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const axis = v.pipe(index, v.minValue(1), v.maxValue(2048));
const unit = v.pipe(scalar, v.minValue(0), v.maxValue(1));
const point = v.strictObject({ x: scalar, y: scalar });
const fields = {
  solver: v.literal("jacobi"),
  visc: v.literal(0),
  diff: v.literal(0),
  iters: v.pipe(index, v.minValue(1), v.maxValue(256)),
  decay: v.pipe(unit, v.minValue(0.98)),
  vorticityStrength: v.optional(v.picklist(vorticityLevels)),
  forceGain: positive,
  radiusFrac: v.pipe(unit, v.gtValue(0)),
  maxDelta: positive,
  colorScheme: v.union([v.picklist(["fixed", "speed"]), gradientSchema]),
  fixedColor: v.strictTuple([unit, unit, unit]),
};
const parameters = v.strictObject(fields);
const chemical = v.strictObject({
  du: v.number(),
  dv: v.number(),
  feed: v.number(),
  kill: v.number(),
  radiusFrac: v.number(),
});
const agents = v.strictObject({
  count: v.number(),
  sensorAngle: v.number(),
  distance: v.number(),
  turnAngle: v.number(),
  stepSize: v.number(),
  deposit: v.number(),
  diffuse: v.number(),
  decay: v.number(),
});
const plant = v.strictObject({
  minAngle: v.number(),
  maxAngle: v.number(),
  minSpread: v.number(),
  maxSpread: v.number(),
  minDepth: v.number(),
  maxDepth: v.number(),
});
const settingsSchema = v.lazy((input) => {
  if (input && typeof input === "object") {
    if ("minAngle" in input) return plant;
    if ("count" in input) return agents;
    if ("du" in input) return chemical;
  }
  return parameters;
});
const initial = { mode: v.string(), seed: index, params: settingsSchema };
const time = {
  tick: index,
  sequence: index,
  tSec: v.pipe(v.number(), v.finite(), v.minValue(0)),
};
const event = v.variant("kind", [
  v.strictObject({ ...time, kind: v.literal("mode"), ...initial }),
  v.strictObject({
    ...time,
    kind: v.literal("setting"),
    key: v.union([
      v.keyof(parameters),
      v.keyof(chemical),
      v.keyof(agents),
      v.keyof(plant),
    ]),
    value: v.unknown(),
  }),
  v.strictObject({
    ...time,
    kind: v.literal("control"),
    active: v.boolean(),
    strokeStart: v.boolean(),
    gridPos: point,
    gridVel: point,
    landmarks: v.optional(
      v.pipe(
        v.array(v.strictObject({ x: scalar, y: scalar, z: scalar })),
        v.length(21),
      ),
    ),
  }),
]);
const schema = v.strictObject({
  schemaVersion: v.picklist([1, 2, 3, 4, 5, 6]),
  tickRate: v.literal(tickRate),
  captureFps: positive,
  liveGridN: axis,
  liveCanvas: v.strictObject({ w: axis, h: axis }),
  // WebCodecs timestamps in microseconds must remain safe integers.
  totalTicks: v.pipe(
    index,
    v.minValue(1),
    v.maxValue(Math.floor((Number.MAX_SAFE_INTEGER / 1e6) * tickRate)),
    v.maxValue(maxTicks, `Maximum ${maxTicks} ticks`),
  ),
  ...initial,
  events: v.pipe(
    v.custom<unknown[]>(Array.isArray),
    v.maxLength(maxEvents, `Maximum ${maxEvents} events`),
    v.array(event),
  ),
});
export type Parameters = v.InferOutput<typeof parameters>;
export type MotionRecording = v.InferOutput<typeof schema>;
export type MotionEvent = MotionRecording["events"][number];
export type Control = Extract<MotionEvent, { kind: "control" }>;
export type ModeParameters = MotionRecording["params"];
export type SettingKey = Extract<MotionEvent, { kind: "setting" }>["key"];
const supported = (mode: string): boolean =>
  mode === "fluid" ||
  mode === "grayscott" ||
  mode === "physarum" ||
  mode === "lsystem";

export function includesMode(
  r: Pick<MotionRecording, "mode" | "events">,
  id: string,
) {
  return (
    r.mode === id || r.events.some((e) => e.kind === "mode" && e.mode === id)
  );
}
export function recordingVersion(
  r: Pick<MotionRecording, "mode" | "params" | "events">,
) {
  const confined = (p: ModeParameters) =>
    "solver" in p && !!p.vorticityStrength;
  if (
    confined(r.params) ||
    r.events.some((e) =>
      e.kind === "mode"
        ? confined(e.params)
        : e.kind === "setting" &&
          e.key === "vorticityStrength" &&
          typeof e.value === "number" &&
          e.value > 0,
    )
  )
    return 6;
  const gradient = (p: ModeParameters) =>
    "colorScheme" in p && typeof p.colorScheme === "object";
  if (
    gradient(r.params) ||
    r.events.some((e) =>
      e.kind === "mode"
        ? gradient(e.params)
        : e.kind === "setting" &&
          e.key === "colorScheme" &&
          typeof e.value === "object",
    )
  )
    return 5;
  if (includesMode(r, "lsystem")) return 4;
  return includesMode(r, "physarum") ? 3 : includesMode(r, "grayscott") ? 2 : 1;
}
export function validateMode(mode: string, p: ModeParameters, path: string) {
  const isPlant = "minAngle" in p;
  const isSwarm = "count" in p,
    isChemical = "du" in p;
  if (
    isPlant !== (mode === "lsystem") ||
    isSwarm !== (mode === "physarum") ||
    isChemical !== (mode === "grayscott")
  )
    throw new Error(`${path}.params do not match ${mode}`);
  if (
    "vorticityStrength" in p &&
    (mode !== "fluid" || !vorticityLevels.includes(p.vorticityStrength ?? NaN))
  )
    throw new Error(`${path}.vorticityStrength`);
  if (isPlant) checkPlant(p, path);
  if (isSwarm) checkSwarm(p, path);
  if (isChemical) checkChemistry(p, path);
}
function check<T extends v.GenericSchema>(
  schema: T,
  input: unknown,
  path: string,
): v.InferOutput<T> {
  const result = v.safeParse(schema, input, { abortEarly: true });
  if (!result.success) {
    const issue = result.issues[0];
    throw new Error([path, v.getDotPath(issue), issue.message].join(" "));
  }
  return result.output;
}
export function validated(input: unknown, supports = supported) {
  const r = check(schema, input, "recording");
  if (r.schemaVersion !== recordingVersion(r))
    throw new Error("schemaVersion does not match recording modes or features");
  let previous = -1,
    sequence = -1;
  let params = r.params;
  if (!supports(r.mode)) throw new Error("Unsupported initial mode");
  function entry(mode: string, p: ModeParameters, path: string) {
    validateMode(mode, p, path);
    if ("solver" in p && p.vorticityStrength === 0)
      throw new Error(`${path}.vorticityStrength must omit zero defaults`);
  }
  entry(r.mode, r.params, "initial");
  for (const [i, e] of r.events.entries()) {
    const path = `events[${i}]`;
    if (e.tick < previous || e.tick >= r.totalTicks)
      throw new Error(`${path}.tick`);
    if (e.sequence <= sequence) throw new Error(`${path}.sequence`);
    if (e.tSec > (e.tick + 1) / r.tickRate) throw new Error(`${path}.tSec`);
    previous = e.tick;
    sequence = e.sequence;
    if (e.kind === "mode") {
      if (!supports(e.mode)) throw new Error(`${path}.mode`);
      entry(e.mode, e.params, path);
      params = e.params;
    } else if (e.kind === "setting") {
      if (
        e.key === "vorticityStrength" &&
        (!("solver" in params) ||
          typeof e.value !== "number" ||
          (e.value === 0 && !params.vorticityStrength))
      )
        throw new Error(`${path}.vorticityStrength`);
      const updated = { ...params, [e.key]: e.value };
      if ("minAngle" in params) {
        params = check(plant, updated, path);
        checkPlant(params, path);
      } else if ("count" in params) {
        params = check(agents, updated, path);
        checkSwarm(params, path);
      } else if ("du" in params) {
        params = check(chemical, updated, path);
        checkChemistry(params, path);
      } else params = check(parameters, updated, path);
    } else if (
      !e.active &&
      (e.strokeStart || e.landmarks || e.gridVel.x || e.gridVel.y)
    )
      throw new Error(`${path}.active`);
  }
  preflight(r, r.liveGridN);
  return r;
}
export function preflight(r: MotionRecording, n: number, iters?: number) {
  let { mode, params } = r;
  let last: Control | undefined;
  function settings(path: string) {
    if ("iters" in params && iters !== undefined && iters < params.iters)
      throw new Error(`${path}.iters cannot be reduced`);
    if ("radiusFrac" in params && !Math.fround(params.radiusFrac * n))
      throw new Error(`${path}.radiusFrac`);
  }
  settings("params");
  // Replay applies all edits for a tick before converting its controls.
  const ordered = Array.from(r.events.entries()).sort(
    ([, a], [, b]) =>
      a.tick - b.tick ||
      Number(a.kind === "control") - Number(b.kind === "control"),
  );
  for (const [i, e] of ordered) {
    const path = `events[${i}]`;
    if (e.kind === "mode") {
      mode = e.mode;
      params = e.params;
      last = undefined;
      settings(path);
    } else if (e.kind === "setting") {
      params = { ...params, [e.key]: e.value };
      settings(path);
    } else {
      if (
        mode === "fluid" &&
        "radiusFrac" in params &&
        e.active &&
        last &&
        !e.strokeStart
      ) {
        const scale = n / r.liveGridN;
        const d = Math.hypot(
          e.gridPos.x * scale - last.gridPos.x * scale,
          e.gridPos.y * scale - last.gridPos.y * scale,
        );
        try {
          centerCount(d, params.radiusFrac * n);
        } catch {
          throw new Error(`${path} exceeds 512 centers`);
        }
      }
      last = e.active ? e : undefined;
    }
  }
}
export function serialize(recording: MotionRecording, supports = supported) {
  return checkMotion(JSON.stringify(validated(recording, supports)));
}
const envelope = v.strictObject({
  revision: v.string(),
  device: v.strictObject({
    browser: v.optional(v.string()),
    gpu: v.optional(v.string()),
  }),
  recording: v.unknown(),
});
export function deserialize(json: string, supports = supported) {
  checkFileSize(utf8Bytes(json));
  const data: unknown = JSON.parse(json);
  const input =
    data && typeof data === "object" && "recording" in data
      ? check(envelope, data, "diagnostics").recording
      : data;
  const recording = validated(input, supports);
  // Compact number encodings can expand when written back as JSON.
  checkMotion(JSON.stringify(recording));
  return recording;
}
export async function readMotion(
  file: Pick<File, "size" | "text">,
  supports = supported,
) {
  checkFileSize(file.size);
  return deserialize(await file.text(), supports);
}
