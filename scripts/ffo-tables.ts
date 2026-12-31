// Real estate trusts go by funds from operations (FFO) per share more than by earnings. This gathers what their results
// releases of the last years say of it, so that one kind can be chosen for each that goes back far enough. For a trial only:
//   SEC_CONTACT=<address> node scripts/ffo-tables.ts COMPANIES.sqlite OUT.jsonl
// What it writes can be read by anyone. It holds figures, the names of rows and columns, and the period and unit that stand
// before a table: no sentence of a release. The log is public too: it gives counts, and never an error's own text.
import { writeFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { readEach } from "./releases-trial.ts";
import { SEC_CONTACT } from "../src/server/config.ts";
import { announcements, exhibits, fetchText, quarterOf, type Filing } from "../src/server/releases.ts";
import { filingState } from "../src/server/sec.ts";
import { readTables, textOf, type Table } from "../src/shared/html-tables.ts";
import { allFigures, type ShortFigures } from "../src/shared/older-figures.ts";
import { daysBetween } from "../src/shared/periods.ts";
import type { Pair } from "../src/shared/release-eps.ts";
import { ffoInText, ffoKind } from "../src/shared/release-ffo.ts";
import { hasRow, shortened, type Short } from "../src/shared/release-statement.ts";
import { rowsOf } from "../src/shared/release-text.ts";
import type { Company, Period } from "../src/shared/types.ts";

/** SEC's codes of trusts, of others in real estate, and of hotels: some trusts are filed under these. */
const KINDS = new Set(["6798", "6500", "6510", "6512", "6513", "6552", "7011"]);
const FFO = /\b[a-z]{0,2}ffo\b|\bfunds (?:from|available for)\b|\b(?:cash|earnings) available for distribution\b|\b[fc]ad\b/i;
/** Anything that could be part of an address, also "2 loans @ 5%". */
const AT = /@|%40/;
const MOST_TABLES = 8, EXHIBITS = 3, FILINGS = 4;
/** Three years and a quarter, so that the oldest releases give the year before the twelve months that growth over three years starts from. */
const REACH = 1190;
/** The name of a row is shorter; what is longer is a note below the table, or a passage set as one. */
const LONGEST_NAME = 160, LONGEST_SENTENCE = 500;

/** What a release says in a text without tables. */
interface InText {
  /** Each kind's figure and the one of the year before, by the official earnings beside them. */
  pairs: Record<string, [now: number, before: number | null]>;
  /** The figures of each row and sentence about a kind, in their order, for what the pairs lack. */
  near: [kind: string, figures: number[]][];
}
export interface Told { symbol: string; end: string; url: string; /** Not filed as results. */ perhaps?: true; tables: Short[]; text?: InText }

const MONTH = "(?:january|february|march|april|may|june|july|august|september|october|november|december)", DAY = `${MONTH} \\d{1,2}(?:, ?20\\d\\d)?`;
const PERIOD = new RegExp([
  `(?:(?:three|six|nine|twelve|3|6|9|12)[- ]months?|(?:first|second|third|fourth)[- ]quarters?|quarters?|(?:fiscal |full )?years?)(?: periods?)?(?: end(?:ed|ing))?(?: (?:on )?${DAY}| (?:of )?(?:fiscal )?20\\d\\d)?(?:,? and (?:${DAY}|20\\d\\d))*`,
  `${DAY}(?:,? and (?:${DAY}|20\\d\\d))*`, "\\bq[1-4] ?20\\d\\d", "\\(?\\b(?:in|\\$) ?(?:thousands|millions|billions)\\b(?:,? except (?:for )?(?:per )?(?:share|unit)[a-z ]{0,30})?", "\\(000(?:'s|s)?",
].join("|"), "gi");

/** A table without sentences: what stands before it is cut down to the period and the unit, and notes go. */
export const barely = ({ before, rows }: Short): Short => ({
  before: (before.slice(-250).match(PERIOD) ?? []).join(" "),
  rows: rows.filter((row) => !row.some(([, , text]) => text.length > LONGEST_NAME || AT.test(text))),
});

/** The tables of a release with a row of FFO. Nothing with a name or number for the press. */
export const ffoTables = (html: string): Short[] =>
  readTables(html).filter((table: Table) => hasRow(table, FFO)).slice(0, MOST_TABLES).map((table) => barely(shortened(table)));

const AMOUNT = /\d{1,3}\.\d\d(?!\d|%)/g, MOST_NEAR = 16;
/** Each with a kind of FFO per share before its first figure. */
function near(text: string): InText["near"] {
  const rows = rowsOf(text).map(({ label, values }) => ({ label, values }));
  const sentences = text.split(/(?<=[a-z)\d]\.)\s+(?=[A-Z])/).filter((s) => s.length <= LONGEST_SENTENCE).map((s) => ({ label: s.split(AMOUNT)[0]!, values: [...s.matchAll(AMOUNT)].map(Number) }));
  const found = [...rows, ...sentences].flatMap(({ label, values }) => { const kind = values.length ? ffoKind(label, "", "") : null; return kind ? [JSON.stringify([kind, values.slice(0, 8)])] : []; });
  return [...new Set(found)].slice(0, MOST_NEAR).map((one) => JSON.parse(one) as InText["near"][number]);
}

