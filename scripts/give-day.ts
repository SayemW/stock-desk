// Gives the kept history a day that Yahoo has lost, out of the app's own data on this computer:
//   node scripts/give-day.ts DATA_FOLDER DAY            for example 2026-12-22
// For the person whose account at the host it is. Before it, in the folder `host`: npm ci --ignore-scripts, then
// npx wrangler login; and right after it npx wrangler logout, as that sign-in may do more in the account than this.
// Where that sign-in reaches more than one account the tool doesn't know which, and stops without having sent anything: then the
// account's number has to stand before the command, as CLOUDFLARE_ACCOUNT_ID=... It belongs on that computer alone.
// It opens the data read-only, says only counts, and sends nothing without a yes. The prices go to the kept history alone.
import { existsSync } from "node:fs";
import { join } from "node:path";
import { createInterface } from "node:readline/promises";
import { DatabaseSync } from "node:sqlite";
import { takeOut, type Stored } from "./given-days.ts";
import { atHost } from "./history-store.ts";
import { closedAt } from "../src/shared/calendar.ts";
import { CORRECTIONS } from "../src/shared/corrections.ts";
import type { Bar } from "../src/shared/types.ts";

/** Minutes after the close by which late trades are in the day's bar, and some more. */
const FINAL = 75;

/** Every stock of the store, one at a time. */
export function* storedIn(file: string, day: string): Generator<Stored> {
  const db = new DatabaseSync(file, { readOnly: true }), final = closedAt(day) + FINAL * 60_000;
  try {
    const hasFound = db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'found_splits'").get();
    const ours = new Set([...CORRECTIONS.map((c) => c.symbol), ...(hasFound ? db.prepare("SELECT symbol FROM found_splits").all().map((r) => String(r.symbol)) : [])]);
    for (const { symbol, bars, fetched_at: at } of db.prepare("SELECT symbol, bars, fetched_at FROM prices WHERE bars IS NOT NULL ORDER BY symbol").iterate()) {
      yield { symbol: String(symbol), bars: JSON.parse(String(bars)) as Bar[], isOurs: ours.has(String(symbol)), isLate: Number(at) >= final };
    }
  } finally {
    db.close();
  }
}

if (import.meta.main) {
  const [folder, day = ""] = process.argv.slice(2), file = join(folder ?? "", "stock-desk.sqlite");
  if (!folder || !/^\d{4}-\d\d-\d\d$/.test(day)) throw new Error("Say where the app's data is and which day, as in 2026-12-22");
  if (!existsSync(file)) throw new Error("The app's data isn't in that folder");
  const { given, left } = takeOut(day, storedIn(file, day));
  console.log(`${day}: ${Object.keys(given.stocks).length} stocks with prices and volume. Left out: ${[...left].map(([why, count]) => `${count} ${why}`).join(", ") || "none"}`);
  const asking = createInterface({ input: process.stdin, output: process.stdout });
  const answer = await asking.question("Send them to the kept history in your account? Type yes: ");
  asking.close();
  if (answer.trim().toLowerCase() !== "yes") console.log("Nothing was sent.");
  else {
    await atHost.give(given, new Date().toISOString().slice(0, 16));
    console.log("Sent. Now sign out: npx wrangler logout, in the folder host.");
  }
}
