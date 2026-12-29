// Adjusted earnings per share of the last four quarters and of the last fiscal year, each beside the
// same three years earlier, from the results releases of the time. Adjusted at both ends or at neither.
import { announcements, fetchText, fiscalNumber, quarterOf, readQuarter, type Known, type Filing } from "./releases.ts";
import { companyFinancials, filingState } from "./sec.ts";
import { history } from "./yahoo.ts";
import { daysAfter, daysBetween } from "../shared/periods.ts";
import type { Pair } from "../shared/release-eps.ts";

interface Sums {
  /** The last day of the newer sum. */
  end: string | null;
  now: number | null;
  then: number | null;
}
export interface Growth {
  /** The last four quarters. */
  quarters: Sums;
  /** The last full fiscal year. */
  year: Sums;
  /** The addresses of the filings used. */
  filings: string[];
  /** The rows' labels, with what to be careful about, or why there are no figures. */
  how: string;
}

/** What a release gives for some months up to a day, beside the same months a year before. */
export interface Reading {
  /** The last of those days, as the release has it. */
  end: string;
  pair: Pair;
  filing: string | null;
  how: string;
}
/** Null where there's no release of that quarter. */
export type Read = (end: string, months: number) => Promise<Reading | null>;

interface Found {
  pair: Pair;
  readings: Reading[];
  summed: boolean;
}

const QUARTER = 91, YEAR = 364.5, NEAR = 11, DAY = 86_400_000;
const SPAN = Math.round(3 * YEAR + 1.5);
/**
 * How old a release may be, in days. Up to a third quarter, the four three years before take the first quarter of the
 * fiscal year before: it ended 18 quarters earlier, and the next release can take 200 days (`LATE` in `adjusted.ts`).
 */
export const REACH = 1850;
const CAREFUL = /^((?:Unchecked|One side only|In the text|by its headings(?: and a sentence)?): )+/;

const rounded = (x: number) => Number(x.toFixed(4));
const labelOf = ({ how }: Reading) => how.replace(CAREFUL, "").trim();

/** Why there are no figures. */
class Missing extends Error {}

/** The fiscal year up to its quarter `number`: as one figure from that quarter's release, or its quarters added up. */
async function soFar(read: Read, end: string, number: number, sides: readonly (keyof Pair)[]): Promise<Found> {
  const has = (r: Reading) => sides.every((side) => r.pair[side] !== null);
  const whole = await read(end, number * 3);
  if (whole && has(whole)) return { pair: whole.pair, readings: [whole], summed: false };
  const why = whole ? whole.how.slice(0, 60) : "no release";
  if (number === 1) throw new Missing(`3 months to ${end}: ${why}`);
  const readings: Reading[] = [];
  for (let back = number - 1; back >= 0; back--) {
    const quarter = await read(daysAfter(end, -back * QUARTER), 3);
    if (!quarter || !has(quarter)) throw new Missing(`${number * 3} months to ${end}: ${why}`);
    readings.push(quarter);
  }
  const total = (side: keyof Pair) => (sides.includes(side) ? rounded(readings.reduce((sum, r) => sum + r.pair[side]!, 0)) : null);
  return { pair: { now: total("now"), before: total("before") }, readings, summed: true };
}

/** The four quarters up to `end`, the `number`th of its fiscal year. */
async function fourQuarters(read: Read, end: string, number: number): Promise<Found> {
  const full = await soFar(read, number === 4 ? end : daysAfter(end, -number * QUARTER), 4, ["now"]);
  if (number === 4) return full;
  const part = await soFar(read, end, number, ["now", "before"]);
  const now = rounded(full.pair.now! + part.pair.now! - part.pair.before!);
  return { pair: { now, before: null }, readings: [...full.readings, ...part.readings], summed: full.summed || part.summed };
}

/** Words that nearly every such label has, or that change with a profit or a loss. */
const COMMON = /\b(?:adjusted|non-?gaap|as|net|earnings?|income|loss|losses|profit|eps|per|common|ordinary|shares?|diluted|basic|assuming|dilution|attributable|to|of|the|and|from|for|inc|corporation|company|stockholders|shareholders)\b/g;
const wordsOf = (label: string) => label.toLowerCase().replace(/\([^)]*\)/g, " ").replace(COMMON, " ").match(/[a-z]{3,}/g)?.sort().join(" ") ?? "";

