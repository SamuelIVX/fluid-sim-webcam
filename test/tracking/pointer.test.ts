// A captured primary pointer owns a stroke until cancellation, release or source change.
import { expect, test, vi } from "vitest";
import { InputPipeline } from "../../src/tracking/InputPipeline";

function setup(pointerType = "mouse") {
  const pipeline = new InputPipeline(100, 50);
  const rect = { left: 10, top: 20, width: 400, height: 200 };
  const canvas = {
    getBoundingClientRect: () => rect,
    setPointerCapture: vi.fn(),
    releasePointerCapture: vi.fn(),
    hasPointerCapture: vi.fn(() => true),
  };
  const send = (
    type: string,
    timeStamp: number,
    options: Partial<PointerEvent> = {},
    target = canvas,
  ) =>
    pipeline.pointerEvent(
      target as unknown as HTMLCanvasElement,
      {
        type,
        timeStamp,
        isPrimary: true,
        pointerId: 7,
        button: 0,
        clientX: 210,
        clientY: 120,
        pointerType,
        ...options,
      } as PointerEvent,
    );
  return { send, pipeline, canvas, rect };
}
const zero = { x: 0, y: 0 };
const start = {
  gridPos: { x: 50, y: 50 },
  active: true,
  strokeStart: true,
  gridVel: zero,
};
test.each(["mouse", "pen", "touch"])(
  "pointerControls %s uses CSS coordinates without mirroring",
  (type) => {
    const { send, canvas } = setup(type);
    expect(send("pointerdown", 100)).toEqual({ ...start, tSec: 0.1 });
    expect(canvas.setPointerCapture).toHaveBeenCalledWith(7);
    expect(send("pointermove", 1100, { clientX: 330, clientY: 40 })).toEqual({
      active: true,
      tSec: 1.1,
      gridPos: { x: 80, y: 90 },
      gridVel: { x: 30, y: 40 },
      strokeStart: false,
    });
    expect(
      send("pointermove", 1200, { clientX: 450, clientY: -50 })?.gridPos,
    ).toEqual({ x: 100, y: 100 });
    expect(
      send("pointermove", 1300, { clientX: -15, clientY: 255 })?.gridPos,
    ).toEqual(zero);
  },
);
test.each(["pointerup", "pointercancel", "lostpointercapture"])(
  "breakStroke on %s",
  (end) => {
    const { send, canvas } = setup();
    send("pointerdown", 0);
    send("pointermove", 10, { clientX: 250 });
    canvas.hasPointerCapture.mockReturnValue(end !== "lostpointercapture");
    expect(send(end, 10)).toEqual({
      tSec: 0.01,
      active: false,
      strokeStart: false,
      gridPos: zero,
      gridVel: zero,
    });
    expect(canvas.hasPointerCapture).toHaveBeenCalledWith(7);
    if (end === "lostpointercapture")
      expect(canvas.releasePointerCapture).not.toHaveBeenCalled();
    else expect(canvas.releasePointerCapture).toHaveBeenCalledWith(7);
    expect(send("pointermove", 12)).toBeUndefined();
    expect(send("pointerdown", 15)).toMatchObject(start);
  },
);
test("competing, stale and non-primary pointers cannot take capture", () => {
  const { send, canvas } = setup();
  expect(send("pointerdown", 1, { isPrimary: false })).toBeUndefined();
  expect(send("pointerdown", 2, { button: 2 })).toBeUndefined();
  expect(send("pointerdown", NaN)).toBeUndefined();
  expect(send("pointermove", 3)).toBeUndefined();
  send("pointerdown", 10);
  expect(send("pointerdown", 11, { pointerId: 8 })).toBeUndefined();
  expect(send("pointermove", 12, { pointerId: 8 })).toBeUndefined();
  expect(send("pointercancel", 13, {}, { ...canvas })).toBeUndefined();
  expect(send("pointercancel", 9)).toBeUndefined();
  expect(send("pointermove", 10)).toBeUndefined();
  expect(send("pointermove", 9)).toBeUndefined();
  expect(send("pointermove", 11)?.active).toBe(true);
  expect(canvas.setPointerCapture).toHaveBeenCalledOnce();
});
test("source changes and a hidden canvas release capture", () => {
  const { send, pipeline, canvas, rect } = setup();
  const frame = {
    timestampMs: 30,
    hands: [{ id: 1, landmarks: Array(21).fill({ x: 0.25, y: 0.75, z: 0 }) }],
    mirrored: true,
    stalled: false,
  };
  send("pointerdown", 0);
  expect(pipeline.ingest(frame)).toBeUndefined();
  expect(pipeline.reset(10, "camera").active).toBe(false);
  expect(canvas.releasePointerCapture).toHaveBeenCalledWith(7);
  expect(send("pointerdown", 20)).toBeUndefined();
  expect(pipeline.ingest(frame)).toMatchObject({
    strokeStart: true,
    gridVel: zero,
  });
  pipeline.reset(40, "pointer");
  expect(send("pointerdown", 40)).toBeUndefined();
  expect(send("pointerdown", 50)).toMatchObject(start);
  rect.width = 0;
  expect(send("pointermove", 60)?.active).toBe(false);
  rect.width = 200;
  rect.height = 0;
  expect(send("pointerdown", 70)?.active).toBe(false);
  expect(canvas.releasePointerCapture).toHaveBeenCalledTimes(3);
});

test("discard pointer events from before session start", () => {
  const pipeline = new InputPipeline(128, 1, "pointer", 8, 500);
  const canvas = { setPointerCapture: vi.fn() } as unknown as HTMLCanvasElement;
  expect(
    pipeline.pointerEvent(canvas, {
      type: "pointerdown",
      button: 0,
      isPrimary: true,
      timeStamp: 499,
    } as PointerEvent),
  ).toBeUndefined();
  expect(canvas.setPointerCapture).not.toHaveBeenCalled();
  expect(pipeline.reset(400).tSec).toBe(0);
  expect(pipeline.reset(750).tSec).toBe(0.25);
});
