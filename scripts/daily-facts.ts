// Counts what a day's download brought, and refuses one that isn't whole.
import type { DatabaseSync } from "node:sqlite";
import { problems, type DayFacts, type Newest } from "./daily-check.ts";
import type { Rankings } from "../src/server/rankings.ts";
import { hasFigures, isRecent } from "../src/shared/periods.ts";
import type { Bar, Period } from "../src/shared/types.ts";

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

/** Days since the end of a quarter within which the next report has come: a year's last takes longest. */
const RECENT = 200;

/** A quarter that is announced and not yet in SEC's data has no figures, and says nothing here. */
export function newestFigures(db: DatabaseSync, wanted: ReadonlySet<string>, session: string): Newest {
  const count = { companies: 0, eps: 0, sales: 0 };
  for (const row of db.prepare("SELECT symbol, json_extract(data, '$.quarters') AS quarters FROM companies WHERE data IS NOT NULL").iterate()) {
    const last = wanted.has(String(row.symbol)) ? (JSON.parse(String(row.quarters ?? "[]")) as Period[]).findLast(hasFigures) : undefined;
    if (!last) continue;
    count.companies++;
    if (!isRecent(last.end, Date.parse(session), RECENT)) continue;
    if (last.eps !== null) count.eps++;
    if (last.sales !== null) count.sales++;
  }
  return count;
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
  console.log(`Of ${newest.companies} companies with quarters, ${newest.eps} have earnings and ${newest.sales} have sales for a recent one`);
  if (found.length || !rankings) throw new Error(`${session} isn't whole, so nothing is published:\n- ${found.join("\n- ")}`);
  return { ...input, rankings, facts, failed: [...new Set([...prices.failed, ...companies.failed])].sort() };
}
