// A missing graphics prerequisite must never be reported as available.
import { expect, it } from "vitest";
import {
  candidates,
  capability,
  exportLimit,
  graphicsStatus,
} from "../src/capabilities";

it.each([
  [false, false, "no-webgl2"],
  [false, true, "no-webgl2"],
  [true, false, "no-float"],
  [true, true, "available"],
] as const)(
  "classifies context %s and float extension %s",
  (context, extension, status) => {
    expect(graphicsStatus(context, extension)).toBe(status);
  },
);

it("fallbackOrder tries the requested mode first, skips failures and never retries", () => {
  const ids = ["fluid", "grayscott", "physarum", "lsystem"];
  expect(candidates("unknown", ids, new Map())).toEqual(ids);
  expect(candidates("physarum", ids, new Map())).toEqual([
    "physarum",
    "fluid",
    "grayscott",
    "lsystem",
  ]);
  const failed = new Map([
    ["physarum", "Blend unavailable"],
    ["fluid", "Allocation failed"],
  ]);
  expect(candidates("physarum", ids, failed)).toEqual(["grayscott", "lsystem"]);
  expect(candidates("fluid", ids, failed)).toEqual(["grayscott", "lsystem"]);
  expect(
    candidates("grayscott", ids, new Map(ids.map((id) => [id, "failed"]))),
  ).toEqual([]);
});
it("capabilityStates keep unknown, temporary and unsupported distinct", () => {
  expect(capability(null, "Checking")).toEqual({
    state: "unchecked",
    reason: "Checking",
  });
  expect(capability(false, "No WebGL2")).toEqual({
    state: "unsupported",
    reason: "No WebGL2",
  });
  expect(capability(true, "Ready")).toEqual({
    state: "supported",
    reason: "Ready",
  });
  expect(capability(undefined, "Lost")).toEqual({
    state: "temporarily-unavailable",
    reason: "Lost",
  });
  expect(exportLimit(4096)).toBe(2048);
  expect(exportLimit(1024)).toBe(1024);
});
