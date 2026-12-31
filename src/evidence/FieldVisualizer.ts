// Preserve bottom-left solver coordinates and a shared signed divergence scale.
const names = {
  speed: "Speed",
  before: "Divergence before",
  pressure: "Pressure",
  after: "Divergence after",
};
type Field = keyof typeof names;
type Snapshot = Record<Field, Float32Array> & { tick: number };
export function peak(data: Float32Array) {
  const value = data.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
  if (!data.length || !Number.isFinite(value))
    throw new Error("Incomplete field");
  return value;
}
export function panels(
  snapshot: Snapshot | undefined,
  n: number,
  tick: number,
) {
  if (!snapshot || snapshot.tick !== tick)
    throw new Error("Missing snapshot for selected tick");
  const divergence = Math.max(peak(snapshot.before), peak(snapshot.after));
  return (Object.keys(names) as Field[]).map((key) => {
    const data = snapshot[key];
    if (data.length !== n * n) throw new Error("Incomplete field dimensions");
    const max = peak(data);
    const scale = key === "before" || key === "after" ? divergence : max;
    const pixels = new Uint8ClampedArray(n * n * 4);
    data.forEach((v, i) => {
      const j = 4 * ((n - 1 - Math.floor(i / n)) * n + (i % n));
      const t = scale ? Math.sqrt(Math.abs(v) / scale) : 0;
      pixels[j] = 10 + t * (v < 0 ? 30 : 245);
      pixels[j + 1] = 21 + t * (v < 0 ? 190 : 160);
      pixels[j + 2] = 39 + t * (v < 0 ? 216 : 34);
      pixels[j + 3] = 255;
    });
    return {
      key,
      tick,
      label: `${names[key]} · tick ${tick}`,
      max,
      scale,
      pixels,
    };
  });
}
export type Panel = ReturnType<typeof panels>[number];
