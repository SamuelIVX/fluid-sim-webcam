// Check limits before file reads, event traversal and replay allocation.
import { expect, test, vi } from "vitest";
import { diagnostics } from "../../src/record/diagnostics";
import {
  checkFileSize,
  checkMotion,
  maxEvents,
  maxFileBytes,
  maxMotionBytes,
  maxTicks,
  tickRate,
  utf8Bytes,
} from "../../src/record/limits";
import { Recorder } from "../../src/record/Recorder";
import {
  deserialize,
  readMotion,
  serialize,
  validated,
} from "../../src/record/serialize";
import { clip } from "./fixture";

test("importBoundaries rejects oversized and empty files without a read", async () => {
  expect([maxFileBytes, maxMotionBytes, maxEvents, maxTicks, tickRate]).toEqual(
    [16777216, 16773120, 60000, 36000, 60],
  );
  const text = vi.fn(async () => serialize(clip()));
  await expect(readMotion({ size: maxFileBytes + 1, text })).rejects.toThrow(
    "16 MiB",
  );
  await expect(readMotion({ size: 0, text })).rejects.toThrow(
    "Empty motion file",
  );
  expect(text).not.toHaveBeenCalled();
  for (const size of [1, maxFileBytes - 1, maxFileBytes]) {
    await expect(readMotion({ size, text })).resolves.toEqual(clip());
  }
  expect(text).toHaveBeenCalledTimes(3);
  expect(utf8Bytes("a測🖐")).toBe(8);
  expect(() => checkFileSize(maxFileBytes + 1)).toThrow();
});

test("compact UTF-8 includes escapes and the diagnostics reserve", () => {
  const json = "é".repeat(maxMotionBytes / 2);
  expect(checkMotion(json)).toBe(json);
  expect(checkMotion(`${json.slice(1)}a`).length).toBe(json.length);
  expect(() => checkMotion(`${json}a`)).toThrow("16773120");
  const file = diagnostics(clip(), "測試", { gpu: "M4", browser: '"browser"' });
  expect(deserialize(JSON.stringify(file))).toEqual(clip());
  for (const patch of [
    { revision: 1 },
    { device: { browser: 2 } },
    { device: { gpu: 3 } },
    { device: { camera: "video" } },
    { extra: true },
  ]) {
    expect(() => deserialize(JSON.stringify({ ...file, ...patch }))).toThrow(
      "diagnostics",
    );
  }
  expect(() =>
    deserialize(JSON.stringify({ ...file, recording: null })),
  ).toThrow("recording");
});

test("importBoundaries checks declared duration and counts before deep validation", () => {
  const read = vi.fn();
  const events = new Array(maxEvents + 1);
  Object.defineProperty(events, "0", { get: read });
  expect(() => validated({ ...clip(), events })).toThrow("60000 events");
  for (const totalTicks of [maxTicks + 1, Number.MAX_SAFE_INTEGER, 1.5]) {
    expect(() =>
      validated({ ...clip(totalTicks), events: eventsWithSpy() }),
    ).toThrow("totalTicks");
  }
  function eventsWithSpy() {
    return Object.defineProperty([{}], "0", { get: read });
  }
  expect(read).not.toHaveBeenCalled();
  expect(() => validated({ ...clip(), events: {} })).toThrow("events");
  for (const ticks of [maxTicks - 1, maxTicks])
    expect(validated(clip(ticks)).totalTicks).toBe(ticks);
});

test("atomicCaptureLimit commits exactly 36000 idle ticks and resets on start", () => {
  const rec = new Recorder();
  rec.start(clip());
  for (let i = 1; i < maxTicks; i++) rec.complete();
  expect(rec.limit).toBeUndefined();
  rec.complete();
  expect(rec.limit).toBe("36000 ticks");
  rec.change("decay", 1);
  rec.complete();
  const saved = validated(rec.stop());
  expect(saved.events).toEqual([]);
  expect(saved.totalTicks).toBe(maxTicks);
  expect(deserialize(serialize(saved))).toEqual(saved);
  expect(deserialize(JSON.stringify(diagnostics(saved, "abc", {})))).toEqual(
    saved,
  );
  rec.start(clip());
  expect(rec.limit).toBeUndefined();
  rec.complete();
  expect(rec.stop()?.totalTicks).toBe(1);
});
