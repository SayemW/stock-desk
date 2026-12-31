// Every company's figures and industry, for ratings, screens and industry groups.
import { bulkSplits, covers } from "./bulk.ts";
import { countable, db, lastCached } from "./db.ts";
import { holdOff, HttpError } from "./fetch.ts";
import { everySplit, lacksSplit, withLost } from "./old-splits.ts";
import { yahooCount } from "./share-counts.ts";
import { companyRecord, filingState } from "./sec.ts";
import { oldSplits } from "./yahoo.ts";
import { basisOf, companyOnShares, newShares, olderOnShares } from "../shared/later-splits.ts";
import { shortFigures, type OlderFigures, type ShortFigures } from "../shared/older-figures.ts";
import { hasFigures, isRecent } from "../shared/periods.ts";
import { isMarked, withAdjusted } from "../shared/shown-eps.ts";
import { companyFrom } from "../shared/past-company.ts";
import type { Growth } from "../shared/screens.ts";
import type { AdjustedEps, Company, Period, Split } from "../shared/types.ts";
import { untilSplit } from "../shared/usable-count.ts";

db.exec(`CREATE TABLE IF NOT EXISTS companies (
  symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL, older TEXT
)`);
if (!db.prepare("PRAGMA table_info(companies)").all().some((c) => c.name === "older")) db.exec("ALTER TABLE companies ADD COLUMN older TEXT");
countable("companies");

/** SEC refused after about 1,800 companies at four a second. */
const EACH = 1000;
/** SEC lets a caller it has refused back in after ten minutes. */
const PAUSE = 10 * 60_000;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Raised when the figures are read differently, so that stored ones are fetched again. */
export const READING = 18;

/** Ends what a record was read after where its older splits couldn't be had. */
const UNKNOWN = " and older ones";
/** The same where covers of its reports are left to read: it's no basis to stay with, so the next day's look reads on. */
const UNREAD = " and older covers";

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

/** Whether a row's figures are left alone by a new split. */
const PER_SHARE = "json_extract(data, '$.isPerShare') AS per_share";

/** How many of today's shares a share of a row's figures has become, by the splits that its prices know. */
function sharesSince({ filed, checked_at, per_share }: Record<string, unknown>, splits: readonly Split[]): number {
  const basis = splits.length && !per_share ? basisOf(String(filed)) : null;
  return basis ? newShares(basis, new Date(Number(checked_at)).toISOString().slice(0, 10), splits) : 1;
}

const asFiled = (row: Record<string, unknown>, splits: readonly Split[]) => untilSplit(companyOnShares(JSON.parse(String(row.data)) as Company, sharesSince(row, splits)), splits);
const fromStored = (row: Record<string, unknown>, splits: readonly Split[], day: string | undefined) => companyFrom(asFiled(row, splits), yahooCount(String(row.symbol)), day);

/** Each of `symbols` whose figures are here, one at a time; with a past `day`, as they were known then. */
export function* allCompanies(symbols: Iterable<string>, day?: string): Generator<Company> {
  const wanted = new Set(symbols);
  for (const row of db.prepare(`SELECT symbol, filed, checked_at, data, ${PER_SHARE} FROM companies WHERE data IS NOT NULL ORDER BY symbol`).iterate()) {
    const symbol = String(row.symbol);
    if (wanted.has(symbol)) yield fromStored(row, bulkSplits(symbol), day);
  }
}

/** One company's figures, without going through all of them. `splits`: those of the prices they're shown with. */
export function storedCompany(symbol: string, day?: string, splits: readonly Split[] = bulkSplits(symbol)): Company | undefined {
  const row = db.prepare(`SELECT symbol, filed, checked_at, data, ${PER_SHARE} FROM companies WHERE symbol = ? AND data IS NOT NULL`).get(symbol);
  return row && fromStored(row, splits, day);
}

