// Which companies the daily build asks SEC about. It used to be every one, each evening; most have filed nothing.
import { filedSince, isReport, Unusable, type Get } from "./sec-lists.ts";
import { knownState } from "../src/server/companies.ts";
import { db, lastCached } from "../src/server/db.ts";
import { HttpError } from "../src/server/fetch.ts";
import { askSec, filingState, forgetFilings, tickerList } from "../src/server/sec.ts";
import { newYork } from "../src/shared/calendar.ts";

// When each was really asked about: `checked_at` of the companies also moves when the lists have nothing of one.
db.exec("CREATE TABLE IF NOT EXISTS sec_asked (symbol TEXT PRIMARY KEY, at INTEGER NOT NULL)");

const HOUR = 3_600_000, DAY = 24 * HOUR;
/** A report counts once it is older than this many days (`submissions` in sec.ts), without a new filing to tell. */
const SETTLED = 7;
/** Companies not looked at for longer are asked about, and not looked for in the lists. */
const REACH = 8 * DAY;
/** From reading the lists to the last company a build can take some hours. */
const SLACK = 3 * HOUR;
/** Everyone is asked about once in so many evenings, whatever the lists say. */
const ROUND = 20;

/** `compare`: everybody is asked as before, and the log tells what the lists would have missed. */
export type Mode = "off" | "compare" | "on";
export const modeOf = (setting: string | undefined): Mode => (setting === "on" || setting === "compare" ? setting : "off");

type State = Awaited<ReturnType<typeof filingState>>;

export interface Sources {
  get: Get;
  tickers(): Promise<Record<string, number> | null>;
  state(symbol: string): Promise<State>;
  say(line: string): void;
  now: number;
  /** Without it a second look on the same day leaves out those whose turn it is, so that a day has one twentieth. */
  round: boolean;
}

const FROM_SEC = (): Sources => ({
  get: async (url) => (await askSec(url, 60_000)).text(), tickers: tickerList, state: filingState, say: console.log, now: Date.now(), round: true,
});

const numberOf = (symbol: string) => lastCached<number>(`cik:2:${symbol}`);
const checkedAt = () => new Map(db.prepare("SELECT symbol, checked_at FROM companies").all().map((r) => [String(r.symbol), Number(r.checked_at)]));

interface Chosen { /** By the lists, or as nothing is known of them. */ named: Set<string>; /** By their turn. */ round: Set<string>; from: string }

/** Those whose turn it is: the longest not asked about. */
function turnOf(symbols: readonly string[], rest: readonly string[]): Set<string> {
  const asked = new Map(db.prepare("SELECT symbol, at FROM sec_asked").all().map((r) => [String(r.symbol), Number(r.at)]));
  const at = (s: string) => asked.get(s) ?? 0;
  return new Set([...rest].sort((a, b) => at(a) - at(b)).slice(0, Math.ceil(symbols.length / ROUND)));
}

async function choose(symbols: readonly string[], { get, tickers, now, round }: Sources): Promise<Chosen> {
  const checked = checkedAt(), listed = await tickers();
  /** A symbol can become another company's. */
  const isAnother = (s: string) => { const number = listed?.[s.replace(".", "-")]; return number !== undefined && number !== numberOf(s); };
  const known = symbols.filter((s) => knownState(s) && numberOf(s) && !isAnother(s) && now - checked.get(s)! < REACH);
  if (!known.length) throw new Unusable("no company has been looked at of late");
  const since = known.reduce((least, s) => Math.min(least, checked.get(s)!), now) - SLACK;
  const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  const from = newYork(since).day, settledFrom = day(since - SETTLED * DAY), settled = day(now - SETTLED * DAY);
  const settles = (filed: string) => filed >= settledFrom && filed < settled;
  const filings = await filedSince(settledFrom, newYork(now).day, { get, now, matters: (filed) => filed >= from || settles(filed) });
  const filers = new Set(filings.filter((f) => f.filed >= from || (isReport(f) && settles(f.filed))).map((f) => f.cik));
  const quiet = new Set(known.filter((s) => !filers.has(numberOf(s)!)));
  return { named: new Set(symbols.filter((s) => !quiet.has(s))), round: round ? turnOf(symbols, [...quiet]) : new Set(), from };
}

/** Only words that were made for the log: another error's may hold anything. */
const reasonOf = (error: unknown) => (error instanceof Unusable || error instanceof HttpError ? error.message : "an error of its own");

/** What a build asks by: `state` in place of `filingState`, and `report` for the log once all are through. */
export interface Asking { state(symbol: string): Promise<State>; report(): void }

export async function whomToAsk(symbols: readonly string[], mode: Mode, given: Partial<Sources> = {}): Promise<Asking> {
  const sources = { ...FROM_SEC(), ...given }, { say } = sources, asked = new Set<string>();
  const ask = async (symbol: string) => {
    const state = await sources.state(symbol);
    db.prepare("INSERT OR REPLACE INTO sec_asked VALUES (?, ?)").run(symbol, Date.now());
    asked.add(symbol);
    return state;
  };
  if (mode === "off") return { state: ask, report: () => undefined };
  const chosen = await choose(symbols, sources).catch((error: unknown) => {
    say(`SEC's lists can't be used, so every company is asked about: ${reasonOf(error)}`);
    return null;
  });
  if (!chosen) return { state: ask, report: () => undefined };
  const { named, round, from } = chosen;
  // A list named a company because of what it filed since. An answer from before that, kept for some hours, wouldn't have it.
  if (mode === "on") forgetFilings(sources.now - HOUR);
  say(`SEC's lists since ${from}: ${named.size} of ${symbols.length} companies to ask about, and ${round.size} whose turn it is${mode === "compare" ? "; all are asked, to compare" : ""}`);
  const before = new Map(symbols.map((s) => [s, knownState(s)?.latest]));
  const isQuiet = (s: string) => mode === "on" && !named.has(s) && !round.has(s);
  return {
    // One that failed has no state to go by any more.
    state: async (symbol) => (isQuiet(symbol) ? knownState(symbol) : null) ?? ask(symbol),
    report() {
      const changed = [...asked].filter((s) => { const now = knownState(s); return now && before.get(s) !== undefined && now.latest !== before.get(s); });
      const missed = changed.filter((s) => !named.has(s));
      say(`SEC was asked about ${asked.size} companies, ${changed.length} had something new. Not named by the lists: ${missed.length}${missed.length ? ` (${missed.sort().join(", ")})` : ""}`);
    },
  };
}
