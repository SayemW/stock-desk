// All stocks as they were on a past day, worked out from what's stored when someone asks for that day.
import { reportBuilder } from "../shared/reports.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import type { Company } from "../shared/types.ts";
import { listed } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { HttpError } from "./fetch.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { giveWay } from "./give-way.ts";
import { readPrices, type Collector } from "./pass.ts";
import { rankingsDone, storedIndex } from "./refresh.ts";
import { pastReport } from "./reports.ts";
import { allSymbols } from "./symbols.ts";
import { KEPT } from "./yahoo.ts";

/** The 12-month rating looks this many sessions back, and two years of prices are stored. */
const REACH = 252;
/** How long a past day nobody asks about is kept: it takes as much memory as the latest one. */
const KEPT_FOR = 20 * 60_000;

export interface PastDay {
  day: string;
  /** The sessions beside it that can be shown; null at either end. */
  before: string | null;
  after: string | null;
  first: string;
  last: string;
}

/** The latest session by `asked`, among those that can be shown: the last year's, without the latest one. */
export function sessionBy(asked: string, sessions: readonly string[]): PastDay {
  // The index is stored from its beginning, the stocks only for so long.
  const shown = sessions.slice(-KEPT).slice(REACH, -1);
  const at = shown.findLastIndex((day) => day <= asked);
  if (!shown.length) throw new HttpError(404, "There aren't enough prices stored to go back");
  if (at < 0) throw new HttpError(404, `Days before ${shown[0]} can't be shown: a year of prices before them is needed`);
  return { day: shown[at]!, before: shown[at - 1] ?? null, after: shown[at + 1] ?? null, first: shown[0]!, last: shown.at(-1)! };
}

export async function pastDay(asked: string): Promise<PastDay> {
  if (!/^\d{4}-\d\d-\d\d$/.test(asked) || Number.isNaN(Date.parse(asked))) throw new HttpError(400, "Not a day");
  return sessionBy(asked, (await storedIndex(false)).map((b) => b.time));
}

/** The first and the last past day that can be shown, and all between them. */
export async function pastDays() {
  const sessions = (await storedIndex(false)).map((b) => b.time), { first, last } = sessionBy(sessions.at(-1)!, sessions);
  return { first, last, days: sessions.filter((day) => day >= first && day <= last) };
}

/** The day last asked for. Someone stepping from day to day leaves most of them before they're worked out. */
let wanted = "";
function giveUpUnlessWanted(day: string) {
  if (day !== wanted) throw new HttpError(409, "Another day was asked for meanwhile");
}

/** Passes on only the bars up to the day. */
const upTo = (day: string, collectors: readonly Collector[]): Collector => ({
  add(symbol, bars) {
    giveUpUnlessWanted(day);
    const end = bars.findLastIndex((b) => b.time <= day) + 1;
    if (end) for (const collector of collectors) collector.add(symbol, bars.slice(0, end));
  },
});

/** The ratings of before that day, without those that would need older prices than are stored. */
function withEnoughBefore(report: RatingReport, first: string): RatingReport {
  return report && { ...report, prior: report.prior.map((p) => (p.date && p.date >= first ? p : { date: p.date, ranks: {} })) };
}

async function workOut(day: string) {
  const stocks = await allSymbols(), symbols = stocks.map((s) => s.symbol);
  const sessions = await storedIndex(false), index = sessions.filter((b) => b.time <= day);
  const companies = new Map<string, Company>(), pause = giveWay();
  for (const company of allCompanies(symbols, day)) {
    companies.set(company.symbol, company);
    giveUpUnlessWanted(day);
    await pause();
  }
  const names = new Map(stocks.map((s) => [s.symbol, s.name]));
  const strength = strengthBuilder(index, await listed(companies.values(), day));
  const measures = measuresBuilder(stocks, companies, index, day), reports = reportBuilder();
  await readPrices(symbols, [upTo(day, [strength, measures, { add: (symbol, bars) => reports.add(symbol, names.get(symbol)!, bars) }])]);
  // The ratings of companies and groups are only stored as of now.
  const ranks: Ranks = { grades: null, prices: withEnoughBefore(strength.finish(), sessionBy(day, sessions.map((b) => b.time)).first), groups: new Map() };
  return { ranks, measured: measures.result(), reports: reports.finish() };
}

interface Held {
  day: string;
  found: ReturnType<typeof workOut>;
  done: boolean;
  /** How many rankings there had been: after another the stored data may differ, by a split for one. */
  after: number;
}
let held: Held | null = null;
let forget: NodeJS.Timeout | undefined;

/** Everything of a past session. One is kept; the first question about another day works that one out. */
export function past(day: string) {
  clearTimeout(forget);
  forget = setTimeout(() => { held = null; }, KEPT_FOR).unref();
  wanted = day;
  if (held?.day === day && !(held.done && held.after !== rankingsDone())) return held.found;
  const mine: Held = { day, found: workOut(day), done: false, after: rankingsDone() };
  held = mine;
  mine.found.then(() => { mine.done = true; }, () => { if (held === mine) held = null; });
  return mine.found;
}

export async function reportOn(name: string, session: string) {
  const { reports, ...then } = await past(session);
  return pastReport(name, reports, then);
}

