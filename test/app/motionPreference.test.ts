// Model page cache restoration without a DOM emulator.
import { afterEach, expect, test, vi } from "vitest";
import { motionPreference } from "../../src/app/motionPreference";

afterEach(() => vi.unstubAllGlobals());
test("liveMotionPreference reports changes once and detaches across navigation", () => {
  const media = Object.assign(new EventTarget(), { matches: false });
  const matchMedia = vi.fn(() => media);
  const page = Object.assign(new EventTarget(), { matchMedia });
  vi.stubGlobal("window", page);
  const report = vi.fn();
  const dispose = motionPreference(report);
  expect(matchMedia).toHaveBeenCalledWith("(prefers-reduced-motion: reduce)");
  expect(report.mock.calls).toEqual([[false]]);
  page.dispatchEvent(new Event("pageshow"));
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  expect(report.mock.calls).toEqual([[false], [true]]);
  page.dispatchEvent(new Event("pagehide"));
  media.matches = false;
  media.dispatchEvent(new Event("change"));
  expect(report).toHaveBeenCalledTimes(2);
  page.dispatchEvent(new Event("pageshow"));
  expect(report).toHaveBeenLastCalledWith(false);
  media.matches = true;
  media.dispatchEvent(new Event("change"));
  expect(report).toHaveBeenCalledTimes(4);
  const remove = vi.spyOn(page, "removeEventListener");
  dispose();
  expect(remove.mock.calls.map(([type]) => type)).toEqual([
    "pagehide",
    "pageshow",
  ]);
  media.matches = false;
  page.dispatchEvent(new Event("pageshow"));
  media.dispatchEvent(new Event("change"));
  expect(report).toHaveBeenCalledTimes(4);
});
