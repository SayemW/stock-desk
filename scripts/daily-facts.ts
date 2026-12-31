// Counts what a day's download brought, and refuses one that isn't whole.
import type { DatabaseSync } from "node:sqlite";
import { problems, type DayFacts, type Newest } from "./daily-check.ts";
import type { Rankings } from "../src/server/refresh.ts";
import { sessionBefore } from "../src/shared/calendar.ts";
import { hasFigures, isRecent } from "../src/shared/periods.ts";
import { INDEXES } from "../src/shared/market.ts";
import type { Bar, History, Period } from "../src/shared/types.ts";

interface Input {
  session: string;
  symbols: string[];
  /** The S&P 500 up to the session. */
  index: Bar[];
  rankings: Rankings | null;
}

export interface Downloaded extends Input {
  rankings: Rankings;
  facts: DayFacts;
  /** Stocks that keep older prices or figures. */
  failed: string[];
}

function outcomes(db: DatabaseSync, table: "prices" | "companies", wanted: ReadonlySet<string>) {
  const counts = { ok: 0, none: 0, failed: 0 };
  const failed: string[] = [];
  for (const row of db.prepare(`SELECT symbol, outcome FROM ${table}`).all()) {
    const symbol = String(row.symbol);
    if (!wanted.has(symbol)) continue;
    counts[row.outcome as keyof typeof counts]++;
    if (row.outcome === "failed") failed.push(symbol);
  }
  return { counts, failed };
}

/** So many of the exchange's list, in 100, may be new since the release was made. */
const MOST_NEW = 1;

/**
 * The exchange's list goes on after a release was made: the next morning, or a day later for an early night. A stock
 * that has come since gets its prices, and has no figures yet. With many of them it's the release that isn't whole, which
 * is better known before an hour of downloads. One that has left the list since is asked for nowhere.
 */
export function listedSince(db: DatabaseSync, symbols: string[]): string[] {
  const known = new Set(db.prepare("SELECT symbol FROM companies").all().map((row) => String(row.symbol)));
  const fresh = symbols.filter((symbol) => !known.has(symbol));
  if (fresh.length > symbols.length * MOST_NEW / 100) throw new Error(`${fresh.length} of ${symbols.length} listed stocks aren't in the release`);
  const add = db.prepare("INSERT INTO companies (symbol, outcome, checked_at) VALUES (?, 'none', ?)");
  for (const symbol of fresh) add.run(symbol, Date.now());
  return fresh;
}

/** Of the stocks whose prices came through: how many end on `session`, and on a day still trading. */
function lastDays(db: DatabaseSync, wanted: ReadonlySet<string>, session: string) {
  let upToDate = 0, partial = 0;
  const rows = db.prepare(`SELECT symbol, json_extract(bars, '$[#-1].time') AS day, json_extract(bars, '$[#-1].partial') AS partial
    FROM prices WHERE outcome = 'ok'`);
  for (const row of rows.iterate()) {
    if (!wanted.has(String(row.symbol))) continue;
    if (row.day === session) upToDate++;
    if (row.partial) partial++;
  }
  return { upToDate, partial };
}

/** So many of the last sessions tell a stock that trades every day, and so many of those without the day are odd. */
const LAST = 5, ODD = 10;

/**
 * For the log: how many stocks end on `session`, and which don't. One that failed isn't the same as one that came without the
 * day: some didn't trade, and at some hours Yahoo leaves a day out. One that traded on each day before should have it.
 */
export function withoutDay(all: Iterable<readonly [string, readonly Bar[]]>, session: string): string[] {
  const days = [sessionBefore(session)];
  while (days.length < LAST) days.unshift(sessionBefore(days[0]!));
  const without: string[] = [], odd: string[] = [];
  let count = 0;
  for (const [symbol, bars] of all) {
    count++;
    if (bars.at(-1)?.time === session) continue;
    without.push(symbol);
    const last = bars.slice(-LAST);
    if (last.length === LAST && last.every((b, i) => b.time === days[i] && b.volume > 0)) odd.push(symbol);
  }
  const named = (symbols: string[]) => (symbols.length ? `: ${symbols.slice(0, 50).join(", ")}${symbols.length > 50 ? " …" : ""}` : "");
  return [
    `${count - without.length} stocks have ${session}, ${without.length} don't${named(without)}`,
    `${odd.length > ODD ? "::warning::" : ""}${odd.length} of those traded on each of the ${LAST} sessions before${named(odd)}`,
  ];
}

/** Days since the end of a quarter within which the next report has come: a year's last takes longest. */
const RECENT = 200;

