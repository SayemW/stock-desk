// The figures filed under some tags, one for each period, and the quarters that only show as a difference.
import { credible, sharesSince, type CompanyFacts, type Fact } from "./facts.ts";
import { atScale } from "./thousandfold.ts";
import { withoutUnsplit } from "./unsplit.ts";
import type { Split } from "../shared/types.ts";

export interface Value {
  start: string;
  end: string;
  val: number;
  derived: boolean;
  /** Not filed, but the profit over the average number of shares; and so what is a difference with such a figure. */
  workedOut?: true;
  /** Not on the same footing as the shorter periods within it, so that no quarter comes from it. */
  apart?: true;
  /** The class of shares it is of, where more than one is listed: no difference is taken between two classes, or one and the whole company. */
  ofClass?: string;
  /** Of one class of shares, by the report's own file. */
  byClass?: true;
  /** As at a fact: no difference is taken between what is from before such a split and after it. */
  beforeSplit?: string;
}

const DAY = 86_400_000;
export const round = (x: number) => Math.round(x * 10_000) / 10_000;
export const days = (from: string, to: string) => (Date.parse(to) - Date.parse(from)) / DAY;
const valueOf = ({ start, end, val, ofClass, byClass, beforeSplit }: Fact, factor: number): Value => ({ start: start!, end, val: round(val / factor), derived: false, ...(ofClass && { ofClass }), ...(byClass && { byClass }), ...(beforeSplit && { beforeSplit }) });
// A quarter is 12 to 16 weeks for companies on 4-4-4 week calendars; a year is 52 or 53 weeks.
const isQuarter = (v: Value) => days(v.start, v.end) >= 75 && days(v.start, v.end) <= 120;
export const isYear = (v: Value) => days(v.start, v.end) >= 350 && days(v.start, v.end) <= 380;

/**
 * A year is what a year's report gives. In a quarter's report it's last year's first quarter under the wrong dates,
 * a year to a quarter's end, or a part of the company; left out, even where nothing else has those days.
 */
const isAside = (f: Fact) => !!f.start && days(f.start, f.end) >= 350 && /^10-Q/.test(f.form ?? "");

/** One value per period, on today's share count. */
export function collect(data: CompanyFacts, tags: string[], unit: string, splits: Split[] | null): Value[] {
  const periods = new Map<string, Value>();
  const currency = unit.endsWith("/shares") ? unit.slice(0, 3) : null;
  const scaled = credible(data, tags, unit).map((list) => (currency ? atScale(data, list, currency, splits ?? []) : list));
  for (const facts of scaled.map((list) => withoutUnsplit(list, splits ?? []))) {
    const latest = new Map<string, Fact>();
    for (const f of facts) {
      if (!f.start || isAside(f)) continue;
      const key = `${f.start} ${f.end}`;
      const seen = latest.get(key);
      // The latest filed goes first, so that restatements win.
      if (!seen || f.filed >= seen.filed) latest.set(key, f);
    }
    for (const [key, f] of latest) {
      if (periods.has(key)) continue;
      // Per-share values filed before a split are on the old share count.
      const factor = sharesSince(splits ?? [], f.filed);
      periods.set(key, valueOf(f, factor));
    }
  }
  return [...periods.values()];
}

/** Adds the quarters that only show as the difference of two running totals from the same start. */
export function withDerivedQuarters(values: Value[]): Value[] {
  const quarters = new Map(values.filter(isQuarter).map((v) => [v.end, v]));
  const byStart = Map.groupBy(values.filter((v) => !v.apart), (v) => `${v.start} ${v.ofClass ?? ""} ${v.beforeSplit ?? ""}`);
  for (const totals of byStart.values()) {
    totals.sort((a, b) => a.end.localeCompare(b.end));
    for (let i = 1; i < totals.length; i++) {
      const before = totals[i - 1]!;
      const after = totals[i]!;
      const next = new Date(Date.parse(before.end) + DAY).toISOString().slice(0, 10);
      const quarter: Value = {
        start: next, end: after.end, val: round(after.val - before.val), derived: true,
        ...(after.beforeSplit && { beforeSplit: after.beforeSplit }), ...((before.workedOut || after.workedOut) && { workedOut: true as const }),
      };
      if (isQuarter(quarter) && !quarters.has(after.end)) quarters.set(after.end, quarter);
    }
  }
  return [...quarters.values()];
}
