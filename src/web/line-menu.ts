// What the menu of the chart's lines holds: those on the chart, a search over all there are, and a screen of settings for each.
import { added, AVERAGES, canAdd, drawnAs, fitting, found, isAverage, isFound, KIND_NAMES, kindOf, loadMore, MOST, MOST_PANES, titleOf, usual, type KindName, type Input } from "../shared/indicators.ts";
import { PLACES, READY, type Indicator } from "../shared/lines.ts";
import { OURS, type Own } from "./chart-colours.ts";
import { el } from "./format.ts";
import { colourOf, swatch } from "./line-colours.ts";

/** What the chart can also write or draw, each off until it's switched on. */
const EXTRAS = { splits: "Splits and the first trading day", selling: "Heavy selling, on an index", volume: "Average volume, 50 bars" };
const WIDTHS = ["Thin", "Medium", "Thick"];

interface Menu {
  colors: Pick<Own, "short" | "long">;
  now(): Indicator[];
  choose(next: Indicator[]): void;
  has(extra: string): boolean;
  switchExtra(extra: string): void;
}

const button = (text: string, act: () => void, title = "") => {
  const made = el("button", text, { type: "button", ...(title && { title, "aria-label": title }) });
  made.onclick = act;
  return made;
};
function select(choices: readonly string[], at: number, chosen: (at: number) => void) {
  const made = el("select");
  made.append(...choices.map((name, i) => el("option", name, { value: String(i) })));
  made.value = String(at);
  made.onchange = () => chosen(Number(made.value));
  return made;
}
/** A number is taken as soon as it's one that fits, and put within its limits when the field is left. */
function numberField(kind: KindName, place: number, { min, max, step, start }: Input, value: number, chosen: (value: number) => void) {
  const made = el("input", "", { type: "number", min: String(min), max: String(max), step: String(step), value: String(value) });
  let last = value;
  const take = (next: number) => { if (next !== last) chosen(last = next); };
  made.oninput = () => { if (fitting(kind, place, made.valueAsNumber) === made.valueAsNumber) take(made.valueAsNumber); };
  made.onchange = () => {
    take(fitting(kind, place, made.valueAsNumber) ?? start);
    made.value = String(last);
  };
  return made;
}
function setting(name: string, field: HTMLElement) {
  const label = el("label", "", { class: "setting" });
  // Or a list's choices would be part of its name.
  field.setAttribute("aria-label", name);
  label.append(el("span", name), field);
  return label;
}

const find = ({ now }: Menu, at: number) => now().find((i) => i.color === at);
const without = ({ now, choose }: Menu, at: number) => choose(now().filter((i) => i.color !== at));

/** What can be put on whose name has the words looked for. `put` is called with how the list is then, the new one last. */
function offers(menu: Menu, query: string, put: (next: Indicator[]) => void): HTMLElement[] {
  const missing = READY.filter((ready) => !find(menu, ready.color) && isFound(query, ready.kind, titleOf(ready))).map((ready) => button(titleOf(ready), () => put([...menu.now(), ready])));
  const kinds = found(query).map((kind) => {
    const { name, short } = kindOf(kind)!, add = button(name, () => put(added(menu.now(), kind)));
    if (short !== name) add.append(" ", el("small", short));
    add.disabled = !canAdd(menu.now(), kind);
    return add;
  });
  return missing.length + kinds.length ? [...missing, ...kinds] : [el("p", "None by that name.")];
}

function switches({ has, switchExtra }: Menu): HTMLElement {
  const box = el("div", "", { class: "extras" });
  box.append(...Object.entries(EXTRAS).map(([extra, name]) => {
    const input = el("input", "", { type: "checkbox" }), label = el("label", name);
    input.checked = has(extra);
    input.onchange = () => switchExtra(extra);
    label.prepend(input);
    return label;
  }));
  return box;
}

