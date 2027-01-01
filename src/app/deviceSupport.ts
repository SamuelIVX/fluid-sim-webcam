// Report only capabilities tested in this context. A mode is verified on use.
import { capability, exportLimit } from "../capabilities";
import { probeSwarm } from "../sim/modes/PhysarumSimulation";

export function report(id: string, result: ReturnType<typeof capability>) {
  const output = document.getElementById(`${id}-support`);
  if (!output) throw new Error(`Missing support field ${id}`);
  output.dataset.state = result.state;
  output.textContent = result.reason;
}

export class DeviceSupport {
  readonly failures = new Map<string, string>();
  private verified = new Set<string>();
  private precision?: string;
  constructor(
    private menu: HTMLSelectElement,
    private warning: HTMLElement,
  ) {}

  inspect(gl: WebGL2RenderingContext | null) {
    this.failures.clear();
    this.verified.clear();
    this.precision = undefined;
    const unchecked = capability(null, "Not checked");
    report("context", capability(!!gl, gl ? "Available" : "Unavailable"));
    report("pressure", unchecked);
    report("blend", unchecked);
    report("size", unchecked);
    report("float", unchecked);
    if (!gl) {
      for (const option of this.menu.options)
        this.failures.set(option.value, "WebGL2 unavailable");
    } else {
      const limit = gl.getParameter(gl.MAX_TEXTURE_SIZE);
      report(
        "size",
        capability(
          true,
          `${limit} px · export up to ${exportLimit(limit)} px per side`,
        ),
      );
      if (gl.getExtension("EXT_color_buffer_float")) {
        try {
          probeSwarm(gl);
          report("blend", capability(true, "R32F verified"));
          report("float", capability(true, "Verified"));
        } catch (error) {
          const reason =
            error instanceof Error ? error.message : "Blend check failed";
          report("blend", capability(false, reason));
          this.failures.set("physarum", reason);
        }
      } else {
        report("float", capability(false, "Float targets unavailable"));
        for (const option of this.menu.options)
          this.failures.set(option.value, "Float targets unavailable");
      }
    }
    this.render();
  }
  lost() {
    for (const key of ["context", "pressure", "float", "blend", "size", "mode"])
      report(key, capability(undefined, "Waiting for graphics"));
    this.warning.hidden = true;
    this.warning.textContent = "";
    for (const option of this.menu.options)
      option.dataset.state = "temporarily-unavailable";
  }
  reject(id: string, reason: string) {
    this.failures.set(id, reason);
    if (id === "fluid") {
      this.precision = undefined;
      report("pressure", capability(undefined, "Fluid unavailable"));
    }
    this.render();
  }
  accept(id: string, precision?: string) {
    this.verified.add(id);
    if (precision) {
      this.precision = precision;
      report("pressure", capability(true, precision));
    }
    if (id === "fluid" || id === "grayscott" || id === "physarum")
      report("float", capability(true, "Verified"));
    this.render();
  }
  get warningText() {
    return this.menu.value === "fluid" && this.precision === "R16F"
      ? " Using R16F pressure."
      : "";
  }
  private render() {
    const issues: string[] = [];
    const descriptions: string[] = [];
    for (const option of this.menu.options) {
      const reason = this.failures.get(option.value);
      option.disabled = reason !== undefined;
      const result =
        reason !== undefined
          ? capability(false, `Unavailable. ${reason}`)
          : this.verified.has(option.value)
            ? capability(true, "Verified")
            : capability(null, "Check on selection");
      option.dataset.state = result.state;
      descriptions.push(`${option.text} — ${result.reason}`);
      if (reason !== undefined)
        issues.push(`${option.text} unavailable. ${reason}`);
    }
    this.warning.textContent =
      issues.length === this.menu.length
        ? "No simulation available. Retry or open the CPU demo."
        : issues.join(" ");
    this.warning.hidden = !issues.length;
    const any = [...this.menu.options].some(
      (option) => this.verified.has(option.value) && !option.disabled,
    );
    report(
      "mode",
      capability(
        any ? true : this.failures.size === this.menu.length ? false : null,
        descriptions.join("\n"),
      ),
    );
  }
}
