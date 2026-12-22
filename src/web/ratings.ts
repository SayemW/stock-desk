import type { BulkStatus } from "../server/bulk.ts";
import type { RatingReport } from "../shared/ratings.ts";
import { el } from "./format.ts";

export function ratingsMessage(status: BulkStatus): string {
  if (status.complete) return "Prices are ready, but rankings are unavailable.";
  if (status.running) return "Rankings will appear after the full price download.";
  const pending = status.expected - status.loaded - status.noData;
  if (pending <= 0) return "Waiting for the stock list.";
  return `Rankings need a complete download. ${pending.toLocaleString()} of ${status.expected.toLocaleString()} stocks pending.`;
}

export function showRatings(root: HTMLElement, symbol: string, report: RatingReport, status: BulkStatus | null) {
  root.replaceChildren();
  if (!report) {
    if (status) root.append(el("h2", "Relative strength"), el("p", ratingsMessage(status)));
    return;
  }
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
  details.append(
    el("summary", "How ranks work"),
    el("p", "3M and 6M divide the latest close by the average close over 63 and 126 trading sessions, including the latest session."),
    el("p", "12M weights the return since 63 sessions ago at 40% and returns since 126, 189 and 252 sessions ago at 20% each."),
    el("p", "We use split-adjusted prices and S&P 500 trading dates. Each score ranks from 1 (lowest) to 99 (highest) among stocks with the required prices. Ties share the middle rank. A dash means missing prices or too few peers."),
  );
  root.append(el("h2", "Relative strength"), table, details);
}
