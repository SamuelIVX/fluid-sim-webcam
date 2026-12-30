// Drive the real queue with a virtual monotonic clock and closeable test frames.
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { InferenceQueue } from "../../src/tracking/scheduling";
import type { RequestFrame } from "../../src/tracking/types";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function fixture() {
  const events = {
    onError: vi.fn(),
    onReady: vi.fn(),
    onFrame: vi.fn(),
    onInactive: vi.fn(),
  };
  const send = vi.fn<(f: RequestFrame) => void>();
  const queue = new InferenceQueue(send, events);
  function capture(time: number, stamp = time) {
    const close = vi.fn();
    const image = vi.fn(() => ({ close }) as unknown as ImageBitmap);
    queue.capture(time, stamp, image);
    return { image, close };
  }
  return { queue, send, capture, ...events };
}
test("uniqueFrames emits exactly once for each increasing video time", () => {
  const { capture, send, queue, onFrame } = fixture();
  expect(capture(NaN, 0).image).not.toHaveBeenCalled();
  expect(capture(0, Infinity).image).not.toHaveBeenCalled();
  for (let i = 0; i < 100; i++) {
    capture(i, i + 10);
    expect(capture(i, i + 11).image).not.toHaveBeenCalled();
    expect(capture(i + 1, i + 10).image).not.toHaveBeenCalled();
    queue.result(i + 10, []);
    queue.result(i + 10, []);
    expect(onFrame).toHaveBeenNthCalledWith(
      i + 1,
      expect.objectContaining({ timestampMs: i + 10, hands: [] }),
    );
  }
  expect(send).toHaveBeenCalledTimes(100);
  expect(onFrame).toHaveBeenCalledTimes(100);
});
test("boundedInference retains only the latest pending frame", () => {
  const { capture, queue, onFrame, send } = fixture();
  capture(0);
  const old = capture(1),
    last = capture(2);
  expect(old.close).toHaveBeenCalledOnce();
  expect(send).toHaveBeenCalledTimes(1);
  queue.result(7, []);
  expect(send).toHaveBeenCalledTimes(1);
  queue.result(0, []);
  expect(send).toHaveBeenLastCalledWith({
    timestampMs: 2,
    image: last.image.mock.results[0]?.value,
  });
  const pending = capture(3);
  queue.stop();
  queue.stop();
  expect(pending.close).toHaveBeenCalledOnce();
  expect(capture(4).image).not.toHaveBeenCalled();
  queue.result(2, []);
  expect(onFrame).toHaveBeenCalledOnce();
  expect(vi.getTimerCount()).toBe(0);
});
test("loss discards late work, resets identity and allows recovery", () => {
  const { capture, queue, onInactive, onFrame, onError } = fixture();
  capture(0);
  queue.result(0, []);
  vi.advanceTimersByTime(200);
  capture(200);
  const pending = capture(210);
  vi.advanceTimersByTime(50);
  expect(onInactive).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onInactive).toHaveBeenCalledOnce();
  expect(pending.close).toHaveBeenCalledOnce();
  expect(capture(251).image).not.toHaveBeenCalled();
  queue.result(200, []);
  expect(onFrame).toHaveBeenCalledOnce();
  capture(252);
  queue.result(252, []);
  expect(onFrame).toHaveBeenLastCalledWith(
    expect.objectContaining({ stalled: true }),
  );
  vi.advanceTimersByTime(2000);
  expect(onInactive).toHaveBeenCalledTimes(2);
  expect(onError).not.toHaveBeenCalled();
});
test("workerFailure uses the dispatch deadline and closes failed transfers", () => {
  const { send, capture, onError } = fixture();
  capture(0);
  vi.advanceTimersByTime(1999);
  expect(onError).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(onError).toHaveBeenCalledWith("Hand tracking timed out.");
  const retry = fixture();
  retry.send.mockImplementation(() => {
    throw new Error();
  });
  expect(retry.capture(0).close).toHaveBeenCalledOnce();
  expect(retry.onError).toHaveBeenCalledWith(
    "Unable to send the camera frame.",
  );
  expect(send).toHaveBeenCalledOnce();
});

test("loss while waiting for the first result emits once", () => {
  const { capture, queue, onInactive, onFrame } = fixture();
  vi.advanceTimersByTime(251);
  expect(onInactive).toHaveBeenCalledOnce();
  capture(255);
  queue.result(255, []);
  expect(onFrame).toHaveBeenCalledWith(
    expect.objectContaining({ stalled: true }),
  );
  vi.advanceTimersByTime(249);
  queue.inactive();
  queue.inactive();
  expect(onInactive).toHaveBeenCalledTimes(2);
});