/** Without any words but the kinds' names, as those would be parts of sentences. */
export function inText(html: string, official: Pair): InText | undefined {
  const text = textOf(html), found = near(text);
  const pairs = Object.fromEntries(Object.entries(ffoInText(text, official)).map(([kind, { now, before }]): [string, [number, number | null]] => [kind, [now, before]]));
  return found.length || Object.keys(pairs).length ? { pairs, near: found } : undefined;
}

/** Throws where what is to be published holds an address of any kind, without saying which. */
export function checkedLines(all: readonly Told[], contact: string): string {
  const text = all.map((one) => JSON.stringify(one)).join("\n") + "\n";
  if (AT.test(text) || (contact && text.includes(contact))) throw new Error("There is an address in it, so nothing is written");
  return text;
}

/** The filings of each quarter: those that announce results, also a second one with a correction, or else those that perhaps do. */
export function byQuarter(filings: readonly Filing[], ends: readonly string[]): [end: string, filings: Filing[]][] {
  return [...Map.groupBy(filings, (f) => quarterOf(f.filed, ends))].flatMap(([end, all]) => {
    const sure = all.filter((f) => !f.perhaps);
    return end ? [[end, (sure.length ? sure : all).slice(0, FILINGS)] as [string, Filing[]]] : [];
  });
}

/** The official earnings of the quarter and the year before. They show in a text without tables which figure is of when. */
export function officialOf(quarters: readonly Period[], end: string): Pair {
  const at = (back: number) => quarters.find((q) => Math.abs(daysBetween(q.end, end) - back) <= 11 && !q.epsEstimated)?.eps ?? null;
  return { now: at(0), before: at(364.5) };
}

/** The companies filed as real estate, with all quarters known of them. */
export function trusts(companies: string): Map<string, Period[]> {
  const rows = new DatabaseSync(companies, { readOnly: true }).prepare("SELECT symbol, data, older FROM companies WHERE data IS NOT NULL ORDER BY symbol").iterate();
  return new Map([...rows].flatMap(({ symbol, data, older }) => {
    const company = JSON.parse(String(data)) as Company;
    return KINDS.has(company.sic) ? [[String(symbol), allFigures(company, older ? JSON.parse(String(older)) as ShortFigures : null).quarters]] : [];
  }));
}

type Said = Pick<Told, "end" | "url" | "tables" | "text">;
/** What the exhibits of one filing say. */
export async function saidIn(cik: number, accn: string, end: string, official: Pair): Promise<Said[]> {
  const folder = `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}`, said: Said[] = [];
  for (const url of exhibits(await fetchText(`${folder}/${accn}-index.htm`), folder).slice(0, EXHIBITS)) {
    const html = await fetchText(url), tables = ffoTables(html), text = tables.length ? undefined : inText(html, official);
    if (tables.length || text) said.push({ end, url, tables, ...(text && { text }) });
  }
  return said;
}

export async function toldBy(symbol: string, quarters: readonly Period[]): Promise<Told[]> {
  const state = await filingState(symbol), told: Told[] = [];
  if (!state) return told;
  for (const [end, filings] of byQuarter(await announcements(state.cik, Date.now(), REACH), quarters.map((q) => q.end))) {
    for (const { accn, perhaps } of filings) told.push(...(await saidIn(state.cik, accn, end, officialOf(quarters, end))).map((said) => ({ symbol, ...said, ...(perhaps && { perhaps }) })));
  }
  return told;
}

async function main(companies: string, out: string) {
  if (!SEC_CONTACT) throw new Error("SEC doesn't give out releases without a contact address");
  const all = trusts(companies), failed = new Set<string>();
  const told = (await readEach([...all.keys()], (symbol) => toldBy(symbol, all.get(symbol)!), (symbol) => { failed.add(symbol); return []; })).flat();
  const count = (list: readonly Told[]) => new Set(list.map((one) => one.symbol)).size, quarters = new Set(told.map((t) => `${t.symbol} ${t.end}`)).size;
  console.log(`${all.size} companies; FFO in a table at ${count(told.filter((t) => t.tables.length))}, in a text at ${count(told.filter((t) => t.text))}; ${quarters} quarters in all; ${failed.size} failed`);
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
