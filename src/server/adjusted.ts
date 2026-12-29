// The adjusted earnings per share of each company, from its results releases, in a table of their own.
// Kept is what each release said of each period, so that a new one is read by itself, and the others aren't again.
import { bulkSplits } from "./bulk.ts";
import { db } from "./db.ts";
import { growthFrom, REACH, type Growth, type Reading } from "./release-growth.ts";
import { announcements, fetchText, fiscalNumber, quarterOf, readQuarter, sinceSplit, times, type Filing, type Known, type ReleaseRow } from "./releases.ts";
import { companyFinancials, fetchFacts, filingState } from "./sec.ts";
import { keepingStatements } from "./release-statements.ts";
import { recentHistory } from "./yahoo.ts";
import { daysAfter, daysBetween } from "../shared/periods.ts";
import { isSaidToo, type Pair } from "../shared/release-eps.ts";
import { isOfFunds } from "../shared/release-periods.ts";
import { onSameShares } from "../shared/share-basis.ts";
import type { AdjustedEps, Period, Split } from "../shared/types.ts";

/** Raised when releases are read better, so that each company's are read once more. */
export const READER = 9;
/** What these kept is still good, but for the companies with a reading that `isDoubtful`. */
const STILL_GOOD: readonly unknown[] = [1, 2, 3, 4, 5, 6, 7, 8];

/** The latest quarters, for the rating. */
const QUARTERS = 4;
/** The quarters before those, and full years: each beside the year before as its own release has it, which may be given anew there. */
const OLDER = 8, YEARS_BACK = [0, 1, 2, 3], YEAR = 365.25;
const NEAR = 11;
/** The newest release is older than this: the company has stopped reporting, or files elsewhere. */
const LATE = 200;
/** Days for which a release is looked for that comes after its quarter's report. */
const AFTERWARDS = 7;

db.exec(`CREATE TABLE IF NOT EXISTS adjusted (
  symbol TEXT PRIMARY KEY, reader INTEGER NOT NULL, latest TEXT NOT NULL, data TEXT NOT NULL, checked_at INTEGER NOT NULL
)`);

/** How a company's releases ended up. */
export type Outcome = "read" | "no adjusted EPS" | "no release" | "not sure";

/** What a release said of the months up to a day. */
interface Said extends Reading {
  official: Pair;
  filed: string;
  /** Whether SEC's data had the official figure to check it by. */
  checked: boolean;
}

/** A quarter as its release has it, also one without an adjusted figure, with the day the release came out. */
export type Row = ReleaseRow & { filed: string };

export interface Kept {
  /** When all this was put on the shares of the day, and the days of the splits known then. */
  asOf: string;
  splits: string[];
  /** By the filings of the quarter and the number of months. */
  said: Record<string, Said>;
  /** The latest quarters with a release, newest first. */
  rows: Row[];
  /** Why there are none, where there are none. */
  none: string;
  growth: Growth;
  /** The quarters before `rows`, and full years, newest first; not there in what was kept before these were read. */
  older?: Row[];
  years?: Row[];
  /** The newest report came without a release: until this day one is looked for without a new filing of results. */
  until?: string;
  /** How many days back its releases were looked for; not there in what was kept while that was 1,700. */
  reach?: number;
}

/** Where everything comes from; the tests have their own. */
export interface Source {
  state(symbol: string): Promise<{ cik: number; latest: string } | null>;
  splits(symbol: string): Promise<Split[]>;
  filings(cik: number): Promise<Filing[]>;
  figures(symbol: string, splits: Split[]): Promise<{ quarters: readonly Period[]; years: readonly Period[] }>;
  text(url: string): Promise<string>;
}

/** Without stored prices Yahoo is asked: figures of three years ago would be on the wrong shares. */
async function splitsOf(symbol: string): Promise<Split[]> {
  const stored = db.prepare("SELECT 1 FROM prices WHERE symbol = ? AND bars IS NOT NULL").get(symbol);
  return stored ? bulkSplits(symbol) : (await recentHistory(symbol)).splits;
}

export const FROM_SEC: Source = {
  state: filingState, splits: splitsOf, filings: (cik) => announcements(cik, Date.now(), REACH),
  figures: (symbol, splits) => companyFinancials(symbol, splits, fetchFacts), text: keepingStatements(fetchText),
};

/** A split may be known only some days after it. */
const HEARD = 30;

/** A split that the build found by the jump of the price can be listed some days off from it later. */
const SAME_SPLIT = 7;

