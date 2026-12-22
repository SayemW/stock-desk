// The Owners panel: how many funds hold the stock, how much of the company they have, and which hold most.
import type { OwnersShown } from "../shared/owners.ts";
import { api } from "./api.ts";
import { amount, direction, el, month } from "./format.ts";
import type { Panel } from "./panels.ts";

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
  const item = el("li"), row = el("div");
  row.append(el("span", name, { title: name }), el("span", percent < 0.1 ? "<0.1%" : part(percent), { title: "How much of the fund this stock is" }));
  const numbers = el("div");
  shares.forEach((n, i) => {
    const before = shares[i + 1], change = before === undefined ? null : n - before;
    const title = `${month(days[i]!)}: ${n.toLocaleString()} shares${change ? `, ${Math.abs(change).toLocaleString()} ${change > 0 ? "bought" : "sold"}` : ""}`;
    numbers.prepend(el("span", n ? amount(n) : "0", { class: direction(change), title }));
  });
  item.append(row, numbers);
  return item;
}

function largest({ largest: funds, quarters }: OwnersShown) {
  const days = quarters.slice(0, funds[0]!.shares.length).map((q) => q.day), list = el("ul", "", { class: "holders" });
  const head = el("li", "", { class: "head" }), months = el("div");
  const named = el("div");
  named.append(el("span", "Fund"), el("span", "Of the fund"));
  for (const day of days) months.prepend(el("span", month(day)));
  head.append(named, months);
  list.append(head, ...funds.map((f) => holder(f, days)));
  return list;
}

export const ownersPanel: Panel = {
  id: "owners",
  title: "Owners",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (symbol.startsWith("^")) {
      root.append(el("p", "An index has no owners. Choose a stock."));
      return;
    }
    const table = el("div", "", { "aria-busy": "true" }), funds = el("div");
    root.append(el("h3", "Funds holding it"), table, el("h3", "Largest holders"), funds,
      el("p", "From the funds' own reports to SEC (Form N-PORT), a new quarter about two months after its end. Mutual funds and ETFs only: hedge funds, pension funds and insiders aren't in it."));
    try {
      const shown = await api<OwnersShown>(`owners/${encodeURIComponent(symbol)}`);
      table.replaceChildren(shown.quarters.length ? byQuarter(shown) : el("p", "No quarter has been counted yet."));
      funds.replaceChildren(shown.largest.length ? largest(shown) : el("p", "None known."));
    } catch (error) {
      table.replaceChildren(el("p", (error as Error).message));
    } finally {
      table.removeAttribute("aria-busy");
    }
  },
};
