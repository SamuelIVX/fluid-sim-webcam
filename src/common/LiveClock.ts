// Keep elapsed time in fractional ticks. Input time advances only for executed ticks.
export class LiveClock {
  private last?: number;
  private remainder = 0;
  private hidden = false;
  tick = 0;

  suspend(hidden: boolean) {
    this.hidden = hidden;
    this.last = undefined;
    this.remainder = 0;
  }

  advance(
    ms: number,
    step: (tick: number) => void,
    discard?: (ticks: number) => void,
  ) {
    if (this.hidden) return;
    const elapsed = ms - (this.last ?? ms);
    this.last = ms;
    this.remainder += (elapsed * 60) / 1000;
    // Absorb sub-nanosecond roundoff at exact frame boundaries.
    const whole = Math.floor(this.remainder + 1e-9);
    this.remainder -= whole;
    if (whole > 5) discard?.(whole - 5);
    for (let i = 0; i < Math.min(whole, 5); i++) step(this.tick++);
  }
}
