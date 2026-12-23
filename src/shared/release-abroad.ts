// Quarters of companies abroad, which file yearly reports with SEC but none of a quarter. Their releases have
// the quarter and that of the year before. What proves a figure is the year: four quarters in a row have to
// add up to the total that SEC's data has, which also says that the row, the unit and the currency are right.
// Many give no fourth quarter, but only the year. Then the three before it have to add up to the nine months.
import type { Table } from "./html-tables.ts";
import { daysBetween } from "./periods.ts";
import { isNamed, isOwn, latestNumber, rowsOf, sideOf, type Figures } from "./release-figures.ts";

/** What a row says of a quarter and of the same one a year before, as it's written there. */
export interface Pair { label: string; now: number; before: number; step: number }
export type Pairs = Record<keyof Figures, Pair[]>;
/** The pairs of the release of the quarter that ends about `end`. */
export interface Release { end: string; pairs: Pairs; /** Of the nine months up to that day, where it has them. */ nine: Pairs; /** And of the six. */ half?: Pairs }

/** A longer one is a sentence, not the name of a row. */
const LONGEST = 100;

/** Every pair that a release has under the names of the figures, of the quarter and of nine months. Which are meant, `provenIn` tells. */
export function releaseOf(tables: readonly Table[], end: string): Release {
  // A total without a label goes by what stands above its parts: "Revenue".
  const rows = tables.map(tidied).flatMap(rowsOf).map((row) => ({ ...row, label: row.label || row.above })), latest = latestNumber(rows);
  const pairs = (months: number) => (what: keyof Figures) => unique(rows.filter((row) => row.label.length <= LONGEST && isNamed(row, what) && !isOwn(row)).flatMap((row): Pair[] => {
    const side = (name: "now" | "before") => row.cells.find((c) => sideOf(c.heading, end, latest, months) === name)?.amount;
    const now = side("now"), before = side("before");
    return now && before ? [{ label: nameOf(row.label), now: now.value, before: before.value, step: Math.max(now.step, before.step) }] : [];
  }));
  const all = (of: (what: keyof Figures) => Pair[]): Pairs => ({ sales: of("sales"), profit: of("profit"), eps: of("eps") });
  return { end, pairs: all(pairs(3)), nine: all(pairs(9)), half: all(pairs(6)) };
}

