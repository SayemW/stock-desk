import { ruleKey, meets, pack, overPeriod } from "../shared/measures.ts";
import type { StockValues, Value, Rule } from "../shared/measure-types.ts";
import { describe } from "./screen-rules.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import type { Panel } from "./panels.ts";
import { groupScreens, lastScreenDates, readScreens } from "./screens.ts";

function showValue(value: Value) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  return typeof value === "number" ? value.toLocaleString(undefined, { maximumFractionDigits: 4 }) : value;
}

function details(rules: Rule[], values: StockValues["values"]) {
  const items = el("div");
  let count = 0;
  for (const rule of rules) {
    const value = values[ruleKey(rule)] ?? null;
    const met = meets(rule, value);
    if (met) count++;
    const text = value === null ? "Unavailable" : (met ? "Met" : "Missed") + " · " + showValue(value);
    items.append(el("h3", describe(rule)), el("div", text, { class: value === null ? "" : met ? "up" : "down" }));
  }
  return { items, count };
}

function dateLabel(id: string, day: string | null, chart?: string) {
  const screen = lastScreenDates.get(id);
  const label = el("p", "Checks · " + (day ?? "—"));
  if (screen && screen !== day) label.append(el("br"), "Last screen · " + screen);
  if (chart && chart !== day) label.append(el("br"), "Chart · " + chart);
  return label;
}

export const checklist: Panel = {
  id: "checklist",
  title: "Checklist",
  render(root, stock) {
    let screens;
    try {
      screens = readScreens();
    } catch {
      root.append(el("p", "Cannot read saved screens in this browser."));
      return;
    }
    if (!screens.length) {
      root.append(el("p", "Use Screens… in the table toolbar to save a set of rules first."));
      return;
    }
    const picker = el("select", "", { "aria-label": "Checklist screen" });
    groupScreens(picker, screens);
    const preferred = localStorage.getItem("checklist");
    picker.value = screens.find(s => s.id === preferred)?.id ?? screens[0].id;
    picker.style.width = "100%";
    const results = el("div", "", { "aria-live": "polite" });
    root.append(picker, results);
    let request = 0;
    const draw = async () => {
      const id = ++request;
      localStorage.setItem("checklist", picker.value);
      const { rules } = screens.find(s => s.id === picker.value)!;
      results.textContent = "Checking…";
      try {
        if (!stock.history) {
          results.textContent = stock.error ?? "Waiting for prices…";
          return;
        }
        const data = await api<StockValues>(`values/${encodeURIComponent(stock.symbol)}`);
        if (id !== request) return;
        const series = pack(stock.history.bars);
        for (const rule of rules) {
          if (rule.n && rule.unit) data.values[ruleKey(rule)] = overPeriod(series, rule.measure, rule.n, rule.unit);
        }
        const { items, count } = details(rules, data.values);
        const dates = dateLabel(picker.value, data.asOf, stock.history.bars.at(-1)?.time);
        results.replaceChildren(el("h3", `${count} of ${rules.length} met`), dates, items);
      } catch (error) {
        if (id === request) results.textContent = (error as Error).message;
      }
    };
    picker.onchange = draw;
    void draw();
  },
};
