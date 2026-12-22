import type { Grades } from "../shared/combined.ts";
import { letter } from "../shared/company-ratings.ts";
import { el } from "./format.ts";

export function showGrades(root: HTMLElement, symbol: string, report: Grades | null) {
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
    el("p", "The EPS rating ranks every company by three growths in GAAP earnings per share: the latest quarter on a year before (weight 2), the quarter before that on a year before (1), and the yearly rate over three years, or two (2), taken from the latest four quarters against the same four then, or from fiscal years where quarters are missing. A company without that yearly rate (too short a record, or a loss at its start) counts as a third of the way up on it. Each counts by where it stands among all companies; a company with a loss over its last year (four quarters, or where fewer are reported its latest fiscal year or quarter) has its score halved. After a loss, change is measured against the size of that loss. Sales uses the latest quarter’s growth on a year before, from a positive value. Net margin and return on equity divide annual net income by annual sales and year-end equity respectively. Both require positive denominators. We exclude quarters ending over 200 days ago and fiscal years ending over 550 days ago."),
    el("p", "Each measure ranks from 1 to 99 across stocks with available figures. Ties share the midpoint. Sales, margin and ROE use A (81–99), B (61–80), C (41–60), D (21–40) and E (1–20). A dash means insufficient data."));
  root.append(el("h2", "Company ratings"));
  const strength = report.strength;
  if (strength) {
    const group = strength.industry[symbol] ?? "—";
    const combined = strength.combined[symbol] ?? "—";
    root.append(el("div", `Industry ${group} · Combined ${combined}`));
    details.append(
      el("p", "Industry ranks our own groups by the 6-month return of their stocks, weighted by company size (see the Industry panel). We scale group positions from 1 to 99, strongest at 99."),
      el("p", `Combined ranks ${strength.count.toLocaleString()} stocks as of ${strength.date}. 12M relative strength counts a third, the EPS rating a third, the industry rating a sixth, and the business a sixth: the average of the sales, margin and return-on-equity ranks a company has (33 with none). The first three are required.`),
    );
  }
  root.append(table);
  // Say why there is no earnings rating, where there is none.
  const why = report.unrated?.[symbol];
  if (why) root.append(el("p", `No EPS rating: ${why}.`));
  else if (ranks?.earnings == null) root.append(el("p", "No EPS rating: SEC's data for this company isn't matched or has no figures."));
  root.append(details);
}
