import { ruleKey, meets } from "../shared/measures.ts";
import type { ScreenResult } from "../shared/measure-types.ts";
import { describe } from "./screen-rules.ts";
import { post } from "./api.ts";
import { el } from "./format.ts";
import type { Panel } from "./panels.ts";
import { groupScreens, lastScreenDates, readScreens } from "./screens.ts";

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
        const data = await post<Omit<ScreenResult, "after" | "total">>("values", {
          symbols: [stock.symbol], ids: rules.map(ruleKey),
        });
        if (id !== request) return;
        const values = data.rows[0]?.values;
        if (!values) return results.replaceChildren(el("p", "No stored values for this stock."));
        const items = el("div");
        let count = 0;
        for (const rule of rules) {
          const value = values[ruleKey(rule)] ?? null;
          const met = meets(rule, value);
          if (met) count++;
          const shown = typeof value === "boolean" ? value ? "Yes" : "No"
            : typeof value === "number" ? value.toLocaleString(undefined, { maximumFractionDigits: 4 }) : value;
          items.append(el("h3", describe(rule)), el("div", value === null ? "Unavailable" :
            (met ? "Met" : "Missed") + " · " + shown, { class: value === null ? "" : met ? "up" : "down" }));
        }
        const day = lastScreenDates.get(picker.value);
        const chart = stock.history?.bars.at(-1)?.time;
        const dates = el("p", "Stored prices · " + (data.asOf ?? "—"));
        if (day && day !== data.asOf) dates.append(el("br"), "Last screen · " + day);
        if (chart && chart !== data.asOf) dates.append(el("br"), "Chart · " + chart);
        results.replaceChildren(el("h3", `${count} of ${rules.length} met`), dates, items);
      } catch (error) {
        if (id === request) results.textContent = (error as Error).message;
      }
    };
    picker.onchange = draw;
    void draw();
  },
};
