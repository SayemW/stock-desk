// Every rating at a glance: one line each, beside the chart, with the fiscal years next to them.
import type { BulkStatus } from "../server/bulk.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import type { Financials } from "../shared/types.ts";
import { amount, direction, el, month, signed } from "./format.ts";

export function ratingsMessage(status: BulkStatus): string {
  if (status.complete) return "Prices are ready, but rankings are unavailable.";
  if (status.running) return "Rankings will appear after the full price download.";
  const pending = status.expected - status.loaded - status.noData;
  if (pending <= 0) return "Waiting for the stock list.";
  return `Rankings need a complete download. ${pending.toLocaleString()} of ${status.expected.toLocaleString()} stocks pending.`;
}

const rank = (v: Value) => (typeof v === "number" ? String(v) : "—");
const grade = (v: Value) => (typeof v === "string" ? v : "—");
const change = (v: Value) => signed(typeof v === "number" ? v : null);
const ratio = (v: Value, digits: number) => (typeof v === "number" ? v.toFixed(v >= 100 ? 0 : digits) : "—");

/** The label, the value as text, and a class for its color. */
function lines(v: StockValues["values"]): [string, string, string?][] {
  const growth = (value: Value) => [change(value), direction(typeof value === "number" ? value : null)] as const;
  /** A mark on what rests on estimated earnings. */
  const by = (value: Value) => (v.epsEstimated && value !== null ? "~" : "");
  const [epsGrowth, color] = growth(v.epsGrowth!);
  return [
    ["Combined", rank(v.combined!)],
    ["Earnings", rank(v.earnings!)],
    ["Industry group", rank(v.industryRating!)],
    ["Buying / selling", grade(v.pressure!)],
    ["Sales and profits", grade(v.business!)],
    ["Earnings steadiness", rank(v.steadiness!)],
    ["EPS growth, 3 years", by(v.epsGrowth!) + epsGrowth, color],
    ["Sales growth, 3 years", ...growth(v.salesGrowth!)],
    ["P/E", by(v.priceEarnings!) + ratio(v.priceEarnings!, 1)],
    ["P/E vs big companies", typeof v.peVsMarket === "number" ? `${by(v.peVsMarket)}${ratio(v.peVsMarket, 2)}×` : "—"],
  ];
}

/** Price strength: the 12-month rating large, the shorter ones right under it. */
function strengthLines(v: StockValues["values"]): HTMLElement[] {
  return [
    el("dt", "Strength, 12 months", { class: "main" }), el("dd", rank(v.strength12!), { class: "main" }),
    el("dt", "3 months", { class: "under" }), el("dd", rank(v.strength3!)),
    el("dt", "6 months", { class: "under" }), el("dd", rank(v.strength6!)),
  ];
}

/**
 * `values` is null while they're on the way, and a message where there are none to have. `note` says
 * why ratings are missing, if they are.
 */
export function showRatings(root: HTMLElement, values: StockValues | string | null, note = "", noEarnings = "") {
  if (typeof values === "string") return root.replaceChildren(el("p", values));
  const list = el("dl");
  const known: StockValues["values"] = values?.values ?? {};
  list.append(...strengthLines(known));
  for (const [label, value, tone] of lines(known)) {
    const dd = el("dd", value, tone ? { class: tone } : {});
    if (label === "Earnings" && value === "—" && noEarnings) dd.title = `No earnings rating: ${noEarnings}.`;
    list.append(el("dt", label), dd);
  }
  root.replaceChildren(el("h2", "Ratings"), list, ...(note ? [el("p", note)] : []));
}

export function showYears(root: HTMLElement, figures: Financials | string) {
  if (typeof figures === "string") return root.replaceChildren(el("p", figures));
  if (figures.note) return root.replaceChildren(el("p", figures.note));
  const table = el("table");
  const head = table.createTHead().insertRow();
  for (const h of ["Year to", "EPS", "Change", "Sales"]) head.append(el("th", h));
  const body = table.createTBody();
  for (const p of figures.years.slice(-5).reverse()) {
    const row = body.insertRow();
    const sales = p.sales === null ? "" : `Sales $${amount(p.sales)}`;
    row.append(
      el("td", month(p.end)),
      el("td", p.eps === null ? "—" : (p.epsEstimated ? "~" : "") + p.eps.toFixed(2)),
      el("td", signed(p.epsChange), { class: direction(p.epsChange) }),
      el("td", signed(p.salesChange), { class: direction(p.salesChange), ...(sales && { title: sales }) }),
    );
  }
  const missing = (figures.missing ?? []).filter((r) => r.end >= (figures.years.at(-5)?.end ?? ""));
  root.replaceChildren(el("h2", "Fiscal years · GAAP EPS, changes"), table, ...missing.map((r) =>
    el("p", `SEC's data lacks the ${r.form} for ${month(r.end)} (filed ${r.filed}).`)));
}
