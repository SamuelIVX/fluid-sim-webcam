// Check file boundaries separately from any WebGL or encoder work.

import { expect, test } from "vitest";
import { palette } from "../../src/app/gradient";
import { plantDefaults } from "../../src/lsystem/pose";
import { diagnostics } from "../../src/record/diagnostics";
import { Recorder } from "../../src/record/Recorder";
import { deserialize, serialize, validated } from "../../src/record/serialize";
import { chemicalDefaults } from "../../src/sim/modes/chemistry";
import { swarmDefaults } from "../../src/sim/modes/swarm";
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

test("versionMatrix requires the highest committed mode even when returning to fluid", () => {
  const recorder = new Recorder();
  recorder.start(clip());
  for (const [index, mode, settings] of [
    [1, "fluid", params],
    [2, "grayscott", chemicalDefaults],
    [3, "physarum", swarmDefaults],
    [4, "lsystem", plantDefaults],
  ] as const) {
    const r = validated({
      ...clip(),
      schemaVersion: index,
      mode,
      params: settings,
    });
    expect(deserialize(serialize(r))).toEqual(r);
    for (const schemaVersion of [1, 2, 3, 4, 5])
      if (index !== schemaVersion)
        expect(() => validated({ ...r, schemaVersion })).toThrow(
          "schemaVersion",
        );
    recorder.mode(mode, 17, settings);
    recorder.complete();
  }
  recorder.mode("fluid", 17, params);
  recorder.complete();
  const r = validated(recorder.stop());
  expect(r.schemaVersion).toBe(4);
  expect(deserialize(serialize(r))).toEqual(r);
  expect(() => validated({ ...r, schemaVersion: 3 })).toThrow("schemaVersion");
});

test("control timestamps include the end of their tick", () => {
  const e = { ...point, tSec: 1 / 60 };
  expect(validated({ ...clip(), events: [e] }).events).toEqual([e]);
  expect(() =>
    validated({ ...clip(), events: [{ ...e, tSec: e.tSec + 1e-9 }] }),
  ).toThrow("events[0].tSec");
});

test("reject malformed recordings and invalid initial parameters", () => {
  for (const value of [null, 7]) {
    expect(() => validated({ ...clip(), params: value })).toThrow("params");
    expect(() => deserialize(JSON.stringify(value))).toThrow("recording");
  }
  expect(() => validated(clip(36001))).toThrow("36000 ticks");
  expect(() =>
    validated({
      ...clip(),
      schemaVersion: 4,
      mode: "lsystem",
      params: { ...plantDefaults, minAngle: 60, maxAngle: 30 },
    }),
  ).toThrow("minAngle");
});

test("gradientReplay requires v5 at initialization, mode entry or a committed change", () => {
  const colorScheme = palette("Ocean");
  const fluid = { ...params, colorScheme };
  for (const source of ["initial", "mode", "setting"]) {
    const rec = new Recorder();
    rec.start({ ...clip(), params: source === "initial" ? fluid : params });
    if (source === "mode") {
      rec.mode("lsystem", 0, plantDefaults);
      rec.mode("fluid", 1, fluid);
    }
    if (source === "setting") rec.change("colorScheme", colorScheme);
    rec.complete();
    rec.change("colorScheme", "fixed");
    rec.complete();
    const r = validated(rec.stop());
    expect(r.schemaVersion).toBe(5);
    expect(deserialize(serialize(r))).toEqual(r);
    for (const schemaVersion of [1, 2, 3, 4, 6])
      expect(() => validated({ ...r, schemaVersion })).toThrow("schemaVersion");
  }
  const change = {
    kind: "setting",
    tick: 0,
    tSec: 0,
    sequence: 0,
    key: "colorScheme",
    value: colorScheme,
  };
  const r = { ...clip(), schemaVersion: 5, events: [change] };
  expect(() =>
    validated({ ...r, mode: "grayscott", params: chemicalDefaults }),
  ).toThrow("events[0]");
  for (const value of [
    { ...colorScheme, name: "Ocean" },
    { ...colorScheme, kind: "x" },
    { kind: "gradient", stops: [] },
  ])
    expect(() => validated({ ...r, events: [{ ...change, value }] })).toThrow(
      "events[0]",
    );
});

