// Count a generation before constructing it. The plant grammar only grows.
const plant = { X: "F+[[X]-X]-F[-FX]+X", F: "FF" };
export const limits = { symbols: 1_000_000, segments: 200_000 };
export function rewrite(
  source: string,
  rules: Readonly<Record<string, string>> = plant,
) {
  return source.replace(/./g, (symbol) => rules[symbol] ?? symbol);
}
export function fitDepth(request: number, minimum: number, budget = limits) {
  if (
    !Number.isInteger(request) ||
    !Number.isInteger(minimum) ||
    minimum < 1 ||
    request < minimum
  )
    throw new RangeError("Invalid depth range");
  let x = 1,
    segments = 0,
    symbols = 1,
    depth = 0;
  while (depth < request) {
    // Each X emits four X and three F. Each existing F doubles.
    symbols += x * (plant.X.length - 1) + segments;
    segments = 3 * x + 2 * segments;
    if (symbols > budget.symbols || segments > budget.segments) break;
    x *= 4;
    depth++;
  }
  if (depth < minimum) throw new RangeError("No depth fits the plant budget");
  return depth;
}
export class PlantGrammar {
  private generations: string[] = [];
  get(depth: number): string {
    return this.generations[depth - 1] ?? this.expand(depth);
  }
  expand(depth: number) {
    const selected = fitDepth(depth, depth);
    while (this.generations.length < selected) {
      this.generations.push(rewrite(this.generations.at(-1) ?? "X"));
    }
    return this.generations[selected - 1] as string;
  }
}
