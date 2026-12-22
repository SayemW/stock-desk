// The News panel: recent headlines, a filter, and a switch to mark their days on the chart.
import { isGroup } from "../shared/industry.ts";
import type { Headline } from "../shared/types.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";
import { own } from "./keep.ts";
import type { Panel } from "./panels.ts";

/** `mark` is told which days of which stock to mark: none when the switch is off. */
export function newsPanel(mark: (symbol: string, days: string[]) => void): Panel {
  let marking = own.getItem("news-marks") === "on";
  let marked = "";
  return {
    id: "news",
    closed: () => mark(marked, []),
    title: "News",
    symbolOnly: true,
    async render(root, { symbol }) {
      if (!symbol) return;
      if (isGroup(symbol)) return root.append(el("p", "A group has no headlines of its own. Choose one of its stocks."));
      root.append(el("p", "Getting headlines…"));
      try {
        const headlines = await api<Headline[]>(`news/${encodeURIComponent(symbol)}`);
        // The stock or panel may have changed while they were on the way.
        if (!root.isConnected) return;
        const filter = el("input", "", { type: "search", placeholder: "Filter headlines", "aria-label": "Filter headlines" });
        const toggle = el("input", "", { type: "checkbox" });
        toggle.checked = marking;
        const label = el("label");
        label.append(toggle, " Mark on the chart");
        const list = el("ul", "", { class: "news" });
        const show = () => {
          const words = filter.value.trim().toLowerCase();
          const found = headlines.filter((h) => `${h.title} ${h.publisher}`.toLowerCase().includes(words));
          list.replaceChildren(
            ...found.map((h) => {
              const item = el("li");
              item.append(el("a", h.title, { href: h.link, target: "_blank", rel: "noopener noreferrer" }), el("small", `${h.publisher} · ${h.day}`));
              return item;
            }),
          );
          if (!found.length) list.append(el("li", headlines.length ? "None match." : "No recent headlines."));
          marked = symbol;
          mark(symbol, marking ? found.map((h) => h.day) : []);
        };
        filter.oninput = show;
        toggle.onchange = () => {
          marking = toggle.checked;
          own.setItem("news-marks", marking ? "on" : "off");
          show();
        };
        root.replaceChildren(filter, label, list, el("p", "Only recent headlines, gathered by Yahoo Finance from their publishers."));
        show();
      } catch (error) {
        root.replaceChildren(el("p", (error as Error).message));
      }
    },
  };
}
