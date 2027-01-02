// Preview incomplete edits locally. Only validated, committed stops reach the brush.
import * as v from "valibot";
import { download } from "./download";
import {
  fromHex,
  type Gradient,
  gradientSchema,
  palette,
  palettes,
  readPreset,
  sampleGradient,
  toHex,
  writePreset,
} from "./gradient";

function field<T extends HTMLElement = HTMLElement>(
  root: ParentNode,
  selector: string,
) {
  const el = root.querySelector<T>(selector);
  if (!el) throw new Error(`Missing gradient control ${selector}`);
  return el;
}

export function gradientEditor(panel: HTMLFieldSetElement, commit: () => void) {
  const select = field<HTMLSelectElement>(panel, "select");
  const ramp = field<HTMLElement>(panel, "#ramp");
  const rows = field<HTMLElement>(panel, "#stops");
  const template = field<HTMLTemplateElement>(panel, "template");
  const status = field<HTMLElement>(panel, "#gradient-status");
  const add = field<HTMLButtonElement>(panel, "#add-stop");
  const file = field<HTMLInputElement>(panel, "#preset-file");
  for (const name of Object.keys(palettes)) select.add(new Option(name, name));
  select.value = "Aurora";
  let current = palette("Aurora");
  let importId = 0;

  function preview(g: Gradient) {
    ramp.style.backgroundImage =
      "linear-gradient(to right, " +
      g.stops.map((s) => `${toHex(s.rgb)} ${s.position * 100}%`).join(", ") +
      ")";
  }
  function replace(g: Gradient) {
    current = g;
    render();
    commit();
  }
  function render() {
    status.textContent = "";
    preview(current);
    rows.replaceChildren();
    add.disabled = current.stops.length >= 8;
    current.stops.forEach(({ position, rgb }, i) => {
      const row = field(template.content, ".stop").cloneNode(
        true,
      ) as HTMLElement;
      rows.append(row);
      const pos = field<HTMLInputElement>(row, '[type="number"]');
      const hex = field<HTMLInputElement>(row, '[type="text"]');
      const picker = field<HTMLInputElement>(row, '[type="color"]');
      const remove = field<HTMLButtonElement>(row, "button");
      const stop = `stop ${i + 1}`;
      pos.setAttribute("aria-label", `Position of ${stop}`);
      hex.setAttribute("aria-label", `Hex color of ${stop}`);
      picker.setAttribute("aria-label", `Pick color of ${stop}`);
      remove.setAttribute("aria-label", `Remove ${stop}`);
      pos.value = String(position);
      pos.readOnly = remove.disabled =
        i === 0 || i === current.stops.length - 1;
      picker.value = hex.value = toHex(rgb);

      function edit(field: HTMLInputElement, save: boolean) {
        const draft = structuredClone(current);
        const target = draft.stops[i];
        const original = current.stops[i];
        if (!target || !original) return;
        try {
          if (field === pos) target.position = pos.valueAsNumber;
          else target.rgb = fromHex(field.value);
          const result = v.safeParse(gradientSchema, draft, {
            abortEarly: true,
          });
          if (!result.success) throw new Error(result.issues[0].message);
          preview(draft);
          if (!save) return;
          current = draft;
          status.textContent = "";
          commit();
        } catch (error) {
          preview(current);
          if (!save) return;
          status.textContent =
            field === pos
              ? `Position of ${stop}. ${(error as Error).message}`
              : `Hex color of ${stop}. ${(error as Error).message}`;
        }
        const saved = current.stops[i] ?? original;
        pos.value = String(saved.position);
        picker.value = hex.value = toHex(saved.rgb);
      }
      for (const input of [pos, hex, picker]) {
        input.oninput = () => {
          // Even an incomplete draft supersedes a file that is still loading.
          importId++;
          edit(input, false);
        };
        input.onchange = () => edit(input, true);
      }
      remove.onclick = () => {
        replace({
          ...current,
          stops: current.stops.filter((_, index) => index !== i),
        });
        rows.querySelectorAll<HTMLInputElement>('[type="text"]')[i]?.focus();
      };
    });
  }
  add.onclick = () => {
    const stops = current.stops.slice();
    let index = 1,
      gap = 0,
      position = 0;
    for (let i = 1; i < stops.length; i++) {
      const start = stops[i - 1],
        end = stops[i];
      if (!start || !end) continue;
      const width = end.position - start.position;
      if (width > gap) {
        index = i;
        position = start.position + width / 2;
        gap = width;
      }
    }

    stops.splice(index, 0, {
      position,
      rgb: sampleGradient(current, position),
    });
    replace({ ...current, stops });
    rows.querySelectorAll<HTMLInputElement>('[type="number"]')[index]?.focus();
  };
  function reset() {
    if (!select.value) select.value = "Aurora";
    replace(palette(select.value as keyof typeof palettes));
  }
  select.onchange = reset;
  field<HTMLButtonElement>(panel, "#reset-stops").onclick = reset;
  field<HTMLButtonElement>(panel, "#export-preset").onclick = () =>
    download(writePreset(current), "gradient.json");
  field<HTMLButtonElement>(panel, "#import-preset").onclick = () =>
    file.click();
  file.onchange = async () => {
    const chosen = file.files?.[0];
    if (!chosen) return;
    file.value = "";
    const request = ++importId;
    const previous = current;
    const stale = () => request !== importId || previous !== current;
    try {
      const imported = await readPreset(chosen);
      if (stale()) return;
      select.value = "";
      replace(imported);
      status.textContent = "Preset imported.";
    } catch (error) {
      if (stale()) return;
      status.textContent = `Cannot import preset. ${(error as Error).message}`;
    }
  };
  render();
  return () => current;
}