test("gradient staging respects control, mode and complete tick boundaries", () => {
  const rec = new Recorder();
  const g = palette("Lava");
  expect(() => rec.change("colorScheme", g)).toThrow("Start");
  rec.start(clip());
  rec.change("colorScheme", g);
  rec.ingest(point);
  rec.change("colorScheme", g);
  rec.mode("grayscott", 0, chemicalDefaults);
  rec.complete();
  expect(validated(rec.stop()).events.map((e) => e.kind)).toEqual([
    "setting",
    "control",
    "setting",
    "mode",
  ]);
  rec.start(clip());
  rec.change("colorScheme", g);
  rec.change("colorScheme", "speed");
  rec.change("fixedColor", [0.1, 0.2, 0.3]);
  rec.complete();
  rec.change("colorScheme", g);
  const legacy = validated(rec.stop());
  expect(legacy.schemaVersion).toBe(1);
  expect(legacy.events).toMatchObject([
    { key: "colorScheme", value: "speed" },
    { key: "fixedColor", value: [0.1, 0.2, 0.3] },
  ]);
  rec.start(clip());
  rec.complete();
  expect(validated(rec.stop()).events).toEqual([]);
});
test("dense gradient edits stop at the last complete tick within the byte allowance", () => {
  const rec = new Recorder();
  rec.start(clip());
  const g = palette("Emerald");
  g.stops = Array.from({ length: 8 }, (_, i) => ({
    position: i / 7,
    rgb: fromColor(i),
  }));
  function fromColor(i: number): [number, number, number] {
    return [(i + 1) / 11, (i + 1) / 13, (i + 1) / 17];
  }
  for (let i = 0; i < 36000 && !rec.limit; i++) {
    rec.change("colorScheme", g);
    rec.complete();
  }
  expect(rec.limit).toContain("bytes");
  const saved = rec.stop();
  expect(saved?.events.length).toEqual(saved?.totalTicks);
  expect(Buffer.byteLength(JSON.stringify(saved))).toBeLessThanOrEqual(
    16 * 1024 * 1024 - 4096,
  );
});

test("v6Replay preserves gradients, positive strengths and a return to zero", () => {
  const g = palette("Ocean");
  const p = { ...params, colorScheme: g };
  const rec = new Recorder();
  for (const source of ["initial", "entry", "edit"]) {
    rec.start({
      ...clip(),
      params: { ...p, vorticityStrength: source === "initial" ? 0.25 : 0 },
    });
    if (source === "entry") {
      rec.mode("lsystem", 42, plantDefaults);
      rec.mode("fluid", 13, { ...p, vorticityStrength: 4 });
    }
    if (source === "edit") rec.change("vorticityStrength", 0.5);
    rec.complete();
    rec.change("vorticityStrength", 0);
    rec.complete();
    const r = validated(rec.stop());
    expect(r.schemaVersion).toBe(6);
    expect(r.events.at(-1)).toMatchObject({
      key: "vorticityStrength",
      value: 0,
    });
    expect(deserialize(serialize(r))).toEqual(r);
    for (const schemaVersion of [1, 2, 3, 4, 5, 7])
      expect(() => validated({ ...r, schemaVersion })).toThrow("schemaVersion");
  }
  rec.start({ ...clip(), params: { ...params, vorticityStrength: 0 } });
  rec.mode("fluid", 0, { ...params, vorticityStrength: 0 });
  rec.complete();
  const legacy = validated(rec.stop());
  expect(legacy.schemaVersion).toBe(1);
  expect(serialize(legacy)).not.toContain("vorticityStrength");
  expect(() => validated({ ...legacy, schemaVersion: 6 })).toThrow(
    "schemaVersion",
  );
});
test("v6 rejects invalid or redundant force parameters before playback", () => {
  const change = {
    kind: "setting",
    key: "vorticityStrength",
    value: 1,
    sequence: 0,
    tick: 0,
    tSec: 0,
  };
  for (const value of [
    0,
    NaN,
    Infinity,
    -1,
    0.75,
    5,
    1e40,
    null,
    "1",
    undefined,
  ]) {
    const r = {
      ...clip(),
      schemaVersion: typeof value === "number" && value > 0 ? 6 : 1,
      events: [{ ...change, value }],
    };
    expect(() => validated(r)).toThrow();
    if (value !== undefined)
      expect(() =>
        validated({
          ...r,
          events: [],
          params: { ...params, vorticityStrength: value },
        }),
      ).toThrow();
  }
  expect(() =>
    validated({
      ...clip(),
      mode: "grayscott",
      schemaVersion: 6,
      params: chemicalDefaults,
      events: [change],
    }),
  ).toThrow("vorticityStrength");
  expect(() =>
    validated({
      ...clip(),
      schemaVersion: 6,
      params: { ...params, vorticityStrength: 1 },
      events: [
        { ...change, value: 0 },
        { ...change, value: 0, sequence: 1 },
      ],
    }),
  ).toThrow("vorticityStrength");
});
