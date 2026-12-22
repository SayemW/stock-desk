import { fields, matches, screenValues } from "../shared/screens.ts";
import { el } from "./format.ts";
import type { Panel } from "./panels.ts";
import { groupScreens, readScreens } from "./screens.ts";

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
    const draw = () => {
      localStorage.setItem("checklist", picker.value);
      if (!bars?.length) return;
      const values = screenValues(bars);
      const { rules } = screens.find(s => s.id === picker.value)!;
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
      results.replaceChildren(el("p", `${count} of ${rules.length} met · chart prices through ${bars.at(-1)!.time}`), items);
    };
    picker.onchange = draw;
    draw();
  },
};
