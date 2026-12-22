import type { Financials, Period } from "../shared/types.ts";
import { amount, direction, el, month, signed } from "./format.ts";

function table(periods: Period[], label: (p: Period) => string) {
  const t = el("table");
  const head = t.createTHead().insertRow();
  for (const h of ["Ended", "GAAP EPS", "Change", "Sales $", "Change"]) head.append(el("th", h));
  const body = t.createTBody();
  for (const p of periods) {
    const row = body.insertRow();
    const cell = (text: string, className = "", title = "") => row.append(el("td", text, { class: className, ...(title && { title }) }));
    const derived = "Worked out from the year's total less the earlier quarters";
    cell(label(p));
    cell(p.eps === null ? "—" : `${p.eps.toFixed(2)}${p.epsDerived ? "*" : ""}`, "", p.epsDerived ? derived : "");
    cell(signed(p.epsChange), direction(p.epsChange));
    cell(p.sales === null ? "—" : `${amount(p.sales)}${p.salesDerived ? "*" : ""}`, "", p.salesDerived ? derived : "");
    cell(signed(p.salesChange), direction(p.salesChange));
  }
  return t;
}

export function showFigures(container: HTMLElement, figures: Financials | string) {
  if (typeof figures === "string") return container.replaceChildren(el("p", figures));
  if (figures.note) return container.replaceChildren(el("p", figures.note));
  const missing = (figures.missing ?? []).filter((r) => r.end >= (figures.quarters.at(-8)?.end ?? ""));
  container.replaceChildren(
    ...missing.map((r) =>
      el("p", `SEC's data lacks the figures of the ${r.form} for ${month(r.end)} (filed ${r.filed}), so some are missing here.`),
    ),
    el("h2", "Quarters"),
    table(figures.quarters.slice(-8).reverse(), (p) => month(p.end)),
    el("h2", "Fiscal years"),
    table(figures.years.slice(-5).reverse(), (p) => month(p.end)),
    el("p", "EPS is GAAP diluted earnings per share as filed, not the adjusted figure companies and analysts often quote. From SEC filings. * worked out as a difference of reported totals. Change is from a year before; none is shown from a loss."),
  );
}
