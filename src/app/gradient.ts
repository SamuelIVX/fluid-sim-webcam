// The editor and motion files share the same normalized, ordered color stops.
import * as v from "valibot";

const unit = v.pipe(v.number(), v.finite(), v.minValue(0), v.maxValue(1));
const stops = v.pipe(
  v.custom<unknown[]>(Array.isArray),
  v.minLength(2),
  v.maxLength(8),
  v.array(
    v.strictObject({ position: unit, rgb: v.strictTuple([unit, unit, unit]) }),
  ),
  v.check(
    (s) => s[0]?.position === 0 && s.at(-1)?.position === 1,
    "Endpoint positions must be 0 and 1.",
  ),
  v.check(
    (s) => s.every((stop, i) => stop.position > (s[i - 1]?.position ?? -1)),
    "Stop positions must increase from left to right.",
  ),
);
export const gradientSchema = v.strictObject({
  kind: v.literal("gradient"),
  stops,
});
export type Gradient = v.InferOutput<typeof gradientSchema>;
type RGB = Gradient["stops"][number]["rgb"];
const preset = v.strictObject({ version: v.literal(1), stops });

export const palettes = {
  Aurora: ["#126E82", "#39EDB0", "#C598FF"],
  Nebula: ["#392983", "#C248CE", "#FFC4A0"],
  Lava: ["#8B1635", "#FF5427", "#FFE680"],
  Ocean: ["#103D84", "#159DDB", "#9BFFF2"],
  Neon: ["#0DE9FA", "#FC37C5", "#E7FF36"],
  Monochrome: ["#404040", "#AAAAAA", "#FFFFFF"],
  Emerald: ["#075443", "#18BE80", "#B8FFD3"],
};
export function fromHex(hex: string): RGB {
  if (!/^#[0-9a-f]{6}$/i.test(hex))
    throw new Error("Use a color like #39EDB0.");
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}
export function toHex(rgb: RGB) {
  return (
    "#" +
    rgb
      .map((c) =>
        Math.round(c * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
      .toUpperCase()
  );
}
export function palette(name: keyof typeof palettes): Gradient {
  return {
    kind: "gradient",
    stops: palettes[name].map((hex, i) => ({
      position: i / 2,
      rgb: fromHex(hex),
    })),
  };
}

export function sampleGradient(g: Gradient, t: number): RGB {
  let previous = g.stops[0];
  if (!previous) throw new Error("Missing gradient stops");
  for (const stop of g.stops) {
    if (t <= previous.position) return previous.rgb;
    if (t < stop.position) {
      const weight =
        (t - previous.position) / (stop.position - previous.position);
      const { rgb } = previous;
      const mix = (i: 0 | 1 | 2) => rgb[i] + (stop.rgb[i] - rgb[i]) * weight;
      return [mix(0), mix(1), mix(2)];
    }
    previous = stop;
  }
  return previous.rgb;
}

export async function readPreset(
  file: Pick<File, "size" | "text">,
): Promise<Gradient> {
  if (file.size > 4096) throw new Error("Preset file exceeds 4 KiB.");
  const data: unknown = JSON.parse(await file.text());
  const result = v.safeParse(preset, data, { abortEarly: true });
  if (!result.success) {
    const issue = result.issues[0];
    throw new Error([v.getDotPath(issue), issue.message].join(" "));
  }
  return { kind: "gradient", stops: result.output.stops };
}
export function writePreset(g: Gradient) {
  return JSON.stringify(v.parse(preset, { version: 1, stops: g.stops }));
}