/** A row for each setting of a line. `set` changes it. */
function fieldsOf(one: Indicator, colors: Menu["colors"], set: (how: (one: Indicator) => Indicator) => void): HTMLElement[] {
  const { kind } = one, known = kindOf(kind), notes = [known?.only && "Only drawn within the day.", known?.note].filter((note) => !!note);
  const fields = (known?.inputs ?? []).map((input, place) => {
    const take = (value: number) => set((i) => ({ ...i, values: i.values.with(place, value) })), value = one.values[place]!;
    return setting(input.name, input.choices ? select(input.choices, value, take) : numberField(kind, place, input, value, take));
  });
  if (isAverage(one)) fields.unshift(setting("Type", select(AVERAGES.map((k) => kindOf(k)!.name), AVERAGES.indexOf(kind), (to) => set((i) => ({ ...i, kind: AVERAGES[to]! })))));
  const colour = el("input", "", { type: "color", value: colourOf(one, colors) });
  colour.oninput = () => set((i) => ({ ...i, paint: colour.value }));
  const width = select(WIDTHS, (one.width ?? 1) - 1, (to) => set((i) => ({ ...i, width: to ? (to + 1) as 2 | 3 : undefined })));
  const styles = el("p");
  void loadMore([one]).then(() => { styles.textContent = drawnAs(one); }, () => {});
  return [...fields, setting("Colour", colour), setting("Line", width), styles, ...notes.map((note) => el("p", note!))];
}

/** Returns what shows the menu, or the settings of the line at a place. */
export function makeLineMenu(list: HTMLElement, menu: Menu) {
  const { colors, now, choose } = menu;

  function row(indicator: Indicator) {
    const name = titleOf(indicator), at = indicator.color, line = el("div", "", { class: "row" });
    const gear = button("⚙", () => settings(at), `Settings: ${name}`), remove = button("×", () => {
      without(menu, at);
      all();
    }, `Remove ${name}`);
    gear.dataset["at"] = String(at);
    line.append(swatch(colourOf(indicator, colors)), el("span", name), gear, remove);
    return line;
  }

  function all() {
    const rows = now().map(row), search = el("input", "", { type: "search", placeholder: `Search ${KIND_NAMES.length} indicators`, "aria-label": "Search indicators" }), adds = el("div", "", { class: "adds" });
    const look = () => adds.replaceChildren(...offers(menu, search.value.trim(), (next) => {
      choose(next);
      settings(next.at(-1)!.color);
    }));
    search.oninput = look;
    look();
    const full = now().length === MOST ? `There can be ${MOST} lines at most.` : !canAdd(now(), "sma") ? `Beside the 50- and 200-day averages there can be ${PLACES.length} lines at most.`
      : canAdd(now(), "rsi") ? "" : `There can be ${MOST_PANES} strips under the prices at most.`;
    list.replaceChildren(el("b", "On the chart"), ...(rows.length ? rows : [el("p", "Only the prices.")]), search, adds, ...(full ? [el("p", full)] : []), switches(menu));
  }

  function settings(at: number) {
    const one = find(menu, at);
    if (!one) return all();
    const title = el("b", titleOf(one)), head = el("div", "", { class: "row" }), foot = el("div", "", { class: "row foot" });
    const set = (how: (one: Indicator) => Indicator) => {
      choose(now().map((i) => (i.color === at ? how(i) : i)));
      title.textContent = titleOf(find(menu, at)!);
    };
    const back = () => {
      all();
      list.querySelector<HTMLElement>(`[data-at="${at}"]`)?.focus();
    };
    head.append(button("←", back, "Back to all lines"), title);
    foot.append(button("Remove", () => {
      without(menu, at);
      all();
    }), button("Usual settings", () => {
      // In our own colour, also where the old menu for colours had another for it.
      set((i) => {
        const next = usual(i), paint = colourOf(next, OURS);
        return paint === colourOf(next, colors) ? next : { ...next, paint };
      });
      settings(at);
    }), button("Done", back));
    list.replaceChildren(head, ...fieldsOf(one, colors, set), foot);
    list.querySelector<HTMLElement>(".setting > :is(input, select)")!.focus();
  }

  return (at?: number) => (at === undefined ? all() : settings(at));
}
