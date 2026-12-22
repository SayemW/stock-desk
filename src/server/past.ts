// All stocks as they were on a past day, worked out from what's stored when someone asks for that day.
import { reportBuilder } from "../shared/reports.ts";
import { strengthBuilder, type RatingReport } from "../shared/strength.ts";
import type { Company } from "../shared/types.ts";
import { listed } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { HttpError, Limited } from "./fetch.ts";
import { visitor } from "./limits.ts";
import { measuresBuilder, type Ranks } from "./measures.ts";
import { giveWay, readPrices, type Collector } from "./pass.ts";
import { rankingsDone, storedIndex } from "./refresh.ts";
import { pastReport } from "./reports.ts";
import { allSymbols } from "./symbols.ts";
import { KEPT } from "./yahoo.ts";

/** The 12-month rating looks this many sessions back, and two years of prices are stored. */
const REACH = 252;
/** How long past days are kept after the last question about any: each takes as much memory as the latest one. */
const KEPT_FOR = 20 * 60_000;
/** So many finished days are kept, the ones asked for last. */
const DAYS_KEPT = 2;
/** So many different days may be waited for at once, with the one being worked out. */
const MOST_WAITING = 5;
/** Seconds after which to ask again when there are more: about what one day takes. */
const ASK_AGAIN = 10;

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

/**
 * The day each visitor waits for. Someone stepping from day to day leaves most of them before they're
 * worked out, so asking for the next gives up the one before, unless somebody else waits for it too.
 */
const wanted = new Map<string, string>();
function giveUpUnlessWanted(day: string) {
  for (const one of wanted.values()) if (one === day) return;
  throw new HttpError(409, "Another day was asked for meanwhile");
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
  giveUpUnlessWanted(day);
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
/** The one asked for last at the end. */
let held: Held[] = [];
let forget: NodeJS.Timeout | undefined;
/** Ends with the last of those being worked out: one at a time, in the order they were asked for. */
let last: Promise<unknown> = Promise.resolve();

function begin(day: string): Held {
  const found = last.then(() => workOut(day)), mine: Held = { day, found, done: false, after: rankingsDone() };
  last = found.then(() => {
    mine.done = true;
    const finished = held.filter((one) => one.done), tooMany = finished.slice(0, -DAYS_KEPT);
    held = held.filter((one) => !tooMany.includes(one));
  }, () => { held = held.filter((one) => one !== mine); });
  return mine;
}

/** Everything of a past session. The last few are kept; the first question about another day works that one out. */
export function past(day: string) {
  clearTimeout(forget);
  forget = setTimeout(() => { held = held.filter((one) => !one.done); }, KEPT_FOR).unref();
  const me = visitor();
  wanted.set(me, day);
  const before = held.find((one) => one.day === day && !(one.done && one.after !== rankingsDone()));
  if (!before && new Set(wanted.values()).size > MOST_WAITING) {
    wanted.delete(me);
    throw new Limited(503, ASK_AGAIN);
  }
  const mine = before ?? begin(day), settled = () => { if (wanted.get(me) === day) wanted.delete(me); };
  held = [...held.filter((one) => one.day !== day), mine];
  mine.found.then(settled, settled);
  return mine.found;
}

export async function reportOn(name: string, session: string) {
  const { reports, ...then } = await past(session);
  return pastReport(name, reports, then);
}

