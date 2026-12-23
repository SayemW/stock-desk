// Real estate trusts go by funds from operations (FFO) per share more than by earnings. This gathers what their
// results releases say of it, so that rules for reading it can be tried without asking SEC again. For a trial only:
//   DATA_DIR=<store of releases-all> SEC_CONTACT=<address> node scripts/ffo-tables.ts COMPANIES.sqlite OUT.jsonl
// The log is public: it gives counts, and never an error's own text.
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readEach } from "./releases-trial.ts";
import type { Kept } from "../src/server/adjusted.ts";
import { SEC_CONTACT } from "../src/server/config.ts";
import { db } from "../src/server/db.ts";
import { exhibits, fetchText } from "../src/server/releases.ts";
import { readTables, textOf } from "../src/shared/html-tables.ts";
import { hasContact, hasRow, shortened, type Short } from "../src/shared/release-statement.ts";
import type { Company } from "../src/shared/types.ts";

/** SEC's codes of trusts, of others in real estate, and of hotels: some trusts are filed under these. */
const KINDS = new Set(["6798", "6500", "6510", "6512", "6513", "6552", "7011"]);
const FFO = /\b[a-z]{0,2}ffo\b|\bfunds (?:from|available for)\b|\b(?:cash|earnings) available for distribution\b|\b[fc]ad\b/i;
/** Anything that could be part of an address, also "2 loans @ 5%". */
const AT = /@|%40/;
const MOST_TABLES = 8, MOST_LINES = 8, LONGEST = 400, EXHIBITS = 3;

export interface Told { symbol: string; end: string; url: string; tables: Short[]; lines: string[] }

/** The tables of a release with a row of FFO, and the sentences that give it per share. Nothing with a name or number for the press. */
export function ffoIn(html: string): Pick<Told, "tables" | "lines"> {
  const tables = readTables(html).filter((table) => hasRow(table, FFO)).slice(0, MOST_TABLES).map(shortened)
    .map(({ before, rows }) => ({ before: AT.test(before) ? "" : before, rows: rows.filter((row) => !row.some(([, , text]) => AT.test(text))) }));
  const lines = textOf(html).trim().split(/(?<=[a-z)\d]\.)\s+(?=[A-Z])/).filter((s) => FFO.test(s) && /\bper\b[^.]*\b(?:share|unit)/i.test(s) && /\d\.\d\d/.test(s) && s.length <= LONGEST && !hasContact(s) && !AT.test(s));
  return { tables, lines: lines.slice(0, MOST_LINES) };
}

/** Throws where what is to be published holds an address of any kind, without saying which. */
export function checkedLines(all: readonly Told[], contact: string): string {
  const text = all.map((one) => JSON.stringify(one)).join("\n") + "\n";
  if (AT.test(text) || (contact && text.includes(contact))) throw new Error("There is an address in it, so nothing is written");
  return text;
}

/** The latest quarters of each company with the filing that its release is in, as the long run has found them. */
function* filings(companies: string): Generator<{ symbol: string; quarters: { end: string; filing: string }[] }> {
  const find = new DatabaseSync(companies, { readOnly: true }).prepare("SELECT data FROM companies WHERE symbol = ? AND data IS NOT NULL");
  for (const { symbol, data } of db.prepare("SELECT symbol, data FROM adjusted ORDER BY symbol").iterate()) {
    const company = find.get(String(symbol));
    if (!company || !KINDS.has((JSON.parse(String(company.data)) as Company).sic)) continue;
    const { rows } = JSON.parse(String(data)) as Kept;
    yield { symbol: String(symbol), quarters: rows.flatMap(({ quarter, filing }) => (quarter && filing ? [{ end: quarter, filing }] : [])) };
  }
}

async function toldBy(symbol: string, quarters: readonly { end: string; filing: string }[]): Promise<Told[]> {
  const told: Told[] = [];
  for (const { end, filing } of quarters) {
    for (const url of exhibits(await fetchText(filing), filing.slice(0, filing.lastIndexOf("/"))).slice(0, EXHIBITS)) {
      const found = ffoIn(await fetchText(url));
      if (found.tables.length || found.lines.length) told.push({ symbol, end, url, ...found });
    }
  }
  return told;
}

async function main(companies: string, out: string) {
  if (!SEC_CONTACT) throw new Error("SEC doesn't give out releases without a contact address");
  const all = new Map([...filings(companies)].map(({ symbol, quarters }) => [symbol, quarters]));
  const failed = new Set<string>();
  const told = (await readEach([...all.keys()], (symbol) => toldBy(symbol, all.get(symbol)!), (symbol) => { failed.add(symbol); return []; })).flat();
  const count = (list: readonly Told[]) => new Set(list.map((one) => one.symbol)).size;
  console.log(`${all.size} companies, ${[...all.values()].filter((q) => q.length).length} with a release; FFO in a table at ${count(told.filter((t) => t.tables.length))}, only in the text at ${count(told) - count(told.filter((t) => t.tables.length))}; ${failed.size} failed`);
  writeFileSync(out, checkedLines(told, SEC_CONTACT));
  if (failed.size > all.size / 10) process.exitCode = 1;
}

if (import.meta.main) {
  const [companies, out] = process.argv.slice(2);
  if (!companies || !out) throw new Error("Say where the companies are, and where to write what is found");
  await main(companies, out).catch((error: unknown) => {
    // An error of Node's own can hold what was asked for.
    console.log(error instanceof Error && error.message.startsWith("There is an address") ? error.message : "It stopped on an error of its own.");
    process.exitCode = 1;
  });
}