/** The same as filed: with no estimates, and SEC's share counts alone. */
export function filedCompany(symbol: string, splits: readonly Split[] = bulkSplits(symbol)): Company | undefined {
  const row = db.prepare(`SELECT filed, checked_at, data, ${PER_SHARE} FROM companies WHERE symbol = ? AND data IS NOT NULL`).get(symbol);
  return row && asFiled(row, splits);
}

/** The quarters and years from before those in `storedCompany`. */
export function olderFigures(symbol: string, splits: readonly Split[] = bulkSplits(symbol)): ShortFigures | null {
  const row = db.prepare(`SELECT filed, checked_at, older, ${PER_SHARE} FROM companies WHERE symbol = ?`).get(symbol);
  return row?.older ? olderOnShares(JSON.parse(String(row.older)) as ShortFigures, sharesSince(row, splits)) : null;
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

/** Nothing new was found. */
const looked = (symbol: string) => void db.prepare("UPDATE companies SET outcome = 'ok', checked_at = ? WHERE symbol = ?").run(Date.now(), symbol);

/** The day of each company's latest results announcement, from what its figures were read after (`basis` below). */
export function announcedDays(symbol?: string): Map<string, string> {
  const rows = db.prepare(`SELECT symbol, filed FROM companies WHERE filed IS NOT NULL${symbol === undefined ? "" : " AND symbol = ?"}`)
    .all(...(symbol === undefined ? [] : [symbol]));
  return new Map(rows.flatMap((r) => {
    const day = String(r.filed).split(" ")[2] ?? "";
    return /^\d{4}-\d\d-\d\d$/.test(day) ? [[String(r.symbol), day] as const] : [];
  }));
}

/** Banks, insurers, funds, lenders and holders of property: SEC's industries from 6000 to 6999. */
export const inFinance = (): Set<string> => new Set(db.prepare("SELECT symbol FROM companies WHERE json_extract(data, '$.sic') LIKE '6%'").all().map((r) => String(r.symbol)));

/** What `filingState` said when a company's figures were read; null where that's no use any more. */
export function knownState(symbol: string): Awaited<ReturnType<typeof filingState>> {
  const row = db.prepare("SELECT filed, json_extract(data, '$.sic') AS sic, json_extract(data, '$.industry') AS industry FROM companies WHERE symbol = ? AND outcome = 'ok'").get(symbol);
  const cik = lastCached<number>(`cik:2:${symbol}`), [reading, report, announced] = String(row?.filed).split(" ");
  if (!row || !cik || reading !== String(READING) || report === undefined || announced === undefined) return null;
  return { cik, sic: String(row.sic ?? ""), industry: String(row.industry ?? ""), latest: `${report} ${announced}` };
}

type CompanyRecord = Awaited<ReturnType<typeof companyRecord>>;

export interface Source {
  state: typeof filingState;
  oldSplits: typeof oldSplits;
  record: (...asked: Parameters<typeof companyRecord>) => Promise<Omit<CompanyRecord, "older" | "unread"> & { older?: OlderFigures; unread?: boolean }>;
}

export const FROM_SEC: Source = { state: filingState, record: companyRecord, oldSplits };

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
const hasGap = (symbol: string) => storedCompany(symbol)?.quarters.slice(-4).some((q) => !hasFigures(q)) ?? false;

/** A stock looked at this lately has been listed all along: its symbol hasn't gone to another company meanwhile. */
const LISTED = 7 * 24 * 3_600_000;
/** What any rating takes for recent: a company that files nothing more loses its ratings after this many days, too. */
const RECENT = 200;

/** Stocks that had reports and for which SEC gives none now, so with the figures from before. For a build's log. */
export const keptFigures = new Set<string>();

/**
 * Whether a company keeps the figures it has, though what was found at SEC now has no report: it can have got a number of
 * its own as a new parent, or a list can lack something for a day. Not where the industry is another or a split has come since, and only while
 * its newest quarter is recent.
 */
function staysAsItWas(symbol: string, old: Stored, state: Awaited<ReturnType<typeof filingState>>): boolean {
  // Results announced count as a report, which may be too new for the list.
  const hadReport = !!String(old?.filed ?? "").split(" ")[1];
  if (state?.latest.trim() || !hadReport || Date.now() - Number(old!.checked_at) > LISTED) return false;
  // The figures would go back to the old shares once the look at them is a month past the split.
  if (lacksSplit(symbol, splitsIn(String(old!.filed)) ?? [])) return false;
  const known = storedCompany(symbol);
  return !!known && (!state || state.sic === known.sic) && known.quarters.some((q) => hasFigures(q) && isRecent(q.end, Date.now(), RECENT));
}

/** Fetches a company's figures if something was filed or split since, or some were missing. Whether it did; null once shut out. */
async function update(symbol: string, old: Stored, pass: Pass): Promise<boolean | null> {
  await pass.gate.wait();
  if (pass.shutOut) return null;
  const state = await pass.source.state(symbol);
  if (staysAsItWas(symbol, old, state)) {
    keptFigures.add(symbol);
    looked(symbol);
    return false;
  }
  keptFigures.delete(symbol);
  if (!state) {
    save(symbol, "none", null, null);
    return false;
  }
  // Earnings depend on the splits known, as well as on what was filed.
  const { splits: found, since } = await everySplit(symbol, pass.source.oldSplits), splits = withLost(symbol, found, splitsIn(String(old?.filed)) ?? []);
  const basis = `${READING} ${state.latest} ${JSON.stringify(splits)}${since ? UNKNOWN : ""}`;
  if (old?.outcome === "ok" && old.filed === basis && !hasGap(symbol)) {
    looked(symbol);
    return false;
  }
  // The look at what was filed may have taken long enough for another to be refused.
  await pass.gate.wait();
  if (pass.shutOut) return null;
  const { cik, sic, industry } = state;
  const { older, unread, ...record } = await pass.source.record(symbol, cik, splits, since);
  save(symbol, "ok", unread ? basis + UNREAD : basis, { symbol, sic, industry, ...record }, older);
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

/** The splits that figures were read with, from what is stored beside them. */
const splitsIn = (filed: string) => basisOf(filed)?.splits;

function due(symbols: string[], before: ReadonlyMap<string, Stored>, since: number): string[] {
  return symbols.filter((s) => {
    const row = before.get(s);
    // Figures read the old way, or without some of the splits, don't wait for tomorrow's look.
    const filed = String(row?.filed), old = row?.outcome === "ok" && (!filed.startsWith(`${READING} `) || filed.endsWith(UNKNOWN) || lacksSplit(s, splitsIn(filed) ?? bulkSplits(s)));
    return !row || old || row.outcome === "failed" || Number(row.checked_at) < since;
  });
}

/** Brings each company up to date. Figures are fetched again after a new filing or a split. */
export async function downloadCompanies(
  symbols: string[],
  { source = FROM_SEC, workers = 2, each = EACH, pause = PAUSE, since = Date.now() - FRESH, progress }: Options = {},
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
  const query = db.prepare("SELECT symbol, json_extract(data, '$.quarters[#-1]') AS quarter FROM companies WHERE outcome = 'ok'");
  for (const row of query.iterate()) {
    if (!row.quarter) continue;
    const symbol = String(row.symbol), quarters = [JSON.parse(String(row.quarter)) as Period];
    const [quarter] = withAdjusted({ quarters, years: [] }, adjusted?.get(symbol)).quarters, { end, epsChange, epsFromLoss, salesChange } = quarter!;
    if (!isRecent(end, today, 200)) continue;
    result.set(symbol, { end, epsChange, salesChange, ...(epsFromLoss && { epsFromLoss }), ...(isMarked(quarter!) && { epsOfficial: quarter!.adjusted!.epsChange }) });
  }
  return result;
}
