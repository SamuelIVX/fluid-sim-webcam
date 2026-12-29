// A missing graphics prerequisite must never be reported as available.
import { expect, it } from "vitest";
import { graphicsStatus } from "../src/capabilities";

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
