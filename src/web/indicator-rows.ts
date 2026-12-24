// What the list of indicators holds: a line for each that is on, and a button for each that can be added.
import { added, canAdd, fitting, KIND_NAMES, KINDS, type Indicator } from "../shared/indicators.ts";
import { el } from "./format.ts";
import { swatch } from "./indicator-picker.ts";

/** A box for each of an indicator's numbers; `set` is given the place and the value of one that changed. */
function inputsOf({ kind, values }: Indicator, set: (place: number, value: number) => void): HTMLElement[] {
  return KINDS[kind].inputs.map(({ name, start, min, max, step }, place) => {
    const input = el("input", "", { type: "number", min: String(min), max: String(max), step: String(step), value: String(values[place]) });
    input.onchange = () => {
      const value = fitting(kind, place, input.valueAsNumber) ?? start;
      input.value = String(value);
      set(place, value);
    };
    const label = el("label", name);
    label.append(input);
    return label;
  });
}

interface Choice {
  now(): Indicator[];
  choose(next: Indicator[]): void;
  /** Draws the button and the list once more. */
  again(): void;
}

export function fillIndicators({ rows, adds }: Record<"rows" | "adds", HTMLElement>, { now, choose, again }: Choice) {
  function row(indicator: Indicator) {
    const { name } = KINDS[indicator.kind], line = el("div", "", { class: "row" });
    const remove = el("button", "×", { type: "button", title: `Remove ${name}`, "aria-label": `Remove ${name}` });
    remove.onclick = () => {
      choose(now().filter((i) => i.color !== indicator.color));
      again();
    };
    // Its other numbers may have changed since the row was made.
    const inputs = inputsOf(indicator, (place, value) => choose(now().map((i) =>
      i.color === indicator.color ? { ...i, values: i.values.map((v, at) => (at === place ? value : v)) } : i)));
    line.append(swatch(indicator), el("span", name), ...inputs, remove);
    return line;
  }
  rows.replaceChildren(...now().map(row));
  adds.replaceChildren(...KIND_NAMES.map((kind) => {
    const add = el("button", `+ ${KINDS[kind].name}`, { type: "button" });
    add.disabled = !canAdd(now(), kind);
    add.onclick = () => {
      choose(added(now(), kind));
      again();
    };
    return add;
  }));
}