/** On today's shares, where a split has become known since. */
function onShares(kept: Kept, splits: readonly Split[]): Kept {
  const isKnown = ({ date }: Split) => kept.splits.some((known) => Math.abs(daysBetween(known, date)) <= SAME_SPLIT);
  const factor = 1 / sinceSplit(splits.filter((s) => !isKnown(s)), daysAfter(kept.asOf, -HEARD));
  if (factor === 1) return kept;
  const by = (pair: Pair) => times(pair, factor);
  const sums = ({ end, now, then }: Growth["year"]) => { const both = by({ now, before: then }); return { end, now: both.now, then: both.before }; };
  const rowsBy = (rows: readonly Row[]) => rows.map((r) => ({ ...r, adjusted: by(r.adjusted), official: by(r.official) }));
  return {
    ...kept, rows: rowsBy(kept.rows), ...(kept.older && { older: rowsBy(kept.older) }), ...(kept.years && { years: rowsBy(kept.years) }),
    growth: { ...kept.growth, quarters: sums(kept.growth.quarters), year: sums(kept.growth.year) },
    said: Object.fromEntries(Object.entries(kept.said).map(([key, one]) => [key, { ...one, pair: by(one.pair), official: by(one.official) }])),
  };
}

type Ask = (day: string, months: number) => Promise<Said | null>;
interface Asked { known: Known; byQuarter: ReadonlyMap<string, Filing[]>; before: Kept | null }

/** Reads what isn't kept yet. `said` fills with all that was asked for, kept or read. */
function remembering({ known, byQuarter, before }: Asked) {
  const said: Record<string, Said> = {}, pages = new Map<string, Promise<string>>();
  const text = (url: string) => pages.get(url) ?? pages.set(url, known.text(url)).get(url)!;
  const official = (end: string) => known.quarters.some((q) => Math.abs(daysBetween(q.end, end)) <= NEAR && q.eps !== null && !q.epsEstimated);
  let read = 0;

  async function ask(day: string, months: number): Promise<Said | null> {
    const end = [...byQuarter.keys()].find((e) => Math.abs(daysBetween(e, day)) <= NEAR);
    if (!end) return null;
    const filings = byQuarter.get(end)!, key = `${filings.map((f) => f.accn).join(" ")} ${months}`;
    const there = said[key] ?? before?.said[key];
    // Read before SEC had the official figure, it is read once more now that it can be checked.
    if (there && (there.checked || !official(end))) return (said[key] = there);
    read++;
    const { quarter, adjusted, official: theirs, filing, how } = await readQuarter({ ...known, text }, end, filings, months);
    const filed = filings.find((f) => filing?.includes(f.accn))?.filed ?? filings[0]!.filed;
    return (said[key] = { end: quarter ?? end, pair: adjusted, official: theirs, filing, how, filed, checked: official(end) });
  }
  return { ask, said, count: () => read };
}

const rowOf = (symbol: string, { end, pair, official, filing, how, filed }: Said): Row => ({ symbol, quarter: end, adjusted: pair, official, filing, how, filed });

/** What the releases say of the months up to each of these days; only those with an adjusted figure. */
async function rowsOf(symbol: string, ask: Ask, days: readonly string[], months: number): Promise<Row[]> {
  const rows: Row[] = [];
  for (const day of days) {
    const one = await ask(day, months);
    if (one && one.pair.now !== null) rows.push(rowOf(symbol, one));
  }
  return rows;
}

/** The latest quarters; one whose filings only might have held a release counts if there is something in them. */
async function latestRows(symbol: string, ask: Ask, byQuarter: ReadonlyMap<string, Filing[]>): Promise<Row[]> {
  const rows: Row[] = [];
  for (const end of [...byQuarter.keys()].sort().reverse()) {
    if (rows.length === QUARTERS) break;
    const one = await ask(end, 3);
    if (!one || (one.pair.now === null && byQuarter.get(end)!.every((f) => f.perhaps))) continue;
    rows.push(rowOf(symbol, one));
  }
  return rows;
}

const noGrowth = (how: string): Growth => ({ quarters: { end: null, now: null, then: null }, year: { end: null, now: null, then: null }, filings: [], how });

function empty(none: string, today: string, splits: readonly Split[] = []): Kept {
  return { asOf: today, splits: splits.map((s) => s.date), said: {}, rows: [], none, growth: noGrowth(none), older: [], years: [] };
}