/** The labels, and what to be careful about. */
function describe(name: string, now: Found, then: Found): string {
  const all = [...now.readings, ...then.readings], first = labelOf(now.readings[0]!), last = labelOf(then.readings[0]!);
  const differs = new Set(all.map((r) => wordsOf(labelOf(r)))).size > 1;
  const notes = [
    then.pair.now! <= 0 ? "no profit three years before" : "", differs ? "labels differ" : "",
    now.summed || then.summed ? "quarters added up" : "", all.some((r) => r.how.includes("Unchecked: ")) ? "unchecked" : "",
  ].filter(Boolean);
  return `${name}: ${[...notes, first.slice(0, 60), ...(differs && first !== last ? [last.slice(0, 60)] : [])].join("; ")}`;
}

/** Both versions up to the newest quarter, the `number`th of its fiscal year. */
export async function growthFrom(read: Read, end: string, number: number): Promise<Growth> {
  const filings = new Set<string>(), how: string[] = [];
  const sums = async (name: string, last: string, four: (day: string) => Promise<Found>): Promise<Sums> => {
    try {
      const now = await four(last), then = await four(daysAfter(last, -SPAN));
      for (const { filing } of [...now.readings, ...then.readings]) if (filing) filings.add(filing);
      how.push(describe(name, now, then));
      return { end: now.readings.at(-1)!.end, now: now.pair.now, then: then.pair.now };
    } catch (error) {
      if (!(error instanceof Missing)) throw error;
      how.push(`${name}: none; ${error.message}`);
      return { end: last, now: null, then: null };
    }
  };
  const quarters = await sums("four quarters", end, (day) => fourQuarters(read, day, number));
  const yearEnd = number === 4 ? end : daysAfter(end, -number * QUARTER);
  const year = number === 4 ? quarters : await sums("year", yearEnd, (day) => soFar(read, day, 4, ["now"]));
  return { quarters, year, filings: [...filings], how: how.join("; ") };
}

/** Reads what's asked for of one company's releases, each page and period once. */
function reader(known: Omit<Known, "text">, byQuarter: ReadonlyMap<string, Filing[]>): Read {
  const pages = new Map<string, Promise<string>>(), readings = new Map<string, Promise<Reading | null>>();
  const text = (url: string) => pages.get(url) ?? pages.set(url, fetchText(url)).get(url)!;
  const ask = async (end: string, months: number): Promise<Reading | null> => {
    const { quarter, adjusted, filing, how } = await readQuarter({ ...known, text }, end, byQuarter.get(end)!, months);
    return { end: quarter ?? end, pair: adjusted, filing, how };
  };
  return async (day, months) => {
    const end = [...byQuarter.keys()].find((e) => Math.abs(daysBetween(e, day)) <= NEAR);
    if (!end) return null;
    const key = `${end} ${months}`;
    return readings.get(key) ?? readings.set(key, ask(end, months)).get(key)!;
  };
}

const none = (how: string): Growth => ({ quarters: { end: null, now: null, then: null }, year: { end: null, now: null, then: null }, filings: [], how });

export async function adjustedGrowth(symbol: string, now = Date.now()): Promise<Growth> {
  const state = await filingState(symbol);
  if (!state) return none("not found at SEC");
  const { splits } = await history(symbol), { quarters, years } = await companyFinancials(symbol, splits);
  const ends = quarters.map((q) => q.end), byQuarter = new Map<string, Filing[]>();
  for (const filing of await announcements(state.cik, now, REACH)) {
    const end = quarterOf(filing.filed, ends);
    if (end) byQuarter.set(end, [...(byQuarter.get(end) ?? []), filing]);
  }
  const read = reader({ symbol, cik: state.cik, quarters, years, splits }, byQuarter), found = [...byQuarter.keys()].sort();
  let newest = found.pop();
  // The newest report may have come out without a release, or before it.
  if (newest && byQuarter.get(newest)!.every((f) => f.perhaps) && (await read(newest, 3))?.pair.now == null) newest = found.pop();
  if (!newest || now - Date.parse(newest) > 200 * DAY) return none("no results release of late");
  const number = fiscalNumber(newest, years);
  if (!number) return none("not sure: which quarter of its fiscal year the newest is");
  return growthFrom(read, newest, number);
}
