// Read anonymous frame annotations only. Never accept video or software timestamps.
import { readFileSync } from "node:fs";
import * as v from "valibot";

const frame = v.pipe(v.number(), v.safeInteger(), v.minValue(0));
const schema = v.strictObject({
  source: v.literal("external-video"),
  input: v.picklist(["hand", "mouse"]),
  fps: v.pipe(v.number(), v.finite(), v.minValue(120)),
  trials: v.pipe(
    v.array(v.strictTuple([frame, v.nullable(frame)])),
    v.length(20),
  ),
});
const parsed = v.safeParse(schema, JSON.parse(readFileSync(0, "utf8")));
if (!parsed.success)
  throw new Error("Expected 20 external video trials at 120 fps or faster");
const { input, fps, trials } = parsed.output;
const misses = [];
const values = [];
for (const [i, [start, response]] of trials.entries()) {
  if (response === null) misses.push(i + 1);
  else if (response < start)
    throw new Error(`Response precedes motion at trial ${i + 1}`);
  else values.push((1000 * (response - start)) / fps);
}
values.sort((a, b) => a - b);
const medianMs = values[Math.ceil(values.length / 2) - 1] ?? null;
console.log(
  JSON.stringify({
    input,
    fps,
    resolutionMs: 1000 / fps,
    successes: values.length,
    misses,
    medianMs,
    p95Ms: values[Math.ceil(values.length * 0.95) - 1] ?? null,
    maxMs: values.at(-1) ?? null,
    handPass:
      input === "hand"
        ? misses.length === 0 && medianMs !== null && medianMs < 100
        : null,
  }),
);
