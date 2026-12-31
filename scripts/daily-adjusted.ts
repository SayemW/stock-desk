// The adjusted earnings in the daily build: only companies that have filed something new are read, and
// those that no run has come to yet, for as long as there is time. It never stops the build.
import { existsSync } from "node:fs";
import { bringUpToDate } from "../src/server/adjusted.ts";
import { inFinance } from "../src/server/companies.ts";
import { db } from "../src/server/db.ts";
import { carryOn, counts, toRead, type Outcome } from "./releases-carry-on.ts";
import { noteFailed, standing, takeOver } from "./releases-store.ts";

/** On a busy day some 500 companies report, and a better reader reads many once more. What is left is read the next day. */
const MINUTES = 90;

const latestOf = (symbol: string) => db.prepare("SELECT latest FROM adjusted WHERE symbol = ?").get(symbol)?.latest;

interface Settings { from?: string; read?(symbol: string): Promise<Outcome>; minutes?: number; say?(line: string): void }

/** `from`: the store of the long run over all companies, whose readings are taken over. */
export async function readNewReleases(symbols: readonly string[], { from = process.env.READ_BEFORE, read = bringUpToDate, minutes = MINUTES, say = console.log }: Settings = {}): Promise<void> {
  try {
    if (from && existsSync(from)) say(`Adjusted earnings taken over from the long run: ${takeOver(from)} companies`);
    const before = standing(), finance = inFinance(), unread = toRead([...symbols.filter((s) => finance.has(s)), ...symbols.filter((s) => !finance.has(s))], before), rest = new Set(unread);
    let anew = 0, failed = 0;
    const end = await carryOn({
      // First those that are known: without a new report they take no time, and one with a new report is what matters.
      // Then banks, funds and lenders, whose own names for their earnings the ninth reader knows.
      symbols: [...symbols.filter((s) => !rest.has(s)), ...unread], until: Date.now() + minutes * 60_000, say: () => undefined,
      read: async (symbol) => {
        const latest = latestOf(symbol), outcome = await read(symbol);
        if (latestOf(symbol) !== latest) anew++;
        return outcome;
      },
      failed: (symbol) => { failed++; noteFailed(symbol); },
    });
    say(`Adjusted earnings, ended as ${end}: ${anew} with something new, ${failed} failed`);
    say(`Adjusted earnings of ${counts(symbols, standing())}`);
  } catch {
    // The log is public, and an error's text may hold anything.
    say("The adjusted earnings stopped on an error of their own. The build goes on without today's.");
  }
}
