// Compares every rating with another source's, from a file on this computer. It sends nothing anywhere:
//   DATA_DIR=/path/to/data npm run reference -- reference.csv [--as "Its column=earnings" ...]
// It works on a copy of the data, which it deletes at the end.
// The file has a column for the symbol and any of the ratings. The answer is written to reference-result.txt.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { parseArgs } from "node:util";
import type { NumberRating, Reference } from "./reference/file.ts";
import type { Ours } from "./reference/ours.ts";

const RESULT = "reference-result.txt";
// Before anything else is loaded: with the file read, no part of the app can ask a server anything.
globalThis.fetch = () => Promise.reject(new Error("This script works without the network."));

const { values, positionals: [path] } = parseArgs({ allowPositionals: true, options: { as: { type: "string", multiple: true, default: [] } } });
if (!path) {
  console.error('Use: npm run reference -- FILE.csv [--as "Its column=earnings" ...]');
  process.exit(1);
}
const { readReference, NUMBERS } = await import("./reference/file.ts");
const told = Object.fromEntries(values.as.map((text) => [text.slice(0, text.lastIndexOf("=")), text.slice(text.lastIndexOf("=") + 1)]));
const { reference, notes, unused } = readReference(readFileSync(path, "utf8"), path, told);
console.log([...notes, ...(unused.length ? [`Not used: ${unused.join(", ")}`] : []), "Working out our ratings..."].join("\n"));

const stored = join(process.env.DATA_DIR ?? "data", "stock-desk.sqlite");
if (!existsSync(stored)) throw new Error(`No ${stored}. Set DATA_DIR to the folder with the data to compare.`);
const copy = mkdtempSync(join(tmpdir(), "stock-desk-reference-"));
process.on("exit", () => rmSync(copy, { recursive: true, force: true }));
const original = new DatabaseSync(stored, { readOnly: true });
// Not `backup`, which never ends on files that may only be read.
original.prepare("VACUUM INTO ?").run(join(copy, "stock-desk.sqlite"));
original.close();
process.env.DATA_DIR = copy;
// What is stored is ranked however old it is.
process.env.BULK = "0";

const { ourSide } = await import("./reference/ours.ts");
const { GAP_HEAD, gapCells, pairs, table } = await import("./reference/text.ts");
const { buyingReport } = await import("./reference/buying.ts");
const { overallReport, unratedReport, youngReport } = await import("./reference/others.ts");
const { earningsReport } = await import("./reference/earnings.ts");
const { industryReport } = await import("./reference/industry.ts");

function numbersOf(ours: Ours, name: NumberRating): Map<string, number | null> {
  if (name === "overall") return new Map(Object.entries(ours.overall));
  if (name === "earnings") return new Map(Object.entries(ours.ranks).map(([symbol, rank]) => [symbol, rank.earnings]));
  return new Map(Object.entries(ours.strength).map(([symbol, rating]) => [symbol, rating[name]]));
}

function allRatings(ours: Ours, theirs: Reference): string[] {
  const letters = new Map(Object.entries(ours.ranks).map(([symbol, { business }]) => [symbol, business && 1 + "EDCBA".indexOf(business)]));
  const business = new Map([...theirs.business].map(([symbol, letter]) => [symbol, 1 + "EDCBA".indexOf(letter)]));
  return [table([["", ...GAP_HEAD], ...NUMBERS.map((name) => [name, ...gapCells(pairs(numbersOf(ours, name), theirs[name]))]), ["business, in letters", ...gapCells(pairs(letters as Map<string, number | null>, business))]])];
}

const ours = await ourSide();
const parts: [title: string, needed: boolean, report: () => string[]][] = [
  ["ALL RATINGS", true, () => allRatings(ours, reference)],
  ["1. BUYING AND SELLING", reference.buying.size > 0, () => buyingReport(ours.trading, reference.buying)],
  ["2. OVERALL", reference.overall.size > 0, () => overallReport(ours, reference)],
  ["3. YOUNG STOCKS", reference.months12.size + reference.months6.size + reference.months3.size > 0, () => youngReport(ours, reference)],
  ["4. EARNINGS AFTER A LOSS", reference.earnings.size > 0, () => earningsReport(ours, reference.earnings)],
  ["5. INDUSTRY LETTER", reference.industry.size > 0, () => industryReport(ours, reference.industry)],
  ["6. RATED THERE, NOT HERE", reference.earnings.size > 0, () => unratedReport(ours, reference.earnings)],
];
const intro = `Our ratings against the reference, at the close of ${ours.day}.
Of the reference this holds counts, averages and the ratings of the stocks named under "Furthest off";
the lists in part 6 name stocks that it rates. Look it through before passing it on.
Rules are chosen on half 1 of the stocks (marked *) and judged on half 2. Gaps are in points, or in steps between letters.

${notes.join("\n")}`;
writeFileSync(RESULT, [intro, ...parts.map(([title, needed, report]) => `==== ${title} ====\n\n${needed ? report().join("\n\n") : "The file has no column for this."}`)].join("\n\n\n") + "\n");
console.log(`Written to ${RESULT}. Nothing was sent anywhere.`);
process.exit(0);