/** Each stored company's quarters. Its filings are named by SEC's numbers only where it files quarterly reports: foreign ones needn't. */
function* quartersOf(db: DatabaseSync, wanted: ReadonlySet<string>) {
  const rows = db.prepare("SELECT symbol, filed, json_extract(data, '$.quarters') AS quarters FROM companies WHERE data IS NOT NULL");
  for (const { symbol, filed, quarters } of rows.iterate()) {
    if (wanted.has(String(symbol))) yield { symbol: String(symbol), files: /^\d+ \d{10}-/.test(String(filed)), quarters: JSON.parse(String(quarters ?? "[]")) as Period[] };
  }
}

/** A quarter that is announced and not yet in SEC's data has no figures, and says nothing here. */
export function newestFigures(db: DatabaseSync, wanted: ReadonlySet<string>, session: string): Newest {
  const count = { companies: 0, eps: 0, sales: 0, waiting: 0 };
  for (const { files, quarters } of quartersOf(db, wanted)) {
    const last = files ? quarters.findLast(hasFigures) : undefined;
    if (!last) continue;
    count.companies++;
    if (!hasFigures(quarters.at(-1)!)) count.waiting++;
    if (!isRecent(last.end, Date.parse(session), RECENT)) continue;
    if (last.eps !== null) count.eps++;
    if (last.sales !== null) count.sales++;
  }
  return count;
}

/** The last quarter for which each company has earnings, and sales; "" for none. */
export type LastKnown = Map<string, { eps: string; sales: string }>;
export function lastKnown(db: DatabaseSync, wanted: ReadonlySet<string>): LastKnown {
  const last = (quarters: Period[], what: "eps" | "sales") => quarters.findLast((q) => q[what] !== null)?.end ?? "";
  return new Map([...quartersOf(db, wanted)].map(({ symbol, quarters }) => [symbol, { eps: last(quarters, "eps"), sales: last(quarters, "sales") }]));
}

/** For the log: too few for a limit say nothing there, as when a rule of ours goes wrong for a dozen companies. */
export function changesSince(before: LastKnown, now: LastKnown): string {
  const lost = (what: "eps" | "sales") => [...before].filter(([symbol, was]) => (now.get(symbol)?.[what] ?? "") < was[what]).map(([symbol]) => symbol);
  const said = (list: string[]) => `${list.length}${list.length ? ` (${list.slice(0, NAMED).join(", ")}${list.length > NAMED ? ", …" : ""})` : ""}`;
  return `Companies that lost their newest earnings since the day before: ${said(lost("eps"))}; their newest sales: ${said(lost("sales"))}`;
}
const NAMED = 20;

type Index = (typeof INDEXES)[number];
type Get = (symbol: string) => Promise<History>;

/** The indexes that Yahoo has no prices of a session for. An error where it doesn't answer at all. */
export async function lateIndexes(session: string, get: Get, indexes = INDEXES): Promise<Index[]> {
  const all = await Promise.all(indexes.map(async (index) => ({ index, bars: (await get(index.symbol)).bars })));
  return all.filter(({ bars }) => !bars.some((b) => b.time === session)).map(({ index }) => index);
}

export const lacking = (session: string, indexes: Index[]) => `Yahoo has no prices of ${session} for ${indexes.map((i) => i.name).join(", ")} yet`;

/** The needed indexes have to be there up to the session, so they come first: without them an hour of downloads is for nothing. */
export async function takeIndexes(session: string, get: Get): Promise<void> {
  const late = await lateIndexes(session, get), needed = late.filter((i) => i.needed);
  if (needed.length) throw new Error(lacking(session, needed));
  if (late.length) console.warn(`${lacking(session, late)}. The night goes up without them`);
}

export function checkDay(db: DatabaseSync, input: Input): Downloaded {
  const { session, symbols, index, rankings } = input;
  const wanted = new Set(symbols);
  const prices = outcomes(db, "prices", wanted), companies = outcomes(db, "companies", wanted);
  const facts: DayFacts = {
    session, indexDay: index.at(-1)?.time ?? null, symbols: wanted.size,
    prices: prices.counts, companies: companies.counts, newest: newestFigures(db, wanted, session), ...lastDays(db, wanted, session),
    rated: rankings?.grades.strength?.count ?? 0,
  };
  const { newest } = facts, found = problems(facts);
  console.log(`Of ${newest.companies} companies with quarterly reports, ${newest.eps} have earnings and ${newest.sales} have sales for a recent one; ${newest.waiting} have filed a newer one without data`);
  if (found.length || !rankings) throw new Error(`${session} isn't whole, so nothing is published:\n- ${found.join("\n- ")}`);
  return { ...input, rankings, facts, failed: [...new Set([...prices.failed, ...companies.failed])].sort() };
}
