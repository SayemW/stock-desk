import { dailyRange, lastFullDay, priceFigures } from "./series.ts";
import type { Bar, Row } from "./types.ts";

export const fields = {
  epsChange: "Quarterly GAAP EPS YoY (%)",
  salesChange: "Quarterly sales YoY (%)",
  price: "Price ($)",
  change: "Daily change (%)",
  volume: "Full-day volume (shares)",
  volumeVsAverage: "Full-day volume vs 50-day (%)",
  offHigh: "Off 52-week high (%, ≤ 0)",
  range: "Average daily range, 21 days (% of price)",
  yearChange: "1 year (%)",
};

export interface Rule {
  field: keyof typeof fields;
  op: ">=" | "<=";
  value: number;
}

export type Growth = Pick<Row, "epsChange" | "salesChange"> & { end: string | null };

export const needsGrowth = (rules: Rule[]) =>
  rules.some(r => r.field === "epsChange" || r.field === "salesChange");

export const maxRules = 20;

export function validRules(input: unknown): input is Rule[] {
  return Array.isArray(input) && input.length > 0 && input.length <= maxRules && input.every(r =>
    r && typeof r.field === "string" && Object.hasOwn(fields, r.field) &&
    (r.op === ">=" || r.op === "<=") && Number.isFinite(r.value)
  );
}

export function screenValues(bars: Bar[]) {
  return { ...priceFigures(bars), volume: lastFullDay(bars).volume, range: dailyRange(bars) };
}

export function matches(rule: Rule, value: number | null): boolean | null {
  if (value === null || !Number.isFinite(value)) return null;
  return rule.op === ">=" ? value >= rule.value : value <= rule.value;
}

/** Compare only stocks trading on the latest date in this snapshot. */
export function screenBuilder() {
  let asOf: string | null = null;
  const rows: (Row & { volume: number; range: number | null })[] = [];
  return {
    add(symbol: string, name: string, bars: Bar[]) {
      const day = bars.at(-1)?.time;
      if (!day || (asOf && day < asOf)) return;
      if (day !== asOf) {
        rows.length = 0;
        asOf = day;
      }
      rows.push({ symbol, name, ...screenValues(bars), epsChange: null, salesChange: null });
    },
    run(rules: Rule[], growth?: Map<string, Growth>) {
      const candidates = growth ? rows.map(row => ({ ...row, ...growth.get(row.symbol) })) : rows;
      const eligible = candidates.filter(row => rules.every(rule => Number.isFinite(row[rule.field])));
      return {
        asOf,
        covered: rows.length,
        eligible: eligible.length,
        rows: eligible.filter(row => rules.every(rule => matches(rule, row[rule.field]))),
      };
    },
  };
}
