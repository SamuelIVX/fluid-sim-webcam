// Filter normalized positions using elapsed seconds and the derivative of raw samples.
function alpha(cutoff: number, dt: number) {
  return 1 / (1 + 1 / (2 * Math.PI * cutoff * dt));
}

export class OneEuroFilter {
  private raw?: number;
  private value = 0;
  private derivative = 0;

  constructor(
    private minCutoff = 0.4,
    private beta = 80,
    private derivativeCutoff = 0.2,
  ) {}

  update(raw: number, dt: number) {
    if (this.raw === undefined) {
      this.raw = raw;
      this.value = raw;
      return raw;
    }
    const speed = (raw - this.raw) / dt;
    this.raw = raw;
    this.derivative +=
      alpha(this.derivativeCutoff, dt) * (speed - this.derivative);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.derivative);
    this.value += alpha(cutoff, dt) * (raw - this.value);
    return this.value;
  }
}

export class OneEuroPoint2D {
  private x = new OneEuroFilter();
  private y = new OneEuroFilter();

  update(point: { x: number; y: number }, dt: number) {
    return { x: this.x.update(point.x, dt), y: this.y.update(point.y, dt) };
  }
}
