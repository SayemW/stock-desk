// The daily data's companies, as the count of the funds has them beside it.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { gunzipSync } from "node:zlib";

/** `companies.sqlite.gz` in `dir`, unpacked; null where it isn't there. */
export function companiesIn(dir: string): DatabaseSync | null {
  const packed = join(dir, "companies.sqlite.gz"), path = join(dir, "companies.sqlite");
  if (!existsSync(packed)) return null;
  if (!existsSync(path)) writeFileSync(path, gunzipSync(readFileSync(packed)));
  return new DatabaseSync(path, { readOnly: true });
}

/** The tickers of today. */
export function tickersIn(dir: string): string[] {
  const db = companiesIn(dir), symbols = db?.prepare("SELECT symbol FROM companies").all().map((row) => String(row.symbol)) ?? [];
  db?.close();
  return symbols;
}