const NOT_PER_SHARE = "not sure: its adjusted figures are many times the official ones";
const without = (rows: readonly Row[]) => ({ rows: rows.map((r): Row => ({ ...r, adjusted: { now: null, before: null }, how: NOT_PER_SHARE })), growth: noGrowth(NOT_PER_SHARE) });

/** Texts without tables were read worse by the first two readers: it took a running total, or didn't know a row by its name. */
const isFromText = ({ how }: Pick<Row, "how">) => how.includes("In the text") || how.endsWith("no row was found");

const OPPOSITE = "not sure: a year later it has the other sign", FAR = "not sure: read in a text, and far from what the release a year apart says";
const isOpposite = (now: number, before: number) => Math.abs(now) >= 0.05 && Math.abs(now + before) < 0.0051;
const isFar = (now: number, before: number) => Math.abs(now - before) > Math.max(0.03, 0.1 * Math.abs(before)) + 1e-9;

/** What is doubted of a release `r` of a quarter and the one of a year `later`, and why. */
function doubtedOf(r: Row, later: Row): [Row, string][] {
  const { now } = r.adjusted, { before } = later.adjusted;
  if (now === null || before === null) return [];
  if (isOpposite(now, before)) return [[r, OPPOSITE], [later, OPPOSITE]];
  return isFar(now, before) ? [r, later].filter((one) => isFromText(one) && !(one === r && isSaidToo(one.how))).map((one) => [one, FAR]) : [];
}

/**
 * A quarter stands in its own release and in the one a year later. With the other sign there, one of them is misread,
 * and nobody knows which. Where they are far apart, what was read in a text gives way: a table is surer.
 */
function withoutDoubted(rows: readonly Row[]): Row[] {
  const isYearLater = (r: Row, later: Row) => Math.abs(daysBetween(r.quarter!, later.quarter!) - YEAR) <= NEAR;
  const why = new Map(rows.flatMap((r) => rows.filter((later) => isYearLater(r, later)).flatMap((later) => doubtedOf(r, later))));
  // What a sentence says as well stays, without the year before: that can have been given anew, after a part was split off.
  return rows.map((r) => {
    const doubt = why.get(r);
    if (!doubt) return r;
    return doubt === FAR && isSaidToo(r.how) ? { ...r, adjusted: { now: r.adjusted.now, before: null } } : { ...r, adjusted: { now: null, before: null }, how: doubt };
  });
}

const GIVES_WAY = "only by a name of managers of funds, while other quarters have an adjusted figure";
const givingWay = <T extends { how: string }>(one: T, blank: Partial<T>): T => (isOfFunds(one.how) ? { ...one, ...blank, how: GIVES_WAY } : one);
/** Whether one of these is called adjusted. What managers of funds call theirs then isn't the same figure, and doesn't stand in one row with it. */
const isCalledAdjusted = (rows: readonly Row[]) => rows.some((r) => r.adjusted.now !== null && !isOfFunds(r.how));

