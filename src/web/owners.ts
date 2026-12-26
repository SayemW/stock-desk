// The Owners panel: how many funds hold the stock, how much of the company they have, and which hold most.
import type { OwnersShown } from "../shared/owners.ts";
import { api } from "./api.ts";
import { amount, direction, el, month } from "./format.ts";
import { noneOf } from "./fund-word.ts";
import { section } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";

const PART = "How much of the fund this stock is";
const part = (percent: number | null) => (percent === null ? "—" : `${percent.toFixed(1)}%`);

function byQuarter({ quarters }: OwnersShown) {
  const table = el("table");
  table.createTHead().insertRow().append(el("th", "Quarter to", { class: "text" }), el("th", "Funds"), el("th", "Of the company", { title: "The part of all its shares that these funds hold" }));
  const body = table.createTBody();
  for (const { day, funds, held, all } of quarters) {
    const row = body.insertRow();
    row.title = `${all.toLocaleString()} funds reported`;
    row.append(el("td", month(day), { class: "text" }), el("td", funds?.toLocaleString() ?? "—"), el("td", part(held)));
  }
  return table;
}

/** Shares in the quarters compared, oldest first: green where the fund bought, red where it sold. */
function holder({ name, percent, shares }: OwnersShown["largest"][number], days: string[]) {
  const item = el("li"), row = el("div"), numbers = el("div", "", { class: "shares" });
  row.append(el("span", name, { class: "name", title: name }), el("span", percent < 0.1 ? "<0.1%" : part(percent), { title: PART }));
  shares.forEach((n, i) => {
    const before = shares[i + 1], change = before === undefined ? 0 : n - before;
    const did = change ? `, ${Math.abs(change).toLocaleString()} ${change > 0 ? "bought" : "sold"}` : "";
    numbers.prepend(el("span", n ? amount(n) : "0", { class: direction(change), title: `${month(days[i]!)}: ${n.toLocaleString()} shares${did}` }));
  });
  item.append(row, numbers);
  return item;
}

function largest({ largest: funds, quarters }: OwnersShown) {
  const days = quarters.slice(0, funds[0]!.shares.length).map((q) => q.day), list = el("ul", "", { class: "holders" });
  const head = el("li", "", { class: "head" }), named = el("div"), months = el("div", "", { class: "shares" });
  named.append(el("span", "Fund, and its shares", { class: "name" }), el("span", "Part of fund", { title: PART }));
  for (const day of days) months.prepend(el("span", month(day)));
  head.append(named, months);
  list.append(head, ...funds.map((f) => holder(f, days)));
  return list;
}

const SOURCE = "From the funds' own reports to SEC. Mutual funds and ETFs only: hedge funds, pension funds and insiders aren't in it. A new quarter comes about three months after its end.";

export const ownersPanel: Panel = {
  id: "owners",
  title: "Owners",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (symbol.startsWith("^")) {
      root.append(el("p", "An index has no owners. Choose a stock."));
      return;
    }
    try {
      const shown = await api<OwnersShown>(`owners/${encodeURIComponent(symbol)}`);
      if (!shown.quarters.length) root.append(el("p", "The first count of the funds isn't here yet. It comes by itself with the data of one of the next nights."));
      else if (shown.quarters.every((q) => q.funds === null)) root.append(el("p", "No fund reported this stock, or its ticker couldn't be told from their reports."));
      else root.append(...section("Funds holding it", byQuarter(shown)), ...(shown.largest.length ? section("Largest holders", largest(shown)) : []));
      root.append(el("p", SOURCE));
    } catch (error) {
      root.append(el("p", await noneOf(symbol, "owners here", error)));
    }
  },
};
