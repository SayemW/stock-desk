// The small block over the chart: the fiscal years on its left, the ratings on its right, one short
// line each. What needs a sentence shows while the pointer rests on the figure it belongs to.
import type { BulkStatus } from "../server/bulk.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import type { Financials, Period } from "../shared/types.ts";
import { amount, direction, el, month, signed } from "./format.ts";

export function ratingsMessage(status: BulkStatus): string {
  if (status.complete) return "Prices are ready, but rankings are unavailable.";
  if (status.running) return "Rankings will appear after the full price download.";
  const pending = status.expected - status.loaded - status.noData;
  if (pending <= 0) return "Waiting for the stock list.";
  return `Rankings need a complete download. ${pending.toLocaleString()} of ${status.expected.toLocaleString()} stocks pending.`;
}

const rank = (v?: Value) => (typeof v === "number" ? String(v) : "—");
const grade = (v?: Value) => (typeof v === "string" ? v : "—");

/** One line of the ratings: its label, the value, and what the pointer brings up. */
export interface RatingLine {
  label: string;
  value: string;
  title?: string;
}

/** The ratings, 12-month strength first. `noEarnings` says why a company has no earnings rating. */
export function ratingLines(v: StockValues["values"], noEarnings = ""): RatingLine[] {
  const earnings: RatingLine = { label: "Earnings", value: rank(v.earnings) };
  if (earnings.value === "—" && noEarnings) earnings.title = `No earnings rating: ${noEarnings}.`;
  return [
    { label: "Strength, 12 months", value: rank(v.strength12) },
    { label: "6 / 3 months", value: `${rank(v.strength6)} / ${rank(v.strength3)}`, title: "Strength over 6 and over 3 months" },
    { label: "Combined", value: rank(v.combined) },
    earnings,
    { label: "Industry group", value: rank(v.industryRating) },
    { label: "Buying / selling", value: grade(v.pressure) },
    { label: "Sales and profits", value: grade(v.business) },
    { label: "Steadiness", value: rank(v.steadiness), title: "How steadily earnings have grown" },
  ];
}

/** Whether a line has no figure at all. */
export const unknown = ({ value }: RatingLine) => /^[— /]+$/.test(value);

/** One line of text in the block, with the longer version for the pointer. */
const remark = (text: string, title = text) => el("p", text, { title });

/**
 * `values` is null while they're on the way, and a message where there are none to have. `note` says
 * why ratings are missing, if they are.
 */
export function showRatings(root: HTMLElement, values: StockValues | string | null, note = "", noEarnings = "") {
  if (typeof values === "string") return root.replaceChildren(remark(values));
  const lines = ratingLines(values?.values ?? {}, noEarnings);
  // Some ratings need no ranking. Where there isn't even one of those, a short line stands for all the dashes.
  if (values && note && lines.every(unknown)) return root.replaceChildren(remark("No ratings yet", note));
  const list = el("dl");
  for (const line of lines) {
    const { label, value } = line, title = line.title ?? (unknown(line) ? note : "");
    const about: Record<string, string> = title ? { title } : {};
    list.append(el("dt", label, about), el("dd", value, about));
  }
  root.replaceChildren(list);
}

/** How many fiscal years the block has room for. */
const YEARS = 5;

/** The reports that SEC's data lacks among the years shown, a sentence each. */
export function lacking({ years, missing }: Financials): string {
  const since = years.at(-YEARS)?.end ?? "";
  return (missing ?? []).filter((r) => r.end >= since)
    .map((r) => `SEC's data lacks the ${r.form} for ${month(r.end)} (filed ${r.filed}).`).join("\n");
}

/** One year's row; `unit` stands before the sales in the title. */
function yearCells(p: Period, unit: string): HTMLElement[] {
  const sales: Record<string, string> = p.sales === null ? {} : { title: `Sales ${unit}${amount(p.sales)}` };
  return [
    el("td", month(p.end)),
    el("td", p.eps === null ? "—" : (p.epsEstimated ? "~" : "") + p.eps.toFixed(2)),
    el("td", signed(p.epsChange), { class: direction(p.epsChange) }),
    el("td", signed(p.salesChange), { class: direction(p.salesChange), ...sales }),
  ];
}

export function showYears(root: HTMLElement, figures: Financials | string) {
  if (typeof figures === "string") return root.replaceChildren(...(figures ? [remark(figures)] : []));
  if (figures.note) return root.replaceChildren(remark(figures.note));
  const gaps = lacking(figures);
  const table = el("table");
  table.createTHead().insertRow().append(
    el("th", gaps ? "Year to *" : "Year to", gaps ? { title: gaps } : {}),
    el("th", figures.currency ? `EPS, ${figures.currency}` : "EPS", { title: "Official (GAAP) earnings per share. ~ marks an estimate: profit over the share count" }),
    el("th", "Change", { title: "Change in EPS from the year before" }),
    el("th", "Sales", { title: "Change in sales from the year before" }),
  );
  const body = table.createTBody(), unit = figures.currency ? `${figures.currency} ` : "$";
  for (const p of figures.years.slice(-YEARS).reverse()) body.insertRow().append(...yearCells(p, unit));
  root.replaceChildren(table);
}
