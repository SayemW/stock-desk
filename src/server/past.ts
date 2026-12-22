// All stocks as they were on a past day, worked out from what's stored when someone asks for that day.
import { reportBuilder } from "../shared/reports.ts";
import { strengthBuilder } from "../shared/strength.ts";
import type { Company } from "../shared/types.ts";
import { listed } from "./company-shares.ts";
import { allCompanies } from "./companies.ts";
import { HttpError } from "./fetch.ts";
import { measuresBuilder, type Measured, type Ranks } from "./measures.ts";
import { giveWay, readPrices, type Collector } from "./pass.ts";
import { storedIndex } from "./refresh.ts";
import { pastReport } from "./reports.ts";
import { allSymbols } from "./symbols.ts";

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
  const shown = sessions.slice(REACH, -1);
  const at = shown.findLastIndex((day) => day <= asked);
  if (!shown.length) throw new HttpError(404, "There aren't enough prices stored to go back");
  if (at < 0) throw new HttpError(404, `Days before ${shown[0]} can't be shown: a year of prices before them is needed`);
  return { day: shown[at]!, before: shown[at - 1] ?? null, after: shown[at + 1] ?? null, first: shown[0]!, last: shown.at(-1)! };
}

export async function pastDay(asked: string): Promise<PastDay> {
  if (!/^\d{4}-\d\d-\d\d$/.test(asked) || Number.isNaN(Date.parse(asked))) throw new HttpError(400, "Not a day");
  return sessionBy(asked, (await storedIndex(false)).map((b) => b.time));
}

/** Passes on only the bars up to the day. */
const upTo = (day: string, collectors: readonly Collector[]): Collector => ({
  add(symbol, bars) {
    const end = bars.findLastIndex((b) => b.time <= day) + 1;
    if (end) for (const collector of collectors) collector.add(symbol, bars.slice(0, end));
  },
});

async function workOut(day: string) {
  const stocks = await allSymbols(), symbols = stocks.map((s) => s.symbol);
  const index = (await storedIndex(false)).filter((b) => b.time <= day);
  const companies = new Map<string, Company>(), pause = giveWay();
  for (const company of allCompanies(symbols, day)) {
    companies.set(company.symbol, company);
    await pause();
  }
  // Too small a company has no strength rating, by its shares of then.
  const receipts = new Set(stocks.filter((s) => s.receipt).map((s) => s.symbol));
  const outstanding = new Map([...companies].flatMap(([symbol, { shares }]) => (shares && !receipts.has(symbol) ? [[symbol, shares] as const] : [])));
  const names = new Map(stocks.map((s) => [s.symbol, s.name]));
  const strength = strengthBuilder(index, { ...(await listed()), outstanding });
  const measures = measuresBuilder(stocks, companies, index, day), reports = reportBuilder();
  await readPrices(symbols, [upTo(day, [strength, measures, { add: (symbol, bars) => reports.add(symbol, names.get(symbol)!, bars) }])]);
  const measured = measures.finish();
  // The ratings of companies and groups are only stored as of now.
  const ranks: Ranks & { measured: Measured } = { grades: null, prices: strength.finish(), measured };
  return { ranks, reports: reports.finish() };
}

let held: { day: string; found: ReturnType<typeof workOut> } | null = null;
let forget: NodeJS.Timeout | undefined;

/** Everything of a past session. One is kept; the first question about another day works that one out. */
function past(day: string) {
  clearTimeout(forget);
  forget = setTimeout(() => { held = null; }, KEPT_FOR).unref();
  if (held?.day !== day) {
    const found = workOut(day);
    held = { day, found };
    found.catch(() => { if (held?.found === found) held = null; });
  }
  return held!.found;
}

export const pastRanks = async (asked: string) => (await past((await pastDay(asked)).day)).ranks;

export async function reportOn(name: string, asked: string) {
  const { ranks, reports } = await past((await pastDay(asked)).day);
  return pastReport(name, reports, ranks.measured);
}

