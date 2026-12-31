// Which funds hold a stock. Counted from SEC's files by a run of its own when there's a new quarter
// (scripts/owners.ts), and published as one file, which the app takes from there.
import { mkdir, readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import { storedCompany } from "./companies.ts";
import { bulkSplits } from "./bulk.ts";
import { DATA_DIR, PUBLISHED } from "./config.ts";
import { db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { fetchFile, request } from "./published.ts";
import { companyKey } from "./sec-names.ts";
import { allSymbols } from "./symbols.ts";
import { WORTH } from "../shared/groups.ts";
import { OWNERS_TAG, ownersShown, type Listing, type OwnerFile, type OwnersShown, type StockOwners } from "../shared/owners.ts";
import { isPacked, type Packed } from "../shared/manifest.ts";
import type { Company, SymbolInfo } from "../shared/types.ts";

db.exec(`
  CREATE TABLE IF NOT EXISTS owner_quarters (day TEXT PRIMARY KEY, coverage INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS owner_counts (
    day TEXT NOT NULL REFERENCES owner_quarters(day), symbol TEXT NOT NULL, funds INTEGER NOT NULL,
    PRIMARY KEY(day, symbol)
  );
  CREATE TABLE IF NOT EXISTS owner_stocks (symbol TEXT PRIMARY KEY, data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS owner_file (id INTEGER PRIMARY KEY CHECK (id = 1), sha256 TEXT NOT NULL);
`);

/** Puts a whole file in the place of what was there. `sha256` tells it from the next. */
export function storeOwners({ quarters, stocks }: OwnerFile, sha256: string): void {
  if (!quarters.length || !Object.keys(stocks).length) throw new Error("no funds in the file");
  const quarter = db.prepare("INSERT INTO owner_quarters VALUES (?, ?)"), count = db.prepare("INSERT INTO owner_counts VALUES (?, ?, ?)");
  const keep = db.prepare("INSERT INTO owner_stocks VALUES (?, ?)");
  db.exec("BEGIN IMMEDIATE");
  try {
    db.exec("DELETE FROM owner_counts; DELETE FROM owner_quarters; DELETE FROM owner_stocks");
    for (const { day, funds } of quarters) quarter.run(day, funds);
    for (const [symbol, stock] of Object.entries(stocks)) {
      keep.run(symbol, JSON.stringify(stock));
      quarters.forEach(({ day }, i) => { if (stock.funds[i]) count.run(day, symbol, stock.funds[i]); });
    }
    db.prepare("INSERT OR REPLACE INTO owner_file VALUES (1, ?)").run(sha256);
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

async function announced(): Promise<Packed | null> {
  try {
    const file = await (await request(`download/${OWNERS_TAG}/manifest.json`, 30_000)).json();
    if (!isPacked(file)) throw new Error("the file is of a kind this version can't read; updating the app may help");
    return file;
  } catch (error) {
    if (error instanceof HttpError && error.status === 404) return null;
    throw error;
  }
}

/** Takes the published counts if they aren't those that are here; true if so. Throws if there are some and they can't be had. */
export async function takeOwners(): Promise<boolean> {
  if (!PUBLISHED) return false;
  const folder = join(DATA_DIR, "incoming-owners");
  try {
    const file = await announced();
    if (!file || db.prepare("SELECT 1 FROM owner_file WHERE sha256 = ?").get(file.rawSha256)) return false;
    await rm(folder, { recursive: true, force: true });
    await mkdir(folder, { recursive: true });
    const path = await fetchFile(OWNERS_TAG, file, join(folder, "owners.json"));
    storeOwners(JSON.parse(await readFile(path, "utf8")) as OwnerFile, file.rawSha256);
    return true;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** The same for the running app, where a failure leaves what there was. */
export const updateOwners = (): Promise<boolean> => takeOwners().catch((error: unknown) => {
  console.error("Kept the funds there were; couldn't use the published:", (error as Error).message);
  return false;
});

const held = (symbol: string) => {
  const row = db.prepare("SELECT data FROM owner_stocks WHERE symbol = ?").get(symbol);
  return row ? (JSON.parse(String(row.data)) as StockOwners) : null;
};

/** The symbols whose companies have the same name, by symbol: a company's classes, and now and then another company. */
export function namesakes(all: readonly SymbolInfo[]): ReadonlyMap<string, readonly string[]> {
  const byName = Map.groupBy(all, (s) => companyKey(s.name));
  return new Map([...byName.values()].flatMap((alike) => alike.map((s) => [s.symbol, alike.map((a) => a.symbol)] as const)));
}

/** The company's listed classes that share one count of shares, the one asked for first. */
function classes(symbol: string, alike: readonly string[]): Company[] {
  const found = alike.flatMap((s) => storedCompany(s) ?? []), own = found.find((c) => c.symbol === symbol);
  const count = (c: Company) => (c.shares ?? 0) / (WORTH.get(c.symbol) ?? 1);
  return own ? [own, ...found.filter((c) => c !== own && c.sic === own.sic && count(c) === count(own))] : [];
}

/** What the Owners panel shows, given the stock's `namesakes`; without `quarters` before anything has been counted. */
export function ownersOf(symbol: string, alike: readonly string[] = []): OwnersShown {
  const quarters = db.prepare("SELECT day, coverage AS funds FROM owner_quarters ORDER BY day DESC").all() as unknown as OwnerFile["quarters"];
  const none = quarters.map(() => null), stock = held(symbol) ?? { funds: none, shares: none, largest: [] };
  const listing = (c: { symbol: string; counts?: Listing["counts"] }, of: StockOwners): Listing => ({ stock: of, splits: bulkSplits(c.symbol), counts: c.counts ?? [] });
  const [own, ...others] = quarters.length ? classes(symbol, alike) : [];
  return ownersShown(quarters, [listing(own ?? { symbol }, stock), ...others.flatMap((c) => {
    const of = held(c.symbol);
    return of ? [listing(c, of)] : [];
  })]);
}

export const owners = async (symbol: string): Promise<OwnersShown> => ownersOf(symbol, namesakes(await allSymbols()).get(symbol));
