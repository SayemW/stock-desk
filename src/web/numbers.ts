import type { CompanyNumbers, EpsNumbers } from "../shared/company-numbers.ts";
import { api } from "./api.ts";
import { ADJ, officially } from "./eps-mark.ts";
import { amount, dayText, el, signed } from "./format.ts";
import { officialKey, type StockValues } from "../shared/measure-types.ts";
import { noneOf } from "./fund-word.ts";
import type { Panel } from "./panels.ts";

const fixed = (x: number | null, digits = 1) => (x === null ? "—" : x.toFixed(digits));
const percent = (x: number | null) => (x === null ? "—" : `${x.toFixed(1)}%`);
const money = (x: number | null, currency?: string) => (x === null ? "—" : `${currency ? `${currency} ` : "$"}${amount(x)}`);

export const numbersPanel: Panel = {
  id: "numbers",
  title: "Numbers",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (symbol.startsWith("^")) return root.append(el("p", "An index has no company figures."));
    const waiting = el("p", "Getting the company's figures…");
    root.append(waiting);
    try {
      const asked = encodeURIComponent(symbol);
      const [found, measured] = await Promise.all([
        api<CompanyNumbers | null>(`company/${asked}`),
        // Only for the comparison with other companies, so the rest shows without it.
        api<StockValues>(`values/${asked}`).catch(() => null),
      ]);
      waiting.remove();
      const against = measured?.values.peVsMarket, official = measured?.values[officialKey("peVsMarket")];
      if (found) show(root, found, typeof against === "number" ? against : null, typeof official === "number" ? official : null);
      else root.append(el("p", "SEC has no figures for it."));
    } catch (error) {
      waiting.textContent = await noneOf(symbol, "company figures", error);
    }
  },
};

const yearsText = (years: CompanyNumbers["yearsUp"] | undefined) => (years ? `${years.up} of ${years.of}` : "—");

/** What says that a number rests on adjusted or on estimated earnings, and for the pointer the one by official ones. */
function marksOf({ official = {}, epsEstimated }: CompanyNumbers) {
  const texts = { priceEarnings: fixed(official.priceEarnings ?? null), epsGrowth: signed(official.epsGrowth ?? null), yearsUp: yearsText(official.yearsUp) };
  return {
    by: (value: number | null, key: keyof EpsNumbers) => (value === null ? "" : key in official ? ADJ : epsEstimated ? "~" : ""),
    title: (key: keyof EpsNumbers) => (key in official ? officially(texts[key]) : ""),
  };
}

/** Its line stands under what the margin is of. */
function netMargin({ netMargin: margin, isYearMargin }: CompanyNumbers): Record<"quarter" | "year", [string, string][]> {
  const line: [string, string][] = [["Net margin", percent(margin)]];
  return isYearMargin ? { quarter: [], year: line } : { quarter: line, year: [] };
}

const sharesText = ({ day, isYahoo }: NonNullable<CompanyNumbers["sharesDay"]>) => (isYahoo ? `Shares as of ${dayText(day)}, from Yahoo` : `Shares from the report filed ${dayText(day)}`);

/** What stands under all the lists. */
const notesOf = ({ currency, byYear }: CompanyNumbers, isEstimated: boolean) => [
  currency && `Reports in ${currency}: no P/E or price to sales, as the price is in dollars`,
  (byYear.eps || byYear.sales) && "† from fiscal years",
  isEstimated && "~ from estimated earnings: profit over the share count",
].filter((text) => !!text) as string[];

function show(container: HTMLElement, numbers: CompanyNumbers, peVsMarket: number | null, officialVsMarket: number | null) {
  const list = (title: string, rows: [label: string, value: string, title?: string][]) => {
    if (!rows.length) return;
    const dl = el("dl");
    for (const [label, value, title] of rows) dl.append(el("dt", label), el("dd", value, title ? { title } : {}));
    container.append(el("h3", title), dl);
  };
  const { by, title } = marksOf(numbers);
  list("Value", [
    ["Market value", money(numbers.marketValue)],
    ["Shares", numbers.shares === null ? "—" : amount(numbers.shares)],
    ["Price / earnings", by(numbers.priceEarnings, "priceEarnings") + fixed(numbers.priceEarnings), title("priceEarnings")],
    ["P/E vs big companies", peVsMarket === null ? "—" : `${by(peVsMarket, "priceEarnings")}${fixed(peVsMarket, 2)}×`, officialVsMarket === null ? "" : officially(`${fixed(officialVsMarket, 2)}×`)],
    ["Price / sales", fixed(numbers.priceSales)],
    ["Dividend yield", percent(numbers.dividendYield)],
    ["Beta", fixed(numbers.beta, 2)],
  ]);
  // Under this list, as the market value and price to sales go by it too.
  if (numbers.sharesDay) container.append(el("p", sharesText(numbers.sharesDay)));
  list("Growth over 3 years", [
    ["EPS, a year", by(numbers.epsGrowth, "epsGrowth") + signed(numbers.epsGrowth) + (numbers.byYear.eps && numbers.epsGrowth !== null ? " †" : ""), title("epsGrowth")],
    ["Sales, a year", signed(numbers.salesGrowth) + (numbers.byYear.sales && numbers.salesGrowth !== null ? " †" : "")],
    ["Years EPS rose", (numbers.official?.yearsUp ? ADJ : "") + yearsText(numbers.yearsUp), title("yearsUp")],
  ]);
  const { quarter, year } = netMargin(numbers);
  list("Latest quarter", quarter);
  list("Last fiscal year", [
    ["Gross margin", percent(numbers.grossMargin)],
    ["Operating margin", percent(numbers.operatingMargin)],
    ...year,
    ["Return on equity", percent(numbers.returnOnEquity)],
    ["Cash from operations", money(numbers.operatingCashFlow, numbers.currency)],
    ["Long-term debt", money(numbers.longTermDebt, numbers.currency)],
    ["Debt / equity", fixed(numbers.debtToEquity, 2)],
  ]);
  container.append(...notesOf(numbers, by(numbers.priceEarnings, "priceEarnings") === "~" || by(numbers.epsGrowth, "epsGrowth") === "~").map((text) => el("p", text)));
}
