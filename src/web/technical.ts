import { NAMES } from "../shared/names.ts";
import { priorSessions, type RatingReport } from "../shared/strength.ts";
import { dailyRange, percentChange } from "../shared/series.ts";
import type { History } from "../shared/types.ts";
import { direction, el, signed } from "./format.ts";
import type { Panel } from "./panels.ts";

const intervals = ["Now", "1 week", "1 month", "6 months", "1 year"];

export function technicalPanel(getRatings: () => RatingReport, index: () => Promise<History | null>): Panel {
  return {
    id: "technical",
    title: "Technical",
    async render(root, { symbol, history, error }) {
      const bars = history?.bars;
      const last = bars?.at(-1);
      if (!bars || !last) return root.append(el("p", error ?? "Waiting for daily prices…"));
      const changes = el("dl");
      for (const [name, back] of [["1 day", 1], ["1 week", 5], ["1 month", 21], ["3 months", 63], ["6 months", 126], ["1 year", 252]] as const) {
        const before = bars.at(-1 - back);
        const value = before && before.close > 0 ? percentChange(last.close, before.close) : null;
        changes.append(el("dt", name), el("dd", signed(value), { class: direction(value) }));
      }
      root.append(el("h3", "Price change · " + last.time), changes);
      const range = dailyRange(bars);
      root.append(el("h3", NAMES.range.name), el("p", range === null ? "—" : `${range.toFixed(1)}% of the price`));
      const report = getRatings();
      const benchmark = (await index())?.bars ?? [];
      if (!root.isConnected) return;
      const table = el("table");
      table.createTHead().insertRow().append(el("th", "As of", { class: "text" }), el("th", "RS line"), el("th", NAMES.strength12.name));
      const body = table.createTBody();
      const prices = new Map(bars.map(b => [b.time, b.close]));
      const closes = new Map(benchmark.map(b => [b.time, b.close]));
      const dates = report ? [report.date, ...report.prior.map(p => p.date)]
        : [0, ...priorSessions].map(n => benchmark.at(-1 - n)?.time);
      dates.forEach((date, i) => {
        const close = date && prices.get(date);
        const base = date && closes.get(date);
        const rank = i === 0 ? report?.ratings[symbol]?.months12 : report?.prior[i - 1]?.ranks[symbol];
        const label = el("td", intervals[i], { class: "text" });
        label.append(el("br"), el("small", date ?? "—"));
        body.insertRow().append(label, el("td", close && base ? (close / base).toPrecision(4) : "—"), el("td", String(rank ?? "—")));
      });
      root.append(el("h3", "RS line and RS Rating"), table);
    },
  };
}
