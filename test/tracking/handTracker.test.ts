// Matching must maximize valid pairs before minimizing total travel.
import { expect, test } from "vitest";
import { Identities } from "../../src/tracking/identity";

function hand(x: number, y = 0.4) {
  return Array.from({ length: 21 }, (_, i) => ({ x, y, z: -i / 100 }));
}
test("rawHands and emptyFrame", () => {
  const ids = new Identities();
  const a = hand(0),
    b = hand(0.9);
  expect(ids.frame(0, [a, b, hand(0.5)])).toEqual({
    timestampMs: 0,
    hands: [
      { id: 1, landmarks: a },
      { id: 2, landmarks: b },
    ],
    mirrored: true,
    stalled: false,
  });
  expect(ids.frame(20, [hand(0.2)]).hands[0]?.id).toBe(1);
  expect(ids.frame(40, [hand(0.41)]).hands[0]?.id).toBe(3);
  expect(ids.frame(50, []).hands).toEqual([]);
  expect(ids.frame(60, [hand(0.41)]).hands[0]?.id).toBe(4);
});
test("stallBoundary", () => {
  const ids = new Identities();
  const input = [hand(0.2)];
  ids.frame(0, input);
  expect(ids.frame(250, input)).toMatchObject({
    stalled: false,
    hands: [{ id: 1 }],
  });
  expect(ids.frame(501, input)).toMatchObject({
    stalled: true,
    hands: [{ id: 2 }],
  });
  expect(ids.frame(510, input, true)).toMatchObject({
    stalled: true,
    hands: [{ id: 3 }],
  });
  expect(ids.frame(520, [hand(0.35, 0.55)]).hands[0]?.id).toBe(4);
});
test("maximumWristMatches regardless of order", () => {
  for (const reverse of [false, true]) {
    const ids = new Identities();
    ids.frame(0, [hand(0.1), hand(0.25)]);
    const input = [hand(0.2), hand(0.4)];
    expect(
      ids.frame(1, reverse ? input.reverse() : input).hands.map((h) => h.id),
    ).toEqual(reverse ? [2, 1] : [1, 2]);
  }
});
test("minimum distance then lexicographic identity", () => {
  const ids = new Identities();
  ids.frame(0, [hand(0.4), hand(0.6)]);
  expect(ids.frame(1, [hand(0.56), hand(0.44)]).hands.map((h) => h.id)).toEqual(
    [2, 1],
  );
  expect(ids.frame(2, [hand(0.5), hand(0.5)]).hands.map((h) => h.id)).toEqual([
    1, 2,
  ]);
  expect(ids.frame(3, [hand(0.5)]).hands.map((h) => h.id)).toEqual([1]);
});
test("invalidHand discards only incomplete or nonfinite detections", () => {
  for (const bad of [
    hand(1).slice(1),
    [...hand(1), { x: 1, y: 1, z: 1 }],
    hand(NaN),
    hand(0.2, Infinity),
    hand(0.1).fill({ x: 0, y: 0, z: NaN }, 20),
    new Array(21),
  ]) {
    expect(new Identities().frame(1, [bad, hand(0.5)]).hands).toEqual([
      { id: 1, landmarks: hand(0.5) },
    ]);
  }
});

test("short intervals remain active at large absolute timestamps", () => {
  const tracker = new Identities();
  tracker.frame(5000, [hand(0.2)]);
  expect(tracker.frame(5033, [hand(0.21)])).toMatchObject({
    stalled: false,
    hands: [{ id: 1 }],
  });
});
