// Every company's figures and industry, for ratings, screens and industry groups.
import { covers } from "./bulk.ts";
import { countable, db } from "./db.ts";
import { holdOff, HttpError } from "./fetch.ts";
import { everySplit } from "./old-splits.ts";
import { yahooShares } from "./share-counts.ts";
import { companyRecord, filingState } from "./sec.ts";
import { oldSplits } from "./yahoo.ts";
import { companyOn } from "../shared/as-of.ts";
import { estimated } from "../shared/eps-estimate.ts";
import { shortFigures, type OlderFigures, type ShortFigures } from "../shared/older-figures.ts";
import { hasFigures, isRecent } from "../shared/periods.ts";
import { withReleased, type Released } from "../shared/release-quarter.ts";
import { isMarked, withAdjusted } from "../shared/shown-eps.ts";
import { inSingleShares } from "../shared/share-units.ts";
import type { Growth } from "../shared/screens.ts";
import type { AdjustedEps, Company, Period } from "../shared/types.ts";

db.exec(`CREATE TABLE IF NOT EXISTS companies (
  symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL, older TEXT, released TEXT
)`);
for (const column of ["older", "released"]) {
  if (!db.prepare("PRAGMA table_info(companies)").all().some((c) => c.name === column)) db.exec(`ALTER TABLE companies ADD COLUMN ${column} TEXT`);
}
countable("companies");

/** SEC refused after about 1,800 companies at four a second. */
const EACH = 1000;
/** SEC lets a caller it has refused back in after ten minutes. */
const PAUSE = 10 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Raised when the figures are read differently, so that stored ones are fetched again. */
const READING = 8;

/** Ends what a record was read after where its older splits couldn't be had. */
const UNKNOWN = " and older ones";

/** How often to look for a new filing. */
const FRESH = 24 * 3_600_000;

export interface CompanyStatus {
  expected: number;
  loaded: number;
  /** Not matched to a company at SEC. */
  noData: number;
  failed: number;
  running: boolean;
  complete: boolean;
}

export function companyStatus(symbols: string[], running: boolean): CompanyStatus {
  const wanted = new Set(symbols);
  const count = { ok: 0, none: 0, failed: 0 };
  for (const row of db.prepare("SELECT symbol, outcome FROM companies").all()) {
    if (wanted.has(String(row.symbol))) count[row.outcome as keyof typeof count]++;
  }
  return {
    expected: wanted.size,
    loaded: count.ok,
    noData: count.none,
    failed: count.failed,
    running,
    complete: !running && covers(count.ok + count.none, wanted.size),
  };
}

const readReleased = (released: unknown) => (released ? JSON.parse(String(released)) as Released : null);

/** SEC's share count comes before Yahoo's, and earnings per share are estimated where none are filed. */
function fromStored({ symbol: name, data, released }: Record<string, unknown>, day: string | undefined): Company {
  const symbol = String(name), stored = JSON.parse(String(data)) as Company;
  const company = withReleased(inSingleShares(day ? companyOn(stored, day) : stored), readReleased(released), day);
  const counted = { ...company, shares: company.shares ?? yahooShares(symbol, day) };
  return estimated(counted, counted);
}

/** Each of `symbols` whose figures are here, one at a time; with a past `day`, as they were known then. */
export function* allCompanies(symbols: Iterable<string>, day?: string): Generator<Company> {
  const wanted = new Set(symbols);
  for (const row of db.prepare("SELECT symbol, data, released FROM companies WHERE data IS NOT NULL ORDER BY symbol").iterate()) {
    if (wanted.has(String(row.symbol))) yield fromStored(row, day);
  }
}

/** One company's figures, without going through all of them. */
export function storedCompany(symbol: string, day?: string): Company | undefined {
  const row = db.prepare("SELECT symbol, data, released FROM companies WHERE symbol = ? AND data IS NOT NULL").get(symbol);
  return row && fromStored(row, day);
}

/** The company as SEC's data has it, without the quarter from its release and without estimates. */
export function filedCompany(symbol: string): Company | undefined {
  const row = db.prepare("SELECT data FROM companies WHERE symbol = ? AND data IS NOT NULL").get(symbol);
  return row && (JSON.parse(String(row.data)) as Company);
}

