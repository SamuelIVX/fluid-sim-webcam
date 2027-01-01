// Probe outcomes and menu state must belong to the current graphics context.
import { afterEach, expect, it, vi } from "vitest";
import { DeviceSupport, report } from "../../src/app/deviceSupport";
import { probeSwarm } from "../../src/sim/modes/PhysarumSimulation";

vi.mock("../../src/sim/modes/PhysarumSimulation", () => ({
  probeSwarm: vi.fn(),
}));
afterEach(() => vi.unstubAllGlobals());

function panel(ids = ["fluid", "physarum"]) {
  const fields = Object.fromEntries(
    ["context", "pressure", "float", "size", "mode", "blend"].map((id) => [
      `${id}-support`,
      { dataset: {} as Record<string, string>, textContent: "" },
    ]),
  );
  vi.stubGlobal("document", { getElementById: (id: string) => fields[id] });
  const options = ids.map((value) => ({
    value,
    text: value,
    dataset: {} as Record<string, string>,
    disabled: false,
  }));
  const menu = { options, length: options.length, value: "fluid" };
  const warning = { hidden: true, textContent: "" };
  const support = new DeviceSupport(
    menu as unknown as HTMLSelectElement,
    warning as HTMLElement,
  );
  const gl = {
    MAX_TEXTURE_SIZE: 1,
    getParameter: (key: number) => (key === 1 ? 4096 : 0),
    getExtension: (key: string) =>
      key === "EXT_color_buffer_float" ? {} : null,
  } as unknown as WebGL2RenderingContext;
  return {
    support,
    gl,
    menu,
    warning,
    field: (key: string) => {
      const output = fields[`${key}-support`];
      if (!output) throw new Error(key);
      return output;
    },
  };
}

it("reports verified modes and precision only until loss or rejection", () => {
  const { support, gl, menu, warning, field } = panel();
  support.inspect(gl);
  expect(field("context").textContent).toBe("Available");
  expect(field("size").textContent).toBe(
    "4096 px · export up to 2048 px per side",
  );
  expect(field("blend").textContent).toBe("R32F verified");
  expect(field("float").textContent).toBe("Verified");
  expect(field("mode").dataset.state).toBe("unchecked");
  expect(field("pressure").textContent).toBe("Not checked");
  support.accept("fluid", "R32F");
  expect(support.warningText).toBe("");
  support.accept("fluid", "R16F");
  expect(field("pressure").textContent).toBe("R16F");
  expect(support.warningText).toBe(" Using R16F pressure.");
  menu.value = "physarum";
  support.accept("physarum");
  expect(support.warningText).toBe("");
  support.reject("physarum", "allocation");
  expect(warning).toEqual({
    hidden: false,
    textContent: "physarum unavailable. allocation",
  });
  expect(field("mode").textContent).toBe(
    "fluid — Verified\nphysarum — Unavailable. allocation",
  );
  expect(field("mode").dataset.state).toBe("supported");
  menu.value = "fluid";
  expect(support.warningText).toContain("R16F");
  support.reject("fluid", "lost");
  expect(field("pressure").textContent).toBe("Fluid unavailable");
  expect(support.warningText).toBe("");
  expect(field("mode").dataset.state).toBe("unsupported");
  support.lost();
  expect(warning).toEqual({ hidden: true, textContent: "" });
  for (const id of ["context", "pressure", "float", "size", "mode", "blend"])
    expect(field(id).textContent).toBe("Waiting for graphics");
  expect(menu.options.map((o) => o.dataset.state)).toEqual([
    "temporarily-unavailable",
    "temporarily-unavailable",
  ]);
  support.inspect(gl);
  expect(support.failures.size).toBe(0);
  expect(field("mode").textContent).toBe(
    "fluid — Check on selection\nphysarum — Check on selection",
  );
  expect(menu.options.map((o) => o.disabled)).toEqual([false, false]);
});

it("explains missing prerequisites and isolates blend failures", () => {
  const { support, gl, menu, warning, field } = panel();
  support.inspect(null);
  expect(field("context").textContent).toBe("Unavailable");
  expect([...support.failures.values()]).toEqual([
    "WebGL2 unavailable",
    "WebGL2 unavailable",
  ]);
  expect(warning.textContent).toBe(
    "No simulation available. Retry or open the CPU demo.",
  );
  support.inspect({
    ...gl,
    getExtension: () => null,
  } as WebGL2RenderingContext);
  expect(field("float").textContent).toBe("Float targets unavailable");
  expect([...support.failures.values()]).toEqual([
    "Float targets unavailable",
    "Float targets unavailable",
  ]);
  vi.mocked(probeSwarm)
    .mockImplementationOnce(() => {
      throw new Error("no blend");
    })
    .mockImplementationOnce(() => {
      throw null;
    });
  support.inspect(gl);
  expect(field("blend").textContent).toBe("no blend");
  expect(menu.options.map((o) => o.disabled)).toEqual([false, true]);
  support.accept("fluid", "R32F");
  expect(field("float").textContent).toBe("Verified");
  support.inspect(gl);
  expect(field("blend").textContent).toBe("Blend check failed");
  expect(() => report("invalid", { state: "unchecked", reason: "" })).toThrow(
    "Missing support field invalid",
  );
});

it("verifies float rendering independently of pressure and blending", () => {
  const { support, gl, field } = panel([
    "fluid",
    "grayscott",
    "physarum",
    "lsystem",
  ]);
  vi.mocked(probeSwarm).mockImplementationOnce(() => {
    throw new Error("no blend");
  });
  support.inspect(gl);
  support.accept("lsystem");
  expect(field("float").dataset.state).toBe("unchecked");
  support.accept("grayscott");
  expect(field("float").dataset.state).toBe("supported");
  expect(field("pressure").dataset.state).toBe("unchecked");
});
