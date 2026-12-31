// Looks at the adjusted earnings for a human, after the releases are read in another way: what stands out can be
// a mistake of ours or simply so. Nothing is left out by them, and the page doesn't know them.
import type { DatabaseSync } from "node:sqlite";
import { named } from "./adjusted-behind.ts";
import { daysBetween } from "../src/shared/periods.ts";
import type { AdjustedEps, AdjustedQuarter, Period } from "../src/shared/types.ts";

const NEAR = 11, YEAR = 364.5;
const same = (a: number, b: number) => Math.abs(a - b) < 0.0051;
type Official = Pick<Period, "end" | "eps">;
type Shown = ReadonlyMap<string, AdjustedEps>;
const quartersOf = ({ quarters, older }: AdjustedEps) => [...quarters, ...older].sort((a, b) => b.end.localeCompare(a.end));

/** Full years smaller than the three quarters of them that are known, all three with a profit: is it the fourth quarter's? It can be a loss in the one missing. */
function smallYears(one: AdjustedEps): string[] {
  return one.years.flatMap((year) => {
    const three = quartersOf(one).filter((q) => daysBetween(q.end, year.end) >= -NEAR && daysBetween(q.end, year.end) < YEAR - NEAR * 3);
    const least = Math.min(...three.map((q) => q.now)), sum = three.reduce((all, q) => all + q.now, 0);
    return three.length === 3 && least > 0 && year.now < sum - least ? [year.end] : [];
  });
}

/** Figures without a year before that are the official one of that year, while the official one is another now. */
function ofYearBefore(list: readonly AdjustedQuarter[], official: readonly Official[]): string[] {
  const at = (end: string, back: number) => official.find((p) => Math.abs(daysBetween(p.end, end) - back) <= NEAR)?.eps ?? null;
  return list.flatMap((one) => {
    const now = at(one.end, 0), before = at(one.end, YEAR);
    return one.before === null && now !== null && before !== null && same(one.now, before) && !same(now, before) ? [one.end] : [];
  });
}

const threeAlike = (list: readonly AdjustedQuarter[]) => list.flatMap((q, i) => (i + 2 < list.length && [1, 2].every((n) => list[i + n]!.now === q.now) ? [q.end] : []));

type Figures = readonly Pick<AdjustedQuarter, "end" | "now">[];
const at = (list: Figures, end: string) => list.find((one) => Math.abs(daysBetween(one.end, end)) <= NEAR);

/** Whether all that's in both changed by one factor, as after a split: also the figures that stay as they are count, and with one of them it's none. */
function isScaled(lists: readonly (readonly [Figures, Figures])[]): boolean {
  const by = lists.flatMap(([was, is]) => was.flatMap((one) => { const now = at(is, one.end); return now && one.now ? [now.now / one.now] : []; }));
  return by.length > 1 && by.every((one) => one > 0 && Math.abs(one - 1) > 0.02 && Math.abs(one / by[0]! - 1) < 0.02);
}

/** The figures of `was` that are gone or have another value in `is`. With a newer one the oldest go by themselves. */
function moved(was: Figures, is: Figures, scaled: boolean): string[] {
  const ends = is.map((one) => one.end).sort(), came = ends.length > 0 && was.every((one) => daysBetween(one.end, ends.at(-1)!) > NEAR);
  return was.flatMap(({ end, now }) => {
    const there = at(is, end);
    if (!there) return came && end < ends[0]! ? [] : [`${end} ${now} gone`];
    return scaled || same(there.now, now) ? [] : [`${end} ${now} > ${there.now}`];
  });
}

/** Every company with a figure that was shown before and is gone or another now, each by name: none is cut off. */
function movedIn(before: Shown, now: Shown): string {
  const lines = [...before].flatMap(([symbol, was]) => {
    const is = now.get(symbol), quarters = [quartersOf(was), is ? quartersOf(is) : []] as const, years = [was.years, is?.years ?? []] as const, scaled = isScaled([quarters, years]);
    const all = [...moved(...quarters, scaled), ...moved(...years, scaled).map((one) => `year ${one}`)];
    return all.length ? [`    ${symbol}: ${all.join(", ")}`] : [];
  });
  return [`  companies with figures gone or changed since the last build: ${lines.length}`, ...lines].join("\n");
}

/** `before`: what was shown before the releases were read. `official`: a company's quarters and years as filed. */
export function looks(before: Shown, now: Shown, official: (symbol: string) => { quarters: readonly Official[]; years: readonly Official[] } | null): string {
  const found = (look: (one: AdjustedEps, symbol: string) => readonly string[]) => named([...now].flatMap(([symbol, one]) => {
    const ends = look(one, symbol);
    return ends.length ? [`${symbol} ${ends.join(" ")}`] : [];
  }));
  const lost = [...before.keys()].filter((symbol) => !now.has(symbol));
  return [
    "Adjusted earnings to look at, which may be right:",
    `  a year smaller than three of its quarters by more than one of them: ${found(smallYears)}`,
    `  equal to the official figure of the year before: ${found((one, symbol) => {
      const known = official(symbol);
      return known ? [...ofYearBefore(quartersOf(one), known.quarters), ...ofYearBefore(one.years, known.years)] : [];
    })}`,
    `  three quarters in a row the same: ${found((one) => threeAlike(quartersOf(one)))}`,
    `  had some before and none now: ${named(lost)}`,
    movedIn(before, now),
  ].join("\n");
}

/** The figures as filed, from the stored companies. */
export function officialIn(db: DatabaseSync): (symbol: string) => { quarters: Period[]; years: Period[] } | null {
  const find = db.prepare("SELECT data FROM companies WHERE symbol = ? AND data IS NOT NULL");
  return (symbol) => {
    const row = find.get(symbol);
    return row ? (JSON.parse(String(row.data)) as { quarters: Period[]; years: Period[] }) : null;
  };
}