/** "14 522" and "– 3 608", as the Swiss and others write. */
const SPACED = /^([-–—−(]?)\s?(\d{1,3}(?: \d{3})+)(?=\D|$)(?! \d)/;
const tidied = ({ before, rows }: Table): Table => ({
  before, rows: rows.map((row) => row.map((c) => ({ ...c, text: c.text.replace(SPACED, (_, sign: string, digits: string) => sign + digits.replaceAll(" ", ",")).replace(/\b9M\b/g, "Nine months") }))),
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
/** Quarters that add up, oldest first, in the currency's units, and how exactly they're given. */
interface Way { figures: number[]; step: number; scale: number; label: string }

/** With more mixes than this, as where each country has a row "Revenue", some would add up by chance. */
const MOST_MIXES = 200_000;
const isTooMany = (quarters: readonly (readonly Said[])[]) => quarters.reduce((product, q) => product * q.length, 1) > MOST_MIXES;

const combinations = (lists: readonly (readonly Said[])[]) =>
  lists.reduce<Said[][]>((all, list) => all.flatMap((some) => list.map((one) => [...some, one])), [[]]);

/** The ways in which one figure of each quarter adds up to a total, by what one may be in the releases. */
function addingUp(label: string, quarters: readonly (readonly Said[])[], total: Said, isEps: boolean, scales: readonly number[]): Way[] {
  return combinations(quarters).flatMap((some) => scales.flatMap((scale) => {
    const step = Math.max(...some.map((q) => q.step), total.step / scale) * scale, sum = some.reduce((s, q) => s + q.value, 0) * scale;
    // Each of them is rounded, and so is the total.
    const off = isEps ? Math.max(2.5 * step, Math.abs(total.value) * EPS_OFF) : 2.5 * step;
    const isProof = Math.abs(total.value) >= (isEps ? TELLING_EPS : TELLING) * step && Math.abs(sum - total.value) <= off;
    return isProof ? [{ figures: some.map((q) => q.value * scale), step, scale, label }] : [];
  }));
}

const YEAR = 364.5, QUARTER = 91.1, NEAR = 12;
const isAt = (end: string, yearEnd: string, off: number) => Math.abs(daysBetween(yearEnd, end) - off) <= NEAR;

/** Quarters of a year under one name, each as its own release has it and as the one of a year later does. `backs` counts from the last. */
const quartersOf = (releases: readonly Release[], yearEnd: string, what: keyof Figures, label: string, backs: readonly number[]) => backs.map((back) => {
  const said = (off: number, side: "now" | "before") => releases.filter((r) => isAt(r.end, yearEnd, off - back * QUARTER))
    .flatMap((r) => r.pairs[what].filter((p) => p.label === label).map((p) => ({ value: p[side], step: p.step })));
  return [...new Map([...said(0, "now"), ...said(YEAR, "before")].map((x) => [`${x.value} ${x.step}`, x])).values()];
});

/** One reading of them all, the most exact, if none of the others contradicts it. */
function agreed(ways: readonly Way[]): Way | null {
  const [best, ...others] = ways.toSorted((a, b) => a.step - b.step);
  return best && others.every((w) => w.figures.every((x, i) => Math.abs(x - best.figures[i]!) <= 1.01 * w.step)) ? best : null;
}

/** Nine months have about this part of a year's sales. A wrong unit or the total in another currency is far from it. */
const NINE: readonly [least: number, most: number] = [0.62, 0.86];

/**
 * Every line adds up to its own nine months, a part of the sales as well as all of them. So only a row that's named as
 * the whole counts there, and of several the largest.
 */
const WHOLE = /^(?:total )?(?:net |consolidated |group )*(?:revenues?|sales|turnover)(?: net)?(?: and other(?: operating)? income)?$/;

/** What a year's sales and their nine months say of the unit; for the other figures it has to be known from the sales. */
function scalesOf(nine: number, total: number, what: keyof Figures, scale: number | undefined): readonly number[] {
  if (what === "eps") return scale === undefined ? [] : [1];
  if (what === "profit") return scale === undefined ? [] : [scale];
  return SCALES.filter((s) => nine * s >= NINE[0] * total && nine * s <= NINE[1] * total);
}

export interface Proven {
  /** Newest first. */
  quarters: { end: string; now: number; before: number }[];
  /** What the quarters of the year before add up to; "shares" where a proven profit and the year's number of shares show it. */
  by: "year" | "nine months" | "shares";
  /** What one is in the releases. */
  scale: number;
}
/** Why a year has no quarters: some aren't there, they don't add up, or they do in more ways than one. */
export type Why = "a quarter is missing" | "doesn't add up" | "several";

interface Year { end: string; total: number }

/** Every way in which the year's quarters add up; null where there aren't enough of them, and "several" where there are too many. */
function waysOf(releases: readonly Release[], { end, total }: Year, what: keyof Figures, scale: number | undefined, by: "year" | "nine months"): Way[] | "several" | null {
  let tooMany = false;
  const labels = [...new Set(releases.flatMap((r) => r.pairs[what].map((p) => p.label)))], isEps = what === "eps";
  const lists = labels.flatMap((label) => {
    const quarters = quartersOf(releases, end, what, label, by === "year" ? [3, 2, 1, 0] : [3, 2, 1]);
    if (!quarters.every((q) => q.length) || (by !== "year" && what === "sales" && !WHOLE.test(label))) return [];
    if (isTooMany(quarters)) return (tooMany = true), [];
    if (by === "year") return [addingUp(label, quarters, { value: total, step: 0 }, isEps, isEps ? [1] : SCALES)];
    const nines = releases.filter((r) => isAt(r.end, end, YEAR - QUARTER)).flatMap((r) => r.nine[what].filter((p) => p.label === label));
    return nines.length ? [nines.flatMap(({ before, step }) => scalesOf(before, total, what, scale).flatMap((s) => addingUp(label, quarters, { value: before * s, step: step * s }, isEps, [s])))] : [];
  });
  const ways = lists.flat(), most = Math.max(...ways.map((w) => w.figures[0]!));
  if (tooMany) return "several";
  if (!lists.length) return null;
  return by === "year" || what !== "sales" ? ways : ways.filter((w) => w.figures[0]! >= most - 1.01 * w.step);
}

/**
 * The quarters after a year whose own quarters are proven: the one figure of a release is right because the other in
 * the same row is. `scale` is what the sales have shown.
 */
export function provenIn(releases: readonly Release[], year: Year, what: keyof Figures, scale?: number): Proven | Why {
  const byYear = waysOf(releases, year, what, scale, "year"), by = byYear ? "year" : "nine months";
  const ways = byYear ?? waysOf(releases, year, what, scale, by);
  if (!ways) return "a quarter is missing";
  if (ways === "several") return ways;
  const best = agreed(ways);
  if (!best) return ways.length ? "several" : "doesn't add up";
  const labels = new Set(ways.map((w) => w.label)), scales = what === "eps" ? [1] : SCALES;
  const quarters = releases.flatMap((r): Proven["quarters"] => {
    const before = best.figures[[3, 2, 1, 0].findIndex((back) => isAt(r.end, year.end, YEAR - back * QUARTER))];
    if (before === undefined) return [];
    const rows = r.pairs[what].filter((p) => labels.has(p.label)).flatMap((p) => scales.map((s) => ({ now: p.now * s, before: p.before * s, step: p.step * s })));
    const [one, ...more] = rows.filter((p) => Math.abs(p.before - before) <= 0.501 * p.step).toSorted((a, b) => a.step - b.step);
    return one && more.every((m) => Math.abs(m.now - one.now) <= 1.01 * m.step) ? [{ end: r.end, now: one.now, before }] : [];
  });
  return { quarters: quarters.toSorted((a, b) => b.end.localeCompare(a.end)), by, scale: best.scale };
}

/** The company's own measure or a part of the whole, which may be near the official one. */
const ADJUSTED = /adjusted|non gaap|underlying|core|normali[sz]ed|continuing|recurring|before|excluding/;
/** The number of shares moves this much within a year at most companies, and a figure has to be this many steps to tell. */
const SHARES_ROOM = 1.1, TELLING_STEPS = 5;

/**
 * Earnings per share that don't add up to the year's, as after new shares were sold, or of which a quarter is missing:
 * a quarter's are right where its proven profit divided by them gives the year's number of shares, and that of the
 * year before does, too. `shares` is that number, by the year's own profit and earnings per share.
 */
export function provenByShares(releases: readonly Release[], profit: Proven, shares: number): Proven | null {
  const isNear = (part: number) => part >= 1 / SHARES_ROOM && part <= SHARES_ROOM;
  const quarters = profit.quarters.flatMap(({ end, now, before }): Proven["quarters"] => {
    const fits = (of: number, eps: number, step: number) => Math.abs(eps) >= TELLING_STEPS * step && isNear(of / eps / shares);
    const pairs = releases.filter((r) => r.end === end).flatMap((r) => r.pairs.eps.filter((p) => !ADJUSTED.test(p.label) && fits(now, p.now, p.step) && fits(before, p.before, p.step)));
    const [best, ...others] = pairs.toSorted((a, b) => a.step - b.step);
    const isOne = best && others.every((p) => Math.abs(p.now - best.now) <= 1.01 * p.step && Math.abs(p.before - best.before) <= 1.01 * p.step);
    return isOne ? [{ end, now: best.now, before: best.before }] : [];
  });
  return quarters.length ? { quarters, by: "shares", scale: 1 } : null;
}
