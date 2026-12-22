import type { CompanyNumbers } from "../shared/company-numbers.ts";
import { api } from "./api.ts";
import { amount, el, signed } from "./format.ts";
import { INDEXES } from "../shared/market.ts";
import type { StockValues } from "../shared/measure-types.ts";
import type { Panel } from "./panels.ts";

const fixed = (x: number | null, digits = 1) => (x === null ? "—" : x.toFixed(digits));
const percent = (x: number | null) => (x === null ? "—" : `${x.toFixed(1)}%`);
const money = (x: number | null, currency?: string) => (x === null ? "—" : `${currency ? `${currency} ` : "$"}${amount(x)}`);

export const numbersPanel: Panel = {
  id: "numbers",
  title: "Numbers",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (INDEXES.some((i) => i.symbol === symbol)) return root.append(el("p", "An index has no company figures."));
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
      const against = measured?.values.peVsMarket;
      if (found) show(root, found, typeof against === "number" ? against : null);
      else root.append(el("p", "SEC has no figures for it."));
    } catch (error) {
      waiting.textContent = (error as Error).message;
    }
  },
};

function show(container: HTMLElement, numbers: CompanyNumbers, peVsMarket: number | null) {
  const list = (title: string, rows: [string, string][]) => {
    const dl = el("dl");
    for (const [label, value] of rows) dl.append(el("dt", label), el("dd", value));
    container.append(el("h3", title), dl);
  };
  const up = numbers.yearsUp;
  /** A mark on what rests on estimated earnings. */
  const by = (value: number | null) => (numbers.epsEstimated && value !== null ? "~" : "");
  list("Value", [
    ["Market value", money(numbers.marketValue)],
    ["Shares", numbers.shares === null ? "—" : amount(numbers.shares)],
    ["Price / earnings", by(numbers.priceEarnings) + fixed(numbers.priceEarnings)],
    ["P/E vs big companies", peVsMarket === null ? "—" : `${by(peVsMarket)}${fixed(peVsMarket, 2)}×`],
    ["Price / sales", fixed(numbers.priceSales)],
    ["Dividend yield", percent(numbers.dividendYield)],
    ["Beta", fixed(numbers.beta, 2)],
  ]);
  list("Growth over 3 years", [
    ["EPS, a year", by(numbers.epsGrowth) + signed(numbers.epsGrowth) + (numbers.byYear.eps && numbers.epsGrowth !== null ? " †" : "")],
    ["Sales, a year", signed(numbers.salesGrowth) + (numbers.byYear.sales && numbers.salesGrowth !== null ? " †" : "")],
    ["Years EPS rose", up ? `${up.up} of ${up.of}` : "—"],
  ]);
  list("Last fiscal year", [
    ["Gross margin", percent(numbers.grossMargin)],
    ["Operating margin", percent(numbers.operatingMargin)],
    ["Net margin", percent(numbers.netMargin)],
    ["Return on equity", percent(numbers.returnOnEquity)],
    ["Cash from operations", money(numbers.operatingCashFlow, numbers.currency)],
    ["Long-term debt", money(numbers.longTermDebt, numbers.currency)],
    ["Debt / equity", fixed(numbers.debtToEquity, 2)],
  ]);
  if (numbers.currency) container.append(el("p", `Reports in ${numbers.currency}: no P/E or price to sales, as the price is in dollars`));
  if (numbers.byYear.eps || numbers.byYear.sales) container.append(el("p", "† from fiscal years"));
  if (by(numbers.priceEarnings) || by(numbers.epsGrowth)) container.append(el("p", "~ from estimated earnings: profit over the share count"));
}