/** The newest quarter by the company's release, if SEC's data didn't have it when this was last looked at. */
export const releasedQuarter = (symbol: string): Released | null =>
  readReleased(db.prepare("SELECT released FROM companies WHERE symbol = ?").get(symbol)?.released);

/** Puts these in place of all that were kept. */
export function keepReleased(found: ReadonlyMap<string, Released>): void {
  db.exec("UPDATE companies SET released = NULL WHERE released IS NOT NULL");
  const keep = db.prepare("UPDATE companies SET released = ? WHERE symbol = ?");
  for (const [symbol, released] of found) keep.run(JSON.stringify(released), symbol);
}

/** The quarters and years from before those in `storedCompany`. */
export function olderFigures(symbol: string): ShortFigures | null {
  const data = db.prepare("SELECT older FROM companies WHERE symbol = ?").get(symbol)?.older;
  return data ? JSON.parse(String(data)) as ShortFigures : null;
}

/** A failure keeps the figures there already. */
function save(symbol: string, outcome: "ok" | "none" | "failed", filed: string | null, data: Company | null, older?: OlderFigures): void {
  db.prepare(`INSERT INTO companies (symbol, outcome, filed, data, checked_at, older) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (symbol) DO UPDATE SET outcome = excluded.outcome, checked_at = excluded.checked_at,
      filed = CASE WHEN excluded.outcome = 'failed' THEN companies.filed ELSE excluded.filed END,
      data = CASE WHEN excluded.outcome = 'failed' THEN companies.data ELSE excluded.data END,
      older = CASE WHEN excluded.outcome = 'failed' THEN companies.older ELSE excluded.older END`)
    .run(symbol, outcome, filed, data && JSON.stringify(data), Date.now(), older ? JSON.stringify(shortFigures(older)) : null);
}

/** The day of each company's latest results announcement, from what its figures were read after (`basis` below). */
export function announcedDays(symbol?: string): Map<string, string> {
  const rows = db.prepare(`SELECT symbol, filed FROM companies WHERE filed IS NOT NULL${symbol === undefined ? "" : " AND symbol = ?"}`)
    .all(...(symbol === undefined ? [] : [symbol]));
  return new Map(rows.flatMap((r) => {
    const day = String(r.filed).split(" ")[2] ?? "";
    return /^\d{4}-\d\d-\d\d$/.test(day) ? [[String(r.symbol), day] as const] : [];
  }));
}

type CompanyRecord = Awaited<ReturnType<typeof companyRecord>>;

export interface Source {
  state: typeof filingState;
  oldSplits: typeof oldSplits;
  record: (...asked: Parameters<typeof companyRecord>) => Promise<Omit<CompanyRecord, "older"> & { older?: OlderFigures }>;
}

interface Options {
  source?: Source;
  workers?: number;
  /** At least this long from one company's download to the next. */
  each?: number;
  /** How long every worker holds off after SEC refuses one. */
  pause?: number;
  /** Companies looked at after this moment aren't looked at again. */
  since?: number;
  progress?: (done: number, total: number) => void;
}

/** What one pass over the companies shares among its workers. */
interface Pass {
  source: Source;
  gate: ReturnType<typeof holdOff>;
  pause: number;
  /** SEC still refuses after waiting: more asking would only keep us shut out. */
  shutOut: boolean;
}

type Stored = Record<string, unknown> | undefined;

/** A recent report was missing from SEC's data. It can turn up later, without a new filing to tell. */
const hasGap = (symbol: string) => filedCompany(symbol)?.quarters.slice(-4).some((q) => !hasFigures(q)) ?? false;

/** Fetches a company's figures if something was filed or split since, or some were missing. Whether it did; null once shut out. */
async function update(symbol: string, old: Stored, pass: Pass): Promise<boolean | null> {
  await pass.gate.wait();
  if (pass.shutOut) return null;
  const state = await pass.source.state(symbol);
  if (!state) {
    save(symbol, "none", null, null);
    return false;
  }
  // Earnings depend on the splits known, as well as on what was filed.
  const { splits, since } = await everySplit(symbol, pass.source.oldSplits);
  const basis = `${READING} ${state.latest} ${JSON.stringify(splits)}${since ? UNKNOWN : ""}`;
  if (old?.outcome === "ok" && old.filed === basis && !hasGap(symbol)) {
    db.prepare("UPDATE companies SET checked_at = ? WHERE symbol = ?").run(Date.now(), symbol);
    return false;
  }
  // The look at what was filed may have taken long enough for another to be refused.
  await pass.gate.wait();
  if (pass.shutOut) return null;
  const { cik, sic, industry } = state;
  const { older, ...record } = await pass.source.record(symbol, cik, splits, since);
  save(symbol, "ok", basis, { symbol, sic, industry, ...record }, older);
  return true;
}