/** What there is to keep of a company after its latest filings, and how many times a release was read for it. */
export async function readAdjusted(symbol: string, cik: number, before: Kept | null, source: Source = FROM_SEC, today = new Date().toISOString().slice(0, 10)): Promise<{ kept: Kept; read: number }> {
  const filings = await source.filings(cik);
  if (!filings.length) return { kept: empty("no results release in its filings", today), read: 0 };
  const splits = await source.splits(symbol), { quarters, years } = await source.figures(symbol, splits), ends = quarters.map((q) => q.end);
  if (!ends.length) return { kept: empty("no quarters in SEC data to go by", today, splits), read: 0 };
  const byQuarter = new Map([...Map.groupBy(filings, (f) => quarterOf(f.filed, ends))].flatMap(([end, of]) => (end ? [[end, of] as const] : [])));
  const { ask, said, count } = remembering({ known: { symbol, cik, quarters, years, splits, text: source.text }, byQuarter, before: before && onShares(before, splits) });
  const rows = await latestRows(symbol, ask, byQuarter);
  const kept = empty(rows.length ? "" : "no results release in its filings", today, splits);
  const late = rows.length && daysBetween(rows[0]!.quarter!, ends.at(-1)!) > NEAR ? { until: daysAfter(today, AFTERWARDS) } : {};
  return { kept: { ...kept, said, rows, ...await further(), ...late, reach: REACH }, read: count() };

  async function further(): Promise<Pick<Kept, "growth" | "older" | "years"> & { rows?: Row[] }> {
    // Without an adjusted figure in any of them there is nothing to compare with the years before.
    if (!rows.some((r) => r.adjusted.now !== null)) return { growth: noGrowth(rows.length ? "no adjusted EPS in its latest quarters" : kept.none) };
    // The newest with a release: the latest report may have come without one.
    const newest = rows[0]!.quarter!, number = fiscalNumber(newest, years);
    const yearsBefore = (day: string, n: number) => daysAfter(day, -Math.round(n * YEAR));
    const before = [...byQuarter.keys()].sort().reverse().filter((end) => daysBetween(end, rows.at(-1)!.quarter!) > NEAR);
    const every = [...rows, ...await rowsOf(symbol, ask, before.slice(0, OLDER), 3)], isMixed = isCalledAdjusted(every), none = { now: null, before: null };
    const all = isMixed ? every.map((r) => givingWay(r, { adjusted: none })) : every;
    const plain: Ask = async (day, months) => { const one = await ask(day, months); return one && isMixed ? givingWay(one, { pair: none }) : one; };
    const yearEnd = number ? yearsBefore(newest, (number % 4) / 4) : years.at(-1)?.end;
    if (isNeverPerShare(all)) return { ...without(rows), older: [], years: [] };
    const full = yearEnd ? await rowsOf(symbol, plain, YEARS_BACK.map((n) => yearsBefore(yearEnd, n)), 12) : [];
    const sure = withoutDoubted(all), growth = await growthOf(plain, newest, number);
    // The growth adds up what the same releases say, so it goes with them.
    const doubted = sure.find((r) => (r.how === OPPOSITE || r.how === FAR) && r.filing && growth.filings.includes(r.filing));
    return { growth: doubted ? noGrowth(doubted.how) : growth, rows: sure.slice(0, rows.length), older: sure.slice(rows.length).filter((r) => r.adjusted.now !== null), years: full };
  }

  async function growthOf(ask: Ask, newest: string, number: number | null): Promise<Growth> {
    if (daysBetween(newest, today) > LATE) return noGrowth("no results release of late");
    return number ? growthFrom(ask, newest, number) : noGrowth("not sure: which quarter of its fiscal year the newest is");
  }
}

/** An adjusted figure this large, and this many times the official one, is hardly per share: a sum in millions, or a number of shares. */
const LARGE = 5, TIMES = 8;
const isTooLarge = (adjusted: Pair, official: Pair) =>
  adjusted.now !== null && official.now !== null && Math.abs(adjusted.now) >= Math.max(LARGE, TIMES * Math.abs(official.now));

/**
 * What only the first reader often got wrong: a loss whose bracket stands in a cell of its own; the official figure that
 * an adjusting begins with; and sums of money, also as an official figure that then differed from SEC's.
 */
