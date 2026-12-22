// Two years of daily bars for every stock, for ratings and screens. Resumes where it stopped.
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import type { Bar, History } from "../shared/types.ts";

db.exec(`CREATE TABLE IF NOT EXISTS prices (
  symbol TEXT PRIMARY KEY, outcome TEXT NOT NULL, bars TEXT, fetched_at INTEGER NOT NULL
)`);

/** Prices this recent aren't fetched again. */
const FRESH = 12 * 3_600_000;

export interface BulkStatus {
  expected: number;
  /** Have prices. */
  loaded: number;
  /** The source says it has none: leave them out. */
  noData: number;
  /** Couldn't be downloaded; tried again next time. */
  failed: number;
  running: boolean;
  /** Every expected symbol is loaded or known to have no data. Compare nothing until true. */
  complete: boolean;
}

export function bulkStatus(symbols: string[], running: boolean): BulkStatus {
  const wanted = new Set(symbols);
  const count = { ok: 0, none: 0, failed: 0 };
  for (const row of db.prepare("SELECT symbol, outcome FROM prices").all()) {
    if (wanted.has(String(row.symbol))) count[row.outcome as keyof typeof count]++;
  }
  return {
    expected: wanted.size,
    loaded: count.ok,
    noData: count.none,
    failed: count.failed,
    running,
    complete: wanted.size > 0 && count.ok + count.none === wanted.size,
  };
}

/** Each loaded stock's daily bars, one at a time so that they needn't all be in memory. */
export function* allBars(): Generator<[string, Bar[]]> {
  for (const row of db.prepare("SELECT symbol, bars FROM prices WHERE outcome = 'ok' ORDER BY symbol").iterate()) {
    yield [String(row.symbol), JSON.parse(String(row.bars)) as Bar[]];
  }
}

function save(symbol: string, outcome: "ok" | "none" | "failed", bars: Bar[] | null): void {
  // A failed refresh keeps the bars there already.
  db.prepare(`INSERT INTO prices VALUES (?, ?, ?, ?)
    ON CONFLICT (symbol) DO UPDATE SET outcome = excluded.outcome, bars = excluded.bars, fetched_at = excluded.fetched_at
    WHERE excluded.outcome != 'failed' OR prices.outcome != 'ok'`)
    .run(symbol, outcome, bars && JSON.stringify(bars), Date.now());
}

interface Options {
  workers?: number;
  /** How long to hold off after being told to slow down. */
  pause?: number;
  progress?: (done: number, total: number) => void;
}

export async function download(
  symbols: string[],
  fetchHistory: (symbol: string) => Promise<History>,
  { workers = 4, pause = 60_000, progress }: Options = {},
): Promise<void> {
  const fresh = new Set(
    db.prepare("SELECT symbol FROM prices WHERE outcome != 'failed' AND fetched_at > ?").all(Date.now() - FRESH).map((r) => String(r.symbol)),
  );
  const queue = symbols.filter((s) => !fresh.has(s));
  const total = queue.length;
  let done = 0;
  let inARow = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      for (let symbol = queue.shift(); symbol; symbol = queue.shift()) {
        for (let attempt = 1; ; attempt++) {
          try {
            save(symbol, "ok", (await fetchHistory(symbol)).bars);
            inARow = 0;
          } catch (error) {
            const status = error instanceof HttpError ? error.status : 0;
            if (status === 429 && attempt <= 3) {
              await new Promise((r) => setTimeout(r, pause * attempt));
              continue;
            }
            const none = status === 404 || (error as Error).message.startsWith("No prices for");
            save(symbol, none ? "none" : "failed", null);
            inARow = none ? 0 : inARow + 1;
            // Offline or shut out: stop asking, and carry on another time.
            if (inARow >= 25) queue.length = 0;
          }
          break;
        }
        progress?.(++done, total);
      }
    }),
  );
}
