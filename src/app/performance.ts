// Shared nearest-rank statistics for evidence and bounded live windows.
export function stats(samples: number[]) {
  if (!samples.length || samples.some((x) => !Number.isFinite(x) || x <= 0))
    return null;
  const sorted = [...samples].sort((a, b) => a - b);
  const at = (p: number) => Number(sorted[Math.ceil(p * sorted.length) - 1]);
  return { median: at(0.5), p95: at(0.95), p99: at(0.99), fps: 1000 / at(0.5) };
}
// Reserve both velocity pairs (16-bit and 32-bit) and R32F curl while
// a live grid or v6 clip can retain them, even after switching back to zero.
// A swarm can retain two buffers of two million vec3s after decreasing the count.
export function storage(n: number, agents = false, confinement = true) {
  const fluid = (confinement ? 60 : 40) * n * n;
  return agents ? Math.max(fluid, 12 * n * n + 48000000) : fluid;
}

class Ring<T> {
  private values: T[] = [];
  private next = 0;
  push(value: T) {
    this.values[this.next] = value;
    this.next = (this.next + 1) % 300;
  }
  recent() {
    return this.values.slice(this.next).concat(this.values.slice(0, this.next));
  }
}
function rate(times: number[]) {
  return times.length
    ? (1000 * times.length) / times.reduce((a, b) => a + b, 0)
    : null;
}
export function exportRate(done: number, total: number, elapsedMs: number) {
  if (!(done > 0 && elapsedMs > 0 && Number.isFinite(elapsedMs))) return null;
  const framesPerSecond = (done * 1000) / elapsedMs;
  return {
    framesPerSecond,
    remainingSeconds: (total - done) / framesPerSecond,
  };
}
export class Metrics {
  constructor(private trackingSince = 0) {}
  private frames = new Ring<{ ms: number; ticks: number; dropped: number }>();
  private last?: number;
  private results = new Ring<number>();
  private inference = new Ring<number>();
  private delay = new Ring<number>();
  private previous?: number;
  frame(now: number, ticks: number, dropped = 0) {
    if (!Number.isFinite(now)) return;
    if (this.last !== undefined) {
      if (now <= this.last) return;
      this.frames.push({ ms: now - this.last, ticks, dropped });
    }
    this.last = now;
  }
  history() {
    return this.frames.recent().map((f) => f.ms);
  }
  result(now: number, duration?: number, captured = now) {
    if (captured < this.trackingSince) return;
    if (!Number.isFinite(now)) return;
    if (this.previous !== undefined) {
      if (now <= this.previous) return;
      this.results.push(now - this.previous);
    }
    this.previous = now;
    if (duration !== undefined && duration > 0 && Number.isFinite(duration))
      this.inference.push(duration);
  }
  submit(capture: number, now: number) {
    if (capture < this.trackingSince) return;
    const ms = now - capture;
    if (ms > 0 && Number.isFinite(ms)) this.delay.push(ms);
  }
  stopTracking(now: number) {
    this.trackingSince = now;
    this.previous = undefined;
    this.results = new Ring();
    this.inference = new Ring();
    this.delay = new Ring();
  }
  summary() {
    const frames = this.frames.recent();
    const times = frames.map((f) => f.ms);
    const intervals = stats(times);
    const inference = this.inference.recent(),
      delay = this.delay.recent(),
      results = this.results.recent();
    return {
      frameIntervals: times.length,
      fps: rate(times),
      intervalMs: intervals && {
        median: intervals.median,
        p95: intervals.p95,
        p99: intervals.p99,
      },
      ticksPerSecond: times.length
        ? (1000 * frames.reduce((n, f) => n + f.ticks, 0)) /
          times.reduce((a, b) => a + b, 0)
        : null,
      droppedTicks: times.length
        ? frames.reduce((n, f) => n + f.dropped, 0)
        : null,
      resultIntervals: results.length,
      resultsPerSecond: rate(results),
      inferences: inference.length,
      inferenceMs: stats(inference)?.median ?? null,
      submissions: delay.length,
      captureToSubmissionMs: stats(delay)?.median ?? null,
    };
  }
}
