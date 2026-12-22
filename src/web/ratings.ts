// The small block over the chart: the fiscal years on its left, the ratings on its right, one short
// line each. What needs a sentence shows while the pointer rests on the figure it belongs to.
import type { BulkStatus } from "../server/bulk.ts";
import type { StockValues, Value } from "../shared/measure-types.ts";
import { NAMES } from "../shared/names.ts";
import { isMarked } from "../shared/shown-eps.ts";
import type { Financials, Period } from "../shared/types.ts";
import { changeText, epsTitle, markOf } from "./eps-mark.ts";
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

/** The short name, and the whole one for the pointer where they differ. */
const called = (id: keyof typeof NAMES) => ({ label: NAMES[id].short, ...(NAMES[id].name !== NAMES[id].short && { title: NAMES[id].name }) });

/** One line of the ratings: its label, the value, and what the pointer brings up. */
export interface RatingLine {
  label: string;
  value: string;
  title?: string;
}

/** The ratings. `noEarnings` says why a company has no rating for its earnings. */
export function ratingLines(v: StockValues["values"], noEarnings = ""): RatingLine[] {
  const earnings: RatingLine = { ...called("earnings"), value: rank(v.earnings) };
  if (earnings.value === "—" && noEarnings) earnings.title = `No ${NAMES.earnings.name}: ${noEarnings}.`;
  return [
    { ...called("strength12"), value: rank(v.strength12) },
    { label: `${NAMES.strength6.short} / ${NAMES.strength3.short}`, value: `${rank(v.strength6)} / ${rank(v.strength3)}`, title: "6-month and 3-month RS Rating" },
    { ...called("combined"), value: rank(v.combined) },
    earnings,
    { ...called("industryRating"), value: rank(v.industryRating) },
    { ...called("pressure"), value: grade(v.pressure) },
    { ...called("business"), value: grade(v.business) },
    { ...called("steadiness"), value: rank(v.steadiness), title: `${NAMES.steadiness.name}: 1 for the steadiest earnings, 99 for the least steady; none after a loss` },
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
    const { label, value } = line, title = [line.title, unknown(line) && note].filter(Boolean).join(". ");
    const about: Record<string, string> = title ? { title } : {};
    list.append(el("dt", label, about), el("dd", value, about));
  }
  root.replaceChildren(list);
}

/** How many fiscal years the block has room for. */
const YEARS = 7;

/** The reports that SEC's data lacks among the years shown, a sentence each. */
export function lacking({ years, missing }: Financials): string {
  const since = years.at(-YEARS)?.end ?? "";
  return (missing ?? []).filter((r) => r.end >= since)
    .map((r) => `SEC's data lacks the ${r.form} for ${month(r.end)} (filed ${r.filed}).`).join("\n");
}

/** One year's row; `unit` stands before the sales in the title. */
function yearCells(p: Period, unit: string): HTMLElement[] {
  const sales = p.sales === null ? "" : `Sales ${unit}${amount(p.sales)}`;
  const about = epsTitle(p), title: Record<string, string> = about ? { title: about } : {};
  return [
    el("td", month(p.end)),
    el("td", p.eps === null ? "—" : markOf(p) + p.eps.toFixed(2), title),
    el("td", changeText(p), { class: direction(p.epsChange), ...title }),
    el("td", signed(p.salesChange), { class: direction(p.salesChange), ...(sales && { title: sales }) }),
  ];
}

export function showYears(root: HTMLElement, figures: Financials | string) {
  if (typeof figures === "string") return root.replaceChildren(...(figures ? [remark(figures)] : []));
  if (figures.note) return root.replaceChildren(remark(figures.note));
  const gaps = lacking(figures);
  const adjusted = figures.years.slice(-YEARS).some(isMarked);
  const table = el("table");
  table.createTHead().insertRow().append(
    el("th", gaps ? "Year to *" : "Year to", gaps ? { title: gaps } : {}),
    el("th", figures.currency ? `EPS, ${figures.currency}` : "EPS", { title: `${adjusted ? "Earnings per share: the company's adjusted ones where it says adj., else the official (GAAP) ones" : "Official (GAAP) earnings per share"}. ~ marks an estimate: profit over the share count` }),
    el("th", "Change", { title: "Change in EPS from the year before. L marks one from a loss, in percent of that loss" }),
    el("th", "Sales", { title: "Change in sales from the year before" }),
  );
  const body = table.createTBody(), unit = figures.currency ? `${figures.currency} ` : "$";
  for (const p of figures.years.slice(-YEARS)) body.insertRow().append(...yearCells(p, unit));
  root.replaceChildren(table);
}
