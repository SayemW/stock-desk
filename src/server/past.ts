// All stocks as they were on a past day, worked out from what's stored when someone asks for that day.
import { isDay, sessionBy as sessionIn, type PastDay } from "../shared/past-day.ts";
import { reportBuilder } from "../shared/report-builder.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import type { Company } from "../shared/types.ts";
import { listed } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { BULK } from "./config.ts";
import { HttpError } from "./fetch.ts";
import { isFirst } from "./first-start.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { giveWay } from "./give-way.ts";
import { readPrices, type Collector } from "./pass.ts";
import { areCountsDue, rankingsDone, storedDays, storedIndex } from "./refresh.ts";
import { pastReport } from "./reports.ts";
import { allSymbols } from "./symbols.ts";

/** How long a past day nobody asks about is kept: it takes as much memory as the latest one. */
const KEPT_FOR = 20 * 60_000;

/** As the shared `sessionBy`, with an error where there is none. */
export function sessionBy(asked: string, sessions: readonly string[]): PastDay {
  const found = sessionIn(asked, sessions);
  if (typeof found === "string") throw new HttpError(404, found);
  return found;
}

const sessionDays = async () => (await storedDays(await storedIndex(false))).map((d) => d.time);

/** Looked at no more once it's so, as it reads through all stocks. */
let allThere = false;
/** Ranked among the stocks loaded so far, a past day would be wrong. An app that downloads none has no ranks to be wrong. */
async function needAll() {
  if (allThere) return;
  const symbols = (await allSymbols()).map((s) => s.symbol);
  allThere = !BULK || (!isFirst(symbols) && !areCountsDue(symbols));
  if (!allThere) throw new HttpError(503, "Past days can be shown once the first download is through");
}

export async function pastDay(asked: string): Promise<PastDay> {
  if (!isDay(asked)) throw new HttpError(400, "Not a day");
  await needAll();
  return sessionBy(asked, await sessionDays());
}

/** The first and the last past day that can be shown, and all between them. */
export async function pastDays() {
  const sessions = await sessionDays(), { first, last } = sessionBy(sessions.at(-1)!, sessions);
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
  const upToDay = (b: { time: string }) => b.time <= day;
  const whole = await storedIndex(false), index = whole.filter(upToDay), sessions = await storedDays(whole);
  const companies = new Map<string, Company>(), pause = giveWay();
  for (const company of allCompanies(symbols, day)) {
    companies.set(company.symbol, company);
    giveUpUnlessWanted(day);
    await pause();
  }
  const names = new Map(stocks.map((s) => [s.symbol, s.name]));
  const strength = strengthBuilder(sessions.filter(upToDay), await listed(companies.values(), day));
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

