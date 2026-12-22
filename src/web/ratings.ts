import type { RatingReport } from "../shared/ratings.ts";
import { el } from "./format.ts";

export function showRatings(root: HTMLElement, symbol: string, report: RatingReport) {
  root.replaceChildren();
  if (!report) return;
  const table = el("table");
  const head = table.createTHead().insertRow();
  const scores = table.createTBody().insertRow();
  const counts = table.tBodies[0]!.insertRow();
  head.append(el("th", report.date));
  scores.append(el("td", "Rank (1–99)"));
  counts.append(el("td", "Stocks ranked"));
  for (const key of ["months3", "months6", "months12"] as const) {
    head.append(el("th", key.slice(6) + "M"));
    scores.append(el("td", String(report.ratings[symbol]?.[key] ?? "—")));
    counts.append(el("td", report.counts[key].toLocaleString()));
  }
  const details = el("details");
  details.append(el("summary", "How ranks work"), el("p",
    "Higher is stronger. We compare split-adjusted price returns over 63, 126 and 252 S&P 500 sessions. Ties share the middle rank. A dash means missing prices or too few peers."));
  root.append(el("h2", "Relative strength"), table, details);
}
