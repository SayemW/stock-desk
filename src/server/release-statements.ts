// While a release is open for its adjusted earnings, its tables of sales and profit are kept too, as SEC has
// them. A company's newest quarter can then be read from them without asking SEC a second time.
import { gunzipSync, gzipSync } from "node:zlib";
import { db } from "./db.ts";
import { fullTables, statementsOf, type Short } from "../shared/release-statement.ts";

db.exec("CREATE TABLE IF NOT EXISTS release_statements (url TEXT PRIMARY KEY, tables BLOB NOT NULL) WITHOUT ROWID");

/** Filed this year or the last one, which the number of a filing says: older quarters are in SEC's data by now. */
function isRecent(url: string, now: Date): boolean {
  const filed = /\/\d{10}(\d\d)\d{6}\/[^/]+$/.exec(url)?.[1];
  return filed !== undefined && now.getUTCFullYear() % 100 - Number(filed) <= 1 && !url.endsWith("-index.htm");
}

/** `text`, which fetches a page of a filing, and puts by the tables of each exhibit. The reading goes on if that fails. */
export const keepingStatements = (text: (url: string) => Promise<string>, now = () => new Date()) => async (url: string): Promise<string> => {
  const html = await text(url);
  if (!isRecent(url, now())) return html;
  try {
    const found = statementsOf(html);
    if (found.length) db.prepare("INSERT OR REPLACE INTO release_statements VALUES (?, ?)").run(url, gzipSync(JSON.stringify(found)));
  } catch {
    // The log is public, and an error's text may hold anything.
    console.error("The tables of a release weren't kept.");
  }
  return html;
};

/** The tables kept of one filing, by its folder at SEC. */
export const statementsIn = (folder: string) =>
  db.prepare("SELECT tables FROM release_statements WHERE url >= ? AND url < ? ORDER BY url").all(`${folder}/`, `${folder}0`)
    .flatMap(({ tables }) => fullTables(JSON.parse(gunzipSync(tables as Uint8Array).toString()) as Short[]));
