// Check file boundaries separately from any WebGL or encoder work.
import { expect, test } from "vitest";
import { diagnostics } from "../../src/record/diagnostics";
import { Recorder } from "../../src/record/Recorder";
import { deserialize, serialize, validated } from "../../src/record/serialize";
import { clip, params, point } from "./fixture";

const pose = Array.from({ length: 21 }, (_, x) => ({ x, y: 12, z: -x - 1 }));
const supports = (s: string) => ["fluid", "second"].includes(s);
test("roundTripSession commits only complete ticks, preserving idle time and settings", () => {
  const recorder = new Recorder();
  expect(recorder.active).toBe(false);
  expect(() => recorder.ingest(point)).toThrow("Start recording first");
  recorder.start(clip());
  expect(recorder.active).toBe(true);
  recorder.change("decay", 1);
  const { tick, sequence, kind, ...sample } = point;
  recorder.ingest({ ...sample, landmarks: pose });
  recorder.complete();
  recorder.mode("second", 42, params);
  recorder.complete();
  recorder.interrupt();
  recorder.interrupt();
  recorder.complete();
  recorder.complete();
  recorder.change("decay", 0.98);
  const saved = recorder.stop();
  expect(saved).toBeDefined();
  if (!saved) return;
  expect(saved.totalTicks).toBe(4);
  expect(saved.events).toEqual([
    { kind: "setting", key: "decay", value: 1, sequence, tick, tSec: 0 },
    { ...point, sequence: 1, landmarks: pose },
    {
      kind: "mode",
      mode: "second",
      seed: 42,
      params,
      tick: 1,
      sequence: 2,
      tSec: 1 / 60,
    },
    {
      kind: "control",
      tick: 2,
      sequence: 3,
      tSec: 2 / 60,
      active: false,
      strokeStart: false,
      gridPos: { x: 0, y: 0 },
      gridVel: { x: 0, y: 0 },
    },
  ]);
  expect(deserialize(serialize(saved, supports), supports)).toEqual(saved);
  expect(() => serialize(saved)).toThrow("events[2].mode");
  expect(recorder.stop()).toBeUndefined();
  recorder.start(clip());
  recorder.complete();
  recorder.start(clip());
  expect(recorder.stop()).toBeUndefined();
});
test("diagnosticDownload includes only explicit metadata and the validated recording", () => {
  const device = { browser: "Chrome", camera: "private" };
  const file = diagnostics(clip(), "123", device);
  expect(JSON.parse(JSON.stringify(file))).toEqual({
    recording: clip(),
    device: { browser: "Chrome" },
    revision: "123",
  });
  expect(validated(file.recording)).toEqual(clip());
  expect(diagnostics(clip(), "abc", { gpu: "M4" }).device.gpu).toBe("M4");
});
test("rejectRecording checks field paths before rendering", () => {
  const bad = (patch: object, field: string) =>
    expect(() => validated({ ...clip(), ...patch })).toThrow(field);
  for (const [key, value] of Object.entries({
    schemaVersion: 2,
    tickRate: 30,
    fixedDt: 1 / 60,
    totalTicks: 0,
    liveGridN: 2049,
    seed: -1,
    captureFps: 0,
    mode: "other",
    liveCanvas: { w: 0, h: 1 },
  }))
    bad({ [key]: value }, key);
  for (const [key, value] of Object.entries({
    iters: 0,
    visc: -1,
    diff: 1,
    solver: "gs",
    radiusFrac: 0,
    decay: 0.97,
    maxDelta: 0,
    forceGain: -1,
    fixedColor: [1, 0, 2],
    colorScheme: "unknown",
  }))
    bad({ params: { ...params, [key]: value } }, key);
  for (const [key, value] of Object.entries({
    tick: 3,
    sequence: 0.5,
    tSec: 0.02,
    active: false,
    gridPos: { x: Infinity, y: 0 },
    landmarks: pose.slice(1),
  }))
    bad({ events: [{ ...point, [key]: value }] }, key);
  bad({ events: [point, point] }, "events[1].sequence");
  bad(
    {
      events: [
        { ...point, tick: 1 },
        { ...point, sequence: 1 },
      ],
    },
    "events[1].tick",
  );
  bad(
    {
      events: [
        { ...point, active: false, strokeStart: false, landmarks: pose },
      ],
    },
    "active",
  );
  bad(
    {
      events: [
        {
          ...point,
          active: false,
          strokeStart: false,
          gridVel: { x: 0, y: 1 },
        },
      ],
    },
    "active",
  );
  bad(
    {
      events: [
        {
          ...point,
          active: false,
          strokeStart: false,
          gridVel: { x: 1, y: 0 },
        },
      ],
    },
    "active",
  );
  bad({ params: { ...params, radiusFrac: 1e-100 } }, "radiusFrac");
  bad(
    {
      events: [
        {
          kind: "setting",
          tick: 0,
          sequence: 0,
          tSec: 0,
          key: "decay",
          value: 0.5,
        },
      ],
    },
    "events[0]",
  );
  expect(() => deserialize("bad")).toThrow();
});
