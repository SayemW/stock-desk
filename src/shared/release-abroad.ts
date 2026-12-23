// Quarters of companies abroad, which file yearly reports with SEC but none of a quarter. Their releases have
// the quarter and that of the year before. What proves a figure is the year: four quarters in a row have to
// add up to the total that SEC's data has, which also says that the row, the unit and the currency are right.
import type { Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { isNamed, isOwn, latestNumber, rowsOf, sideOf, type Figures } from "./release-figures.ts";

/** What a row says of a quarter and of the same one a year before, as it's written there. */
export interface Pair { now: number; before: number; step: number }
export type Pairs = Record<keyof Figures, Pair[]>;
/** The pairs of the release of the quarter that ends about `end`. */
export interface Release { end: string; pairs: Pairs }

const WHAT = ["sales", "profit", "eps"] as const;

/** Every pair that a release has under the names of the figures. Which are meant, `provenBy` tells. */
export function pairsIn(tables: readonly Table[], end: string): Pairs {
  // A total without a label goes by what stands above its parts: "Revenue".
  const rows = tables.map(withCommas).flatMap(rowsOf).map((row) => ({ ...row, label: row.label || row.above })), latest = latestNumber(rows);
  const of = (what: keyof Figures) => rows.filter((row) => isNamed(row, what) && !isOwn(row)).flatMap((row): Pair[] => {
    const side = (name: "now" | "before") => row.cells.filter((c) => sideOf(c.heading, end, latest) === name).map((c) => c.amount);
    const [now] = side("now"), [before] = side("before");
    return now && before ? [{ now: now.value, before: before.value, step: Math.max(now.step, before.step) }] : [];
  });
  return Object.fromEntries(WHAT.map((what) => [what, unique(of(what))])) as Pairs;
}

/** "14 522" and "– 3 608", as the Swiss and others write. */
const SPACED = /^([-–—−(]?)\s?(\d{1,3}(?: \d{3})+)(?=\D|$)(?! \d)/;
const withCommas = ({ before, rows }: Table): Table => ({
  before, rows: rows.map((row) => row.map((c) => ({ ...c, text: c.text.replace(SPACED, (_, sign: string, digits: string) => sign + digits.replaceAll(" ", ",")) }))),
});

const unique = (pairs: readonly Pair[]) => [...new Map(pairs.map((p) => [`${p.now} ${p.before}`, p])).values()];

const SCALES = [1, 1e3, 1e6, 1e9];
/** A total proves little if it's only a few steps of rounding. */
const TELLING = 100;
/** The number of shares changes within a year, so that the quarters' earnings per share add up only nearly. */
const EPS_OFF = 0.015;

/** One reading of four quarters: a figure of each, oldest first, and what one is in the currency's units. */
export interface Year { figures: number[]; scale: number }

const combinations = (lists: readonly (readonly { value: number; step: number }[])[]) =>
  lists.reduce<{ value: number; step: number }[][]>((all, list) => all.flatMap((some) => list.map((one) => [...some, one])), [[]]);

/** The ways in which one figure of each quarter adds up to the year's total. */
export function addingUp(quarters: readonly (readonly { value: number; step: number }[])[], total: number, what: keyof Figures): Year[] {
  return combinations(quarters).flatMap((four) => (what === "eps" ? [1] : SCALES).flatMap((scale) => {
    const sum = four.reduce((s, q) => s + q.value, 0) * scale, room = four.reduce((s, q) => s + q.step, 0) * 0.501 * scale;
    const isTelling = Math.abs(total) >= (what === "eps" ? 20 : TELLING) * Math.max(...four.map((q) => q.step)) * scale;
    const off = what === "eps" ? Math.max(room, Math.abs(total) * EPS_OFF) : room * 2;
    return isTelling && Math.abs(sum - total) <= off ? [{ figures: four.map((q) => q.value * scale), scale }] : [];
  }));
}

const YEAR = 364.5, QUARTER = 91.1, NEAR = 12;
/** The release of the quarter that ended `back` quarters before a day. */
export const releaseAt = (releases: readonly Release[], day: string, back: number) =>
  releases.find((r) => Math.abs(daysBetween(r.end, day) - back * QUARTER) <= NEAR);

/** A year's four quarters, each as its own release or the one of a year later has it. */
export function quartersOf(releases: readonly Release[], yearEnd: string, what: keyof Figures) {
  return [3, 2, 1, 0].map((back) => {
    const own = releaseAt(releases, yearEnd, back)?.pairs[what].map((p) => ({ value: p.now, step: p.step })) ?? [];
    const later = releases.find((r) => Math.abs(daysBetween(yearEnd, r.end) - YEAR + back * QUARTER) <= NEAR)?.pairs[what].map((p) => ({ value: p.before, step: p.step })) ?? [];
    return [...new Map([...own, ...later].map((x) => [x.value, x])).values()];
  });
}
