// Every company's figures and industry, for ratings, screens and industry groups.
import { bulkSplits } from "./bulk.ts";
import { db } from "./db.ts";
import { companyRecord, filingState } from "./sec.ts";
import type { Growth } from "../shared/screens.ts";
import type { Company } from "../shared/types.ts";

db.exec(`CREATE TABLE IF NOT EXISTS companies (
  symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, filed TEXT, data TEXT, checked_at INTEGER NOT NULL
)`);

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
    complete: !running && wanted.size > 0 && count.ok + count.none === wanted.size,
  };
}

/** Each of `symbols` whose figures are here, one at a time. */
export function* allCompanies(symbols: Iterable<string>): Generator<Company> {
  const wanted = new Set(symbols);
  for (const row of db.prepare("SELECT symbol, data FROM companies WHERE data IS NOT NULL ORDER BY symbol").iterate()) {
    if (wanted.has(String(row.symbol))) yield JSON.parse(String(row.data)) as Company;
  }
}

/** A failure keeps the figures there already. */
function save(symbol: string, outcome: "ok" | "none" | "failed", filed: string | null, data: Company | null): void {
  db.prepare(`INSERT INTO companies VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (symbol) DO UPDATE SET outcome = excluded.outcome, checked_at = excluded.checked_at,
      filed = CASE WHEN excluded.outcome = 'failed' THEN companies.filed ELSE excluded.filed END,
      data = CASE WHEN excluded.outcome = 'failed' THEN companies.data ELSE excluded.data END`)
    .run(symbol, outcome, filed, data && JSON.stringify(data), Date.now());
}

export interface Source {
  state: typeof filingState;
  record: typeof companyRecord;
}

/** Brings each company up to date. Figures are fetched again after a new filing or a split. */
export async function downloadCompanies(
  symbols: string[],
  { source = { state: filingState, record: companyRecord } as Source, workers = 4, progress = (_done: number, _total: number) => {} } = {},
): Promise<void> {
  const before = new Map(
    db.prepare("SELECT symbol, outcome, filed, checked_at FROM companies").all().map((r) => [String(r.symbol), r]),
  );
  const queue = symbols.filter((s) => {
    const row = before.get(s);
    return !row || row.outcome === "failed" || Date.now() - Number(row.checked_at) > FRESH;
  });
  const total = queue.length;
  let done = 0;
  let inARow = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
        try {
          const state = await source.state(symbol);
          const old = before.get(symbol);
          // Earnings depend on the splits known, as well as on what was filed.
          const splits = bulkSplits(symbol);
          const basis = state && `${state.latest} ${JSON.stringify(splits)}`;
          if (!state) save(symbol, "none", null, null);
          else if (old?.outcome === "ok" && old.filed === basis) {
            db.prepare("UPDATE companies SET checked_at = ? WHERE symbol = ?").run(Date.now(), symbol);
          } else {
            const { cik, sic, industry } = state;
            const record = await source.record(symbol, cik, splits);
            save(symbol, "ok", basis, { symbol, sic, industry, ...record });
          }
          inARow = 0;
        } catch (error) {
          save(symbol, "failed", null, null);
          // Offline or shut out: stop asking, and carry on another time.
          if (++inARow >= 25) queue.length = 0;
          if (inARow === 1) console.error(`Figures for ${symbol}:`, (error as Error).message);
        }
        progress(++done, total);
      }
    }),
  );
}

/** Only successful records, and only the newest quarter, even when that quarter has gaps. */
export function quarterlyGrowth(symbol?: string): Map<string, Growth> {
  const result = new Map<string, Growth>();
  const today = Date.parse(new Date().toISOString().slice(0, 10));
  const query = db.prepare(`SELECT symbol, json_extract(data, '$.quarters[#-1]') AS quarter
    FROM companies WHERE outcome = 'ok'${symbol === undefined ? "" : " AND symbol = ?"}`);
  for (const row of query.iterate(...(symbol === undefined ? [] : [symbol]))) {
    if (!row.quarter) continue;
    const { end, epsChange, salesChange } = JSON.parse(String(row.quarter));
    const age = today - Date.parse(end);
    if (!(age >= 0 && age <= 200 * 86_400_000)) continue;
    result.set(String(row.symbol), { end, epsChange, salesChange });
  }
  return result;
}
