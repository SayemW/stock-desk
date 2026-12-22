import { letter, type CompanyRatings } from "../shared/company-ratings.ts";
import { el } from "./format.ts";

export function showGrades(root: HTMLElement, symbol: string, report: CompanyRatings | null) {
  root.replaceChildren();
  if (!report) return;
  const ranks = report.ranks[symbol];
  const table = el("table");
  const head = table.createTHead().insertRow();
  const values = table.createTBody().insertRow();
  const counts = table.tBodies[0].insertRow();
  head.append(el("th", "Metric", { class: "text" }));
  values.append(el("td", "Rating", { class: "text" }));
  counts.append(el("td", "Ranked", { class: "text" }));
  for (const [key, title] of [["earnings", "EPS"], ["sales", "Sales"], ["margin", "Margin"], ["roe", "ROE"]] as const) {
    const rank = ranks?.[key] ?? null;
    head.append(el("th", title));
    values.append(el("td", key === "earnings" ? String(rank ?? "—") : letter(rank)));
    counts.append(el("td", report.counts[key].toLocaleString()));
  }
  const details = el("details");
  details.append(el("summary", "How company ratings work"),
    el("p", "EPS and sales use the latest quarter’s year-over-year growth, with a positive prior value. EPS is GAAP. Net margin and return on equity divide annual net income by annual sales and year-end equity respectively. Both require positive denominators. We exclude quarters ending over 200 days ago and fiscal years ending over 550 days ago."),
    el("p", "Each measure ranks from 1 to 99 across stocks with available figures. Ties share the midpoint. Sales, margin and ROE use A (81–99), B (61–80), C (41–60), D (21–40) and E (1–20). A dash means insufficient data."));
  root.append(el("h2", "Company ratings"), table, details);
}