/** `update`, tried again after a pause when SEC refuses; the error once that's no use. */
async function persist(symbol: string, old: Stored, pass: Pass): Promise<boolean | null | Error> {
  for (let attempt = 1; ; attempt++) try {
    return await update(symbol, old, pass);
  } catch (error) {
    // 403 is also how SEC turns away a caller that asks too much.
    const refused = error instanceof HttpError && (error.status === 429 || error.status === 403);
    if (refused && attempt <= 2) {
      pass.gate.hold(pass.pause);
      continue;
    }
    if (refused) pass.shutOut = true;
    save(symbol, "failed", null, null);
    return error as Error;
  }
}

function due(symbols: string[], before: ReadonlyMap<string, Stored>, since: number): string[] {
  return symbols.filter((s) => {
    const row = before.get(s);
    // Figures read the old way, or without the older splits, don't wait for tomorrow's look.
    const old = row?.outcome === "ok" && (!String(row.filed).startsWith(`${READING} `) || String(row.filed).endsWith(UNKNOWN));
    return !row || old || row.outcome === "failed" || Number(row.checked_at) < since;
  });
}

/** Brings each company up to date. Figures are fetched again after a new filing or a split. */
export async function downloadCompanies(
  symbols: string[],
  { source = { state: filingState, record: companyRecord, oldSplits }, workers = 2, each = EACH, pause = PAUSE, since = Date.now() - FRESH, progress }: Options = {},
): Promise<void> {
  const before = new Map(
    db.prepare("SELECT symbol, outcome, filed, checked_at FROM companies").all().map((r) => [String(r.symbol), r]),
  );
  const queue = due(symbols, before, since);
  const total = queue.length;
  const pass: Pass = { source, gate: holdOff(), pause, shutOut: false };
  let done = 0;
  let inARow = 0;
  const work = async () => {
    for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
      const started = Date.now();
      const outcome = await persist(symbol, before.get(symbol), pass);
      if (outcome === null) return;
      const failed = outcome instanceof Error;
      inARow = failed ? inARow + 1 : 0;
      if (failed && inARow === 1) console.error(`Figures for ${symbol}:`, outcome.message);
      // Offline or shut out: stop asking, and carry on another time.
      if (pass.shutOut || inARow >= 25) queue.length = 0;
      // An unchanged company costs one request. A download is paced, and so is a failure: SEC may be struggling.
      if (outcome !== false) await sleep(each - (Date.now() - started));
      progress?.(++done, total);
    }
  };
  await Promise.all(Array.from({ length: workers }, work));
}

/** Only successful records, and only the newest quarter, even when that quarter has gaps; by `adjusted` earnings where there are any. */
export function quarterlyGrowth(adjusted?: ReadonlyMap<string, AdjustedEps>): Map<string, Growth> {
  const result = new Map<string, Growth>();
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const query = db.prepare("SELECT symbol, json_extract(data, '$.quarters[#-1]') AS quarter, released FROM companies WHERE outcome = 'ok'");
  for (const row of query.iterate()) {
    if (!row.quarter) continue;
    const symbol = String(row.symbol), { quarters } = withReleased({ quarters: [JSON.parse(String(row.quarter)) as Period] }, readReleased(row.released));
    const [quarter] = withAdjusted({ quarters: quarters.slice(-1), years: [] }, adjusted?.get(symbol)).quarters, { end, epsChange, epsFromLoss, salesChange } = quarter!;
    if (!isRecent(end, today, 200)) continue;
    result.set(symbol, { end, epsChange, salesChange, ...(epsFromLoss && { epsFromLoss }), ...(isMarked(quarter!) && { epsOfficial: quarter!.adjusted!.epsChange }) });
  }
  return result;
}
