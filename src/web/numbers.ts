import type { CompanyNumbers } from "../shared/company-numbers.ts";
import { amount, el, signed } from "./format.ts";

const fixed = (x: number | null, digits = 1) => (x === null ? "—" : x.toFixed(digits));
const percent = (x: number | null) => (x === null ? "—" : `${x.toFixed(1)}%`);
const money = (x: number | null) => (x === null ? "—" : `$${amount(x)}`);

export function showNumbers(container: HTMLElement, numbers: CompanyNumbers | null) {
  container.replaceChildren();
  if (!numbers) return;
  const list = (title: string, rows: [string, string][]) => {
    const dl = el("dl");
    for (const [label, value] of rows) dl.append(el("dt", label), el("dd", value));
    container.append(el("h2", title), dl);
  };
  const up = numbers.yearsUp;
  list("Value", [
    ["Market value", money(numbers.marketValue)],
    ["Shares", numbers.shares === null ? "—" : amount(numbers.shares)],
    ["Price / earnings", fixed(numbers.priceEarnings)],
    ["Price / sales", fixed(numbers.priceSales)],
    ["Dividend yield", percent(numbers.dividendYield)],
    ["Beta", fixed(numbers.beta, 2)],
  ]);
  list("Growth over 3 years", [
    ["EPS, a year", signed(numbers.epsGrowth) + (numbers.byYear.eps && numbers.epsGrowth !== null ? " †" : "")],
    ["Sales, a year", signed(numbers.salesGrowth) + (numbers.byYear.sales && numbers.salesGrowth !== null ? " †" : "")],
    ["Years EPS rose", up ? `${up.up} of ${up.of}` : "—"],
  ]);
  list("Last fiscal year", [
    ["Gross margin", percent(numbers.grossMargin)],
    ["Operating margin", percent(numbers.operatingMargin)],
    ["Net margin", percent(numbers.netMargin)],
    ["Return on equity", percent(numbers.returnOnEquity)],
    ["Cash from operations", money(numbers.operatingCashFlow)],
    ["Long-term debt", money(numbers.longTermDebt)],
    ["Debt / equity", fixed(numbers.debtToEquity, 2)],
  ]);
  container.append(el("p", "Price / earnings and price / sales use the last four quarters (GAAP). Three-year growth compares those with the same four quarters three years before; † marks fiscal years, used where quarters are missing. Beta compares daily changes with the S&P 500 over two years. A dash means the figures aren't there; receipts for foreign shares have no market value here, as one isn't one share."));
}
