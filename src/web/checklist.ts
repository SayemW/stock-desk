// The Checklist panel: the stock on the chart against a list of rules, one of ours or a saved screen.
import { IN, ruleKey, meets, pack, overPeriod } from "../shared/measures.ts";
import { yearKey, type StockValues, type Rule } from "../shared/measure-types.ts";
import { READY_LISTS } from "../shared/ready-lists.ts";
import { own } from "./keep.ts";
import { describe, checklistValue } from "./screen-rules.ts";
import { api } from "./api.ts";
import { YEAR } from "./eps-mark.ts";
import { el } from "./format.ts";
import { aFund } from "./fund-word.ts";
import { section, wideButton } from "./panel-parts.ts";
import type { Panel, Stock } from "./panels.ts";
import { setsOf } from "./run-screen.ts";
import { groupScreens, lastScreenDates, openScreen } from "./screen-list.ts";
import { goneFrom, readScreens, type SavedScreen } from "./stored-screens.ts";

/** One row a rule: the mark, the rule, and what the stock has. */
export function checked(rules: Rule[], values: StockValues["values"]) {
  const list = el("ul", "", { class: "checks" });
  let count = 0;
  for (const rule of rules) {
    const value = values[ruleKey(rule)] ?? null, met = meets(rule, value);
    if (met) count++;
    const [mark, said, look] = value === null ? ["–", "No figure", ""] : met ? ["✓", "Met", "up"] : ["×", "Not met", "down"];
    const row = el("li", "", typeof value === "number" ? { title: String(value) } : {});
    row.append(el("i", mark, { class: look, role: "img", "aria-label": said, title: said }), el("span", describe(rule).replace(/ · (?=[≥≤])/, " ")), el("b", value === null ? "—" : (values[yearKey(rule.measure)] ? YEAR : "") + checklistValue(rule, value)));
    list.append(row);
  }
  return { list, count };
}

/** Said only where the days differ: usually they're all the same. */
function dates(id: string, day: string | null, chart?: string) {
  const screen = lastScreenDates.get(id);
  return [
    ...(chart && chart !== day ? [`Ratings and figures of ${day ?? "—"}, chart to ${chart}.`] : []),
    ...(screen && screen !== day ? [`This screen last ran on ${screen}.`] : []),
  ].map((text) => el("p", text));
}

function pickerFor(screens: SavedScreen[]) {
  const picker = el("select", "", { "aria-label": "List of rules", class: "wide" });
  const ready = el("optgroup", "", { label: "Ready-made" });
  ready.append(...READY_LISTS.map((l) => new Option(l.name, l.id)));
  picker.append(ready);
  groupScreens(picker, screens);
  const known = [...READY_LISTS, ...screens], chosen = own.getItem("checklist");
  picker.value = known.find((l) => l.id === chosen)?.id ?? READY_LISTS[0]!.id;
  return picker;
}

async function result(stock: Stock, { id, rules }: Pick<SavedScreen, "id" | "rules">, active: () => boolean): Promise<HTMLElement[]> {
  if (!stock.history) return [el("p", stock.error ?? "Waiting for prices…")];
  const [{ asOf, values }, sets] = await Promise.all([api<StockValues>(`values/${encodeURIComponent(stock.symbol)}`), setsOf(rules, active, [id])]);
  const series = pack(stock.history.bars);
  for (const rule of rules) {
    if (rule.measure === IN) values[ruleKey(rule)] = sets[rule.of!]!.includes(stock.symbol);
    if (rule.n && rule.unit) values[ruleKey(rule)] = overPeriod(series, rule.measure, rule.n, rule.unit);
  }
  const { list, count } = checked(rules, values);
  return [...(rules.length ? section(`${count} of ${rules.length} met`, list) : []), ...dates(id, asOf, stock.history.bars.at(-1)?.time)];
}

export const checklist: Panel = {
  id: "checklist",
  title: "Checklist",
  render(root, stock) {
    if (stock.symbol.startsWith("^")) return void root.append(el("p", "An index has no ratings to check. Choose a stock."));
    let screens: SavedScreen[] = [], unread = false;
    try {
      screens = readScreens();
    } catch {
      unread = true;
    }
    const picker = pickerFor(screens), results = el("div", "", { "aria-live": "polite" });
    results.append(el("p", "Checking…"));
    root.append(picker, results, wideButton("Make your own list", () => openScreen()));
    if (unread) root.append(el("p", "Your saved screens can't be read in this browser."));
    let request = 0;
    const draw = async () => {
      const mine = ++request, chosen = [...READY_LISTS, ...screens].find((s) => s.id === picker.value)!, active = () => mine === request;
      const gone = goneFrom(chosen, screens);
      const found = await result(stock, chosen, active).catch((error: Error) => error);
      if (!active()) return;
      const show = (parts: HTMLElement[]) => results.replaceChildren(...(gone ? [el("p", gone)] : []), ...parts);
      if (!(found instanceof Error)) return show(found);
      const fund = await aFund(stock.symbol);
      if (!active()) return;
      if (fund) root.replaceChildren(el("p", `${fund} has no ratings to check. Choose a stock.`));
      else show([el("p", found.message)]);
    };
    picker.onchange = () => {
      own.setItem("checklist", picker.value);
      void draw();
    };
    return draw();
  },
};
