// Small limits exercise every tick transition without profiling a huge recording per mutant.
import { expect, test, vi } from "vitest";
import { plantDefaults } from "../../src/lsystem/pose";
import { diagnostics } from "../../src/record/diagnostics";
import { Recorder } from "../../src/record/Recorder";
import { deserialize, serialize, validated } from "../../src/record/serialize";
import { clip } from "./fixture";

const cap = vi.hoisted(() => ({ bytes: 4096 }));
vi.mock("../../src/record/limits", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../src/record/limits")>()),
  maxEvents: 3,
  get maxMotionBytes() {
    return cap.bytes;
  },
}));

test("atomicCaptureLimit counts pending events and drops an entire overflowing tick", () => {
  const rec = new Recorder();
  rec.start(clip());
  rec.change("decay", 1);
  rec.change("decay", 1);
  rec.complete();
  rec.mode("lsystem", 17, plantDefaults);
  expect(rec.limit).toBeUndefined();
  rec.change("maxDepth", 6);
  rec.complete();
  expect(rec.limit).toBe("3 events");
  const saved = validated(rec.stop());
  expect(saved).toMatchObject({ schemaVersion: 1, totalTicks: 1 });
  expect(saved.events).toHaveLength(2);
  rec.start(clip());
  for (let i = 0; i < 3; i++) rec.change("decay", 1);
  rec.complete();
  rec.interrupt();
  rec.complete();
  const exact = validated(rec.stop());
  expect(exact.totalTicks).toBe(1);
  expect(exact.events).toHaveLength(3);
  expect(deserialize(serialize(exact))).toEqual(exact);
  expect(deserialize(JSON.stringify(diagnostics(exact, "r", {})))).toEqual(
    exact,
  );
  rec.start(clip());
  for (let i = 0; i < 5; i++) rec.change("decay", 1);
  rec.complete();
  expect(rec.stop()).toBeUndefined();
});

test("atomicCaptureLimit includes header, comma and UTF-8 event bytes exactly", () => {
  const rec = new Recorder();
  const expected = {
    ...clip(36000),
    events: [0, 1].map((sequence) => ({
      kind: "setting",
      key: "decay",
      value: 1,
      tSec: 0,
      tick: 0,
      sequence,
    })),
  };
  const size = Buffer.byteLength(JSON.stringify(expected));
  try {
    for (const remaining of [1, 0, -1]) {
      cap.bytes = size + remaining;
      rec.start(clip());
      rec.change("decay", 1);
      rec.change("decay", 1);
      rec.complete();
      if (remaining < 0) {
        expect(rec.limit).toBe(`${size - 1} motion bytes`);
        expect(rec.stop()).toBeUndefined();
      } else {
        expect(rec.limit).toBeUndefined();
        rec.change("decay", 1);
        rec.complete();
        expect(rec.limit).toBe(`${size + remaining} motion bytes`);
        const saved = validated(rec.stop());
        expect(saved).toEqual({ ...expected, totalTicks: 1 });
        expect(deserialize(serialize(saved))).toEqual(saved);
        expect(
          deserialize(JSON.stringify(diagnostics(saved, "r", {}))),
        ).toEqual(saved);
      }
    }
  } finally {
    cap.bytes = 4096;
  }
});
