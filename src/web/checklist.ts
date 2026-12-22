import { fields, matches, screenValues, needsGrowth, type Growth } from "../shared/screens.ts";
import { api } from "./api.ts";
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
    const bars = stock.history?.bars;
    if (!bars?.length) {
      results.append(el("p", stock.error ?? (bars ? "No prices available." : "Loading prices…")));
    }
    let request = 0;
    const draw = async () => {
      const id = ++request;
      localStorage.setItem("checklist", picker.value);
      if (!bars?.length) return;
      const { rules } = screens.find(s => s.id === picker.value)!;
      let growth: Growth | null = null;
      if (needsGrowth(rules)) {
        results.textContent = "Checking cached figures…";
        growth = await api<Growth | null>(`growth/${encodeURIComponent(stock.symbol)}`).catch(() => null);
        if (id !== request) return;
      }
      const values = { ...screenValues(bars), epsChange: growth?.epsChange ?? null, salesChange: growth?.salesChange ?? null };
      let count = 0;
      const items = el("div");
      for (const rule of rules) {
        const value = values[rule.field];
        const met = matches(rule, value);
        if (met) count++;
        const op = rule.op === ">=" ? "≥" : "≤";
        const label = el("h3", `${fields[rule.field]} ${op} ${rule.value}`);
        const detail = met === null ? "Unavailable" :
          `${met ? "Met" : "Missed"} · ${value!.toLocaleString(undefined, { maximumFractionDigits: 4 })}`;
        items.append(label, el("div", detail, { class: met === null ? "" : met ? "up" : "down" }));
      }
      if (growth?.end) items.prepend(el("p", `Quarter ended ${growth.end}`));
      const chartDay = bars.at(-1)!.time;
      const screenDay = lastScreenDates.get(picker.value);
      const dates = el("p", `Chart · ${chartDay}`);
      if (screenDay) {
        dates.append(el("br"), `Last screen · ${screenDay}`);
        if (screenDay !== chartDay) dates.append(el("br"), el("strong", "Dates differ. Checks use chart prices."));
      }
      results.replaceChildren(el("h3", `${count} of ${rules.length} met`), dates, items);
    };
    picker.onchange = draw;
    draw();
  },
};