const isOfFirst = ({ pair, official, how }: Said) => how.startsWith("not sure: its official EPS") || (pair.now !== null && (
  how.includes("calculation(") || isTooLarge(pair, official) ||
  (/\bloss\b/i.test(how) && !/\bincome\b|\bearnings\b|\(loss/i.test(how) && Math.max(pair.now, pair.before ?? 0) > 0)));

/** The third didn't know a row beside "in millions, except per share data". Its table did have the official figure. */
const isOfThird = ({ how, official }: Said) => how.endsWith("no row was found") && official.now !== null;

const isDoubtful = (reader: unknown) => (one: Said) =>
  ![READER, 8, 7, 6, 5, 4].includes(Number(reader)) && (reader === 3 ? isOfThird(one) : isFromText(one) || (reader === 1 && isOfFirst(one)));

/** What is kept in a row of the table; null if it's to be read again. */
function keptIn(row: Record<string, unknown> | undefined): Kept | null {
  if (!row || (row.reader !== READER && !STILL_GOOD.includes(row.reader))) return null;
  const kept = JSON.parse(String(row.data)) as Kept;
  return Object.values(kept.said).some(isDoubtful(row.reader)) ? null : kept;
}

/**
 * What the fifth reader may read where those before left it open or took the wrong figure: the official one below a title
 * that speaks of adjusted ones, or one that a release a year apart has with the other sign.
 */
function isOpen({ rows, older = [] }: Kept): (one: Said) => boolean {
  const opposite = new Set([...rows, ...older].filter((r) => r.how === OPPOSITE).map((r) => r.filing));
  return ({ how, pair, official, filing }) => how.startsWith("not sure") || how.includes("One side only") || opposite.has(filing) || (/(?:^|: )Adjusted: /.test(how) && pair.now === official.now);
}

/**
 * What the sixth reader may read otherwise than the fifth: a sentence, which could be of another period or of a part of
 * the earnings, a figure alone, which could be from a table of the year before, what was left open, and fee-related
 * earnings, which are such a part.
 */
const isOpenOfFifth = ({ how }: Said) => how.startsWith("not sure") || how.includes("One side only") || /\bfee[- ]related\b/i.test(how);

/** What the seventh and the eighth reader may read otherwise than the sixth: what was left open, and what a sentence gave. */
const isOpenOfSixth = ({ how }: Said) => how.startsWith("not sure") || how.includes("a sentence");

/** What the ninth reader may read by the headings over a row of slides: only what no row was found for. */
const isOpenOfEighth = ({ how }: Said) => how.endsWith("no row was found");

/** What a release read by an earlier reader has to say to be read once more, by that reader's number. */
const OPEN: Readonly<Record<number, (one: Said) => boolean>> = { 5: isOpenOfFifth, 6: isOpenOfSixth, 7: isOpenOfSixth, 8: isOpenOfEighth };

/** Without the releases that are to be read once more by themselves. Until then all that was kept is still shown. */
function withoutOpen(kept: Kept, reader: unknown): Kept {
  if (reader === READER) return kept;
  const open = OPEN[Number(reader)] ?? isOpen(kept), said = Object.entries(kept.said).filter(([, one]) => !open(one));
  return said.length === Object.keys(kept.said).length ? kept : { ...kept, said: Object.fromEntries(said) };
}

/** Where every quarter's adjusted figure is that large beside the official one, none is per share. A single one can be: after a write-off. */
function isNeverPerShare(rows: readonly Row[]): boolean {
  const both = rows.filter((r) => r.adjusted.now !== null && r.official.now !== null);
  return both.length > 1 && both.every((r) => isTooLarge(r.adjusted, r.official));
}

function outcomeOf({ rows }: Pick<Kept, "rows">): Outcome {
  if (!rows.length) return "no release";
  if (rows.some((r) => r.adjusted.now !== null)) return "read";
  return rows.some((r) => r.how.startsWith("not sure")) ? "not sure" : "no adjusted EPS";
}

/** Whether the growth lacks a release that wasn't looked for that far back. */
const isShort = ({ growth, reach = 0 }: Kept) => reach < REACH && /: none; \d+ months to /.test(growth.how);

/** Whether nothing more is to be read without a new filing. */
const isWhole = (kept: Kept, today: string) => kept.older !== undefined && !isShort(kept) && (kept.until === undefined || today > kept.until);

/**
 * Brings one company up to date and says how it ended. Without a new filing, SEC isn't asked for more
 * than what the company has filed lately, and nothing at all if that has just been asked for its
 * official figures. If it throws, what was kept stays as it was.
 */
export async function bringUpToDate(symbol: string, source: Source = FROM_SEC, today = new Date().toISOString().slice(0, 10)): Promise<Outcome> {
  const state = await source.state(symbol), row = db.prepare("SELECT reader, latest, data FROM adjusted WHERE symbol = ?").get(symbol);
  const latest = state?.latest ?? "", there = keptIn(row), before = there && withoutOpen(there, row!.reader);
  const same = before !== null && before === there && row!.latest === latest;
  if (same && isWhole(before, today)) {
    db.prepare("UPDATE adjusted SET checked_at = ? WHERE symbol = ?").run(Date.now(), symbol);
    return outcomeOf(before);
  }
  const kept = state ? (await readAdjusted(symbol, state.cik, before, source, today)).kept : empty("not found at SEC", today);
  // Looked for again without a new filing, a release is still looked for only until the day set first.
  if (same && kept.until && before.until) kept.until = before.until;
  db.prepare("INSERT OR REPLACE INTO adjusted VALUES (?, ?, ?, ?, ?)").run(symbol, READER, latest, JSON.stringify(kept), Date.now());
  return outcomeOf(kept);
}

/** By the full year's figure the newest twelve months can be another than by their four quarters: what the company leaves out has changed meanwhile. */
function isOtherSum({ rows, growth: { quarters: { end, now } } }: Kept): boolean {
  const four = rows.slice(0, QUARTERS), sum = four.reduce((all, r) => all + (r.adjusted.now ?? NaN), 0);
  if (now === null || four.length < QUARTERS || four[0]!.quarter !== end || daysBetween(four.at(-1)!.quarter!, end!) > YEAR * 0.8) return false;
  // Where one of the four isn't known, it can't be told.
  return Math.abs(sum - now) > Math.max(0.1, 0.1 * Math.abs(now)) + 1e-9;
}

/** Without what is on other shares than the rest, with a split between them, and without a growth that the quarters don't bear out. */
export function sure(kept: Kept, splits: readonly Split[]): Kept {
  const { isOff, ...rows } = onSameShares(splits, { rows: kept.rows, older: kept.older ?? [], years: kept.years ?? [] });
  const why = isOff ? "not sure: before a split it's on other shares" : isOtherSum(kept) ? "not sure: its four quarters add up to another sum" : null;
  return { ...kept, ...rows, ...(why && { growth: noGrowth(why) }) };
}

/** Each company whose readings are still good, as it was stored, and whether some are to be read once more. */
export function* stored(): Generator<[symbol: string, kept: Kept, open: boolean]> {
  for (const row of db.prepare("SELECT symbol, reader, data FROM adjusted ORDER BY symbol").iterate()) {
    const kept = keptIn(row);
    if (kept) yield [String(row.symbol), kept, withoutOpen(kept, row.reader) !== kept || isShort(kept)];
  }
}

/** The same on today's shares. */
function* all(): Generator<[symbol: string, kept: Kept, open: boolean]> {
  for (const [symbol, kept, open] of stored()) yield [symbol, onShares(kept, bulkSplits(symbol)), open];
}

/** The companies that needn't be read again, and how each ended. */
export const outcomes = (): Map<string, Outcome> => new Map([...all()].flatMap(([symbol, kept, open]) => (kept.older && !open ? [[symbol, outcomeOf(kept)] as const] : [])));

/** The table of the quarters; a company without a release has one row that says why. */
export const quarterRows = (): ReleaseRow[] => [...all()].flatMap(([symbol, { rows, older = [], none }]): ReleaseRow[] =>
  rows.length ? [...rows, ...older] : [{ symbol, quarter: null, adjusted: { now: null, before: null }, official: { now: null, before: null }, filing: null, how: none }]);

/** The table of the growth over three years. */
export const growthRows = (): { symbol: string; growth: Growth }[] => [...all()].map(([symbol, { growth }]) => ({ symbol, growth }));

/** Only what has an adjusted figure; null for a company that has none. */
function shown({ rows, older = [], years = [], growth: { quarters: { end, now, then }, how } }: Kept): AdjustedEps | null {
  const some = (of: readonly Row[]) => of.flatMap(({ quarter, filed, adjusted, filing, how: from }) =>
    quarter && filing && adjusted.now !== null ? [{ end: quarter, filed, now: adjusted.now, before: adjusted.before, filing, how: from }] : []);
  const quarters = some(rows);
  return quarters.length ? { quarters, older: some(older), years: some(years), growth: end !== null && now !== null && then !== null ? { end, now, then, how } : null } : null;
}

/** What is kept of a company; null where nothing has been read, or it calls nothing adjusted. `splits`: those of the prices it's shown with. */
export function adjustedOf(symbol: string, splits: readonly Split[] = bulkSplits(symbol)): AdjustedEps | null {
  const kept = keptIn(db.prepare("SELECT reader, data FROM adjusted WHERE symbol = ?").get(symbol));
  return kept && shown(sure(onShares(kept, splits), splits));
}

/** The same for every company that has any. */
export const allAdjusted = (): Map<string, AdjustedEps> => new Map([...all()].flatMap(([symbol, kept]) => {
  const found = shown(sure(kept, bulkSplits(symbol)));
  return found ? [[symbol, found] as const] : [];
}));

/** Whether the newest four quarters have a figure, and the same four of three years before, which the releases of two years before give too. */
function hasEight({ quarters, older }: AdjustedEps, newest: string): boolean {
  const all = [...quarters, ...older];
  const at = (back: number) => all.find((q) => Math.abs(daysBetween(q.end, newest) - (back * YEAR) / 4) <= NEAR);
  return [0, 1, 2, 3].every((i) => at(i) && (at(i + 12) ?? at(i + 8)?.before ?? null) !== null);
}

/** The companies with adjusted earnings, but no growth over three years, and why; `eight`: whether it could be added up from quarters. */
export const withoutGrowth = (): { symbol: string; newest: string; how: string; eight: boolean }[] => [...all()].flatMap(([symbol, kept]) => {
  const one = sure(kept, bulkSplits(symbol)), found = shown(one);
  const newest = one.rows[0]?.quarter;
  return found && newest && !found.growth ? [{ symbol, newest, how: one.growth.how, eight: hasEight(found, newest) }] : [];
});
