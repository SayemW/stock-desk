// Quarters of companies abroad, which file yearly reports with SEC but none of a quarter. Their releases have
// the quarter and that of the year before. What proves a figure is the year: four quarters in a row have to
// add up to the total that SEC's data has, which also says that the row, the unit and the currency are right.
import type { Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { isNamed, isOwn, latestNumber, rowsOf, sideOf, type Figures } from "./release-figures.ts";

/** What a row says of a quarter and of the same one a year before, as it's written there. */
export interface Pair { label: string; now: number; before: number; step: number }
export type Pairs = Record<keyof Figures, Pair[]>;
/** The pairs of the release of the quarter that ends about `end`. */
export interface Release { end: string; pairs: Pairs }

const WHAT = ["sales", "profit", "eps"] as const;

/** Every pair that a release has under the names of the figures. Which are meant, `provenIn` tells. */
export function pairsIn(tables: readonly Table[], end: string): Pairs {
  // A total without a label goes by what stands above its parts: "Revenue".
  const rows = tables.map(withCommas).flatMap(rowsOf).map((row) => ({ ...row, label: row.label || row.above })), latest = latestNumber(rows);
  const of = (what: keyof Figures) => rows.filter((row) => isNamed(row, what) && !isOwn(row)).flatMap((row): Pair[] => {
    const side = (name: "now" | "before") => row.cells.filter((c) => sideOf(c.heading, end, latest) === name).map((c) => c.amount);
    const [now] = side("now"), [before] = side("before");
    return now && before ? [{ label: nameOf(row.label), now: now.value, before: before.value, step: Math.max(now.step, before.step) }] : [];
  });
  return Object.fromEntries(WHAT.map((what) => [what, unique(of(what))])) as Pairs;
}

/** "14 522" and "– 3 608", as the Swiss and others write. */
const SPACED = /^([-–—−(]?)\s?(\d{1,3}(?: \d{3})+)(?=\D|$)(?! \d)/;
const withCommas = ({ before, rows }: Table): Table => ({
  before, rows: rows.map((row) => row.map((c) => ({ ...c, text: c.text.replace(SPACED, (_, sign: string, digits: string) => sign + digits.replaceAll(" ", ",")) }))),
});

/** Without footnotes, units and punctuation, which change from one release to the next. */
const nameOf = (label: string) => label.toLowerCase().replace(/\([^)]*\)/g, " ").replace(/[^a-z]+/g, " ").trim();

const unique = (pairs: readonly Pair[]) => [...new Map(pairs.map((p) => [`${p.label} ${p.now} ${p.before}`, p])).values()];

const SCALES = [1, 1e3, 1e6, 1e9];
/** A total proves little if it's only a few steps of rounding. */
const TELLING = 100, TELLING_EPS = 20;
/** The number of shares changes within a year, so that the quarters' earnings per share add up only nearly. */
const EPS_OFF = 0.015;

interface Said { value: number; step: number }
/** Four quarters that add up, oldest first, in the currency's units, and how exactly they're given. */
interface Way { figures: number[]; step: number }

const combinations = (lists: readonly (readonly Said[])[]) =>
  lists.reduce<Said[][]>((all, list) => all.flatMap((some) => list.map((one) => [...some, one])), [[]]);

/** The ways in which one figure of each quarter adds up to the year's total. */
function addingUp(quarters: readonly (readonly Said[])[], total: number, isEps: boolean): Way[] {
  return combinations(quarters).flatMap((four) => (isEps ? [1] : SCALES).flatMap((scale) => {
    const step = Math.max(...four.map((q) => q.step)) * scale, sum = four.reduce((s, q) => s + q.value, 0) * scale;
    // Each of the four is rounded, and so is the total.
    const off = isEps ? Math.max(2.5 * step, Math.abs(total) * EPS_OFF) : 2.5 * step;
    const isProof = Math.abs(total) >= (isEps ? TELLING_EPS : TELLING) * step && Math.abs(sum - total) <= off;
    return isProof ? [{ figures: four.map((q) => q.value * scale), step }] : [];
  }));
}

const YEAR = 364.5, QUARTER = 91.1, NEAR = 12;
const isAt = (end: string, yearEnd: string, off: number) => Math.abs(daysBetween(yearEnd, end) - off) <= NEAR;

/** A year's four quarters under one name, each as its own release has it and as the one of a year later does. */
const quartersOf = (releases: readonly Release[], yearEnd: string, what: keyof Figures, label: string) => [3, 2, 1, 0].map((back) => {
  const said = (off: number, side: "now" | "before") => releases.filter((r) => isAt(r.end, yearEnd, off - back * QUARTER))
    .flatMap((r) => r.pairs[what].filter((p) => p.label === label).map((p) => ({ value: p[side], step: p.step })));
  return [...new Map([...said(0, "now"), ...said(YEAR, "before")].map((x) => [`${x.value} ${x.step}`, x])).values()];
});

/** One reading of them all, the most exact, if none of the others contradicts it. */
function agreed(ways: readonly Way[]): Way | null {
  const [best, ...others] = ways.toSorted((a, b) => a.step - b.step);
  return best && others.every((w) => w.figures.every((x, i) => Math.abs(x - best.figures[i]!) <= 1.01 * w.step)) ? best : null;
}

export interface Proven { end: string; now: number; before: number }
/** Why a year has no quarters: not all four are there, they don't add up, or they do in more ways than one. */
export type Why = "a quarter is missing" | "doesn't add up" | "several";

/**
 * The quarters whose year before is proven by its total, newest first: the one figure of a release is right because
 * the other in the same row is.
 */
export function provenIn(releases: readonly Release[], year: { end: string; total: number }, what: keyof Figures): Proven[] | Why {
  const labels = [...new Set(releases.flatMap((r) => r.pairs[what].map((p) => p.label)))];
  const lists = labels.map((label) => ({ label, quarters: quartersOf(releases, year.end, what, label) })).filter(({ quarters }) => quarters.every((q) => q.length));
  if (!lists.length) return "a quarter is missing";
  const ways = lists.flatMap(({ label, quarters }) => addingUp(quarters, year.total, what === "eps").map((way) => ({ ...way, label }))), best = agreed(ways);
  if (!best) return ways.length ? "several" : "doesn't add up";
  return releases.filter((r) => daysBetween(year.end, r.end) > NEAR).flatMap((r): Proven[] => {
    const back = [3, 2, 1, 0].findIndex((q) => isAt(r.end, year.end, YEAR - q * QUARTER)), before = best.figures[back];
    if (before === undefined) return [];
    const found = r.pairs[what].flatMap((p) => (what === "eps" ? [1] : SCALES).flatMap((scale) => (ways.some((w) => w.label === p.label) && Math.abs(p.before * scale - before) <= 0.501 * p.step * scale ? [{ now: p.now * scale, step: p.step * scale }] : [])));
    const [one, ...more] = found.toSorted((a, b) => a.step - b.step);
    return one && more.every((m) => Math.abs(m.now - one.now) <= 1.01 * m.step) ? [{ end: r.end, now: one.now, before }] : [];
  }).toSorted((a, b) => b.end.localeCompare(a.end));
}
