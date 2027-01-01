// Puts the fourth quarters that the companies' own results releases give in the place of those that were only worked out,
// in the figures that are stored. It reads what is kept of the releases already read, and asks nobody.
import { onShares, stored, type Kept } from "./adjusted.ts";
import { db } from "./db.ts";
import { statementsIn } from "./release-statements.ts";
import { isInText } from "./release-apart.ts";
import { sinceSplit } from "./releases.ts";
import { isWorkedOut, sumsWith, takenFrom, withTaken, type Given } from "../shared/fourth-quarters.ts";
import type { Table } from "../shared/html-tables.ts";
import { basisOf } from "../shared/later-splits.ts";
import { allFigures, changed, type ShortFigures } from "../shared/older-figures.ts";
import { daysBetween } from "../shared/periods.ts";
import { yearBeside } from "../shared/release-year.ts";
import { NEAR } from "../shared/shown-eps.ts";
import type { Company, Split } from "../shared/types.ts";

const YEAR = 364.5;

/**
 * What the releases say of each quarter that was only worked out: first the one of a year later, which may have it
 * corrected, as with filed reports, then its own. `tables` gives what is kept of a filing.
 */
export function givenBy(said: Kept["said"], { quarters, years }: Pick<Company, "quarters" | "years">, splits: readonly Split[], tables: (filing: string) => Table[]): Given[] {
  // Where the adjusted figure is from the text, the official one beside it is the one we had, and not the release's.
  const releases = Object.entries(said).flatMap(([key, one]) => (key.endsWith(" 3") && !isInText(one) ? [one] : []));
  const filed = (end: string, back = 0) => years.find((y) => Math.abs(daysBetween(y.end, end) - back) <= NEAR)?.eps ?? null;
  return quarters.filter(isWorkedOut).flatMap(({ end }) => ([["before", -YEAR], ["now", 0]] as const).flatMap(([side, back]): Given[] => {
    const one = releases.find((r) => r.official[side] !== null && Math.abs(daysBetween(r.end, end) - back) <= NEAR), eps = one?.official[side];
    if (eps == null || !one?.filing) return [];
    const year = yearBeside(tables(one.filing), { end: one.end, eps, side }, { now: filed(one.end), before: filed(one.end, YEAR) }, sinceSplit(splits, one.filed));
    return [{ end, eps, year }];
  }));
}

/** A company with the quarters that its releases give, those from before its own nine too; null where that changes nothing. */
export function withGiven(company: Company, older: ShortFigures | null, given: (all: Pick<Company, "quarters" | "years">) => Given[]) {
  const { quarters, years } = allFigures(company, older), taken = takenFrom(given({ quarters, years }), quarters, years);
  if (!taken.size) return null;
  const put = withTaken(quarters, taken), first = put.length - company.quarters.length;
  const sums = (of: Company["trailing"]) => of && { ...of, eps: sumsWith(of.eps, quarters, put, years) };
  const { trailing, trailing5 } = company, found: Company = { ...company, quarters: put.slice(first), ...(trailing && { trailing: sums(trailing) }), ...(trailing5 && { trailing5: sums(trailing5) }) };
  return { company: found, older: older && changed(older, ({ years }) => ({ quarters: put.slice(0, first), years })), taken: quarters.flatMap(({ end, eps }) => (taken.has(end) ? [{ end, was: eps!, is: taken.get(end)! }] : [])) };
}

const NAMED = 40;

/** Of all stored companies, as one change: after an error everything is as before, and the build goes on. */
export function putGivenQuarters(say: (line: string) => void = console.log): void {
  const find = db.prepare("SELECT data, older, filed FROM companies WHERE symbol = ? AND data IS NOT NULL"), save = db.prepare("UPDATE companies SET data = ?, older = ? WHERE symbol = ?");
  const moved: string[] = [];
  let taken = 0;
  db.exec("SAVEPOINT given");
  try {
    for (const [symbol, kept] of stored()) {
      const row = find.get(symbol);
      if (!row) continue;
      const splits = basisOf(String(row.filed))?.splits ?? [], { said } = onShares(kept, splits);
      const found = withGiven(JSON.parse(String(row.data)) as Company, row.older ? (JSON.parse(String(row.older)) as ShortFigures) : null,
        (all) => givenBy(said, all, splits, (filing) => statementsIn(filing.slice(0, filing.lastIndexOf("/")))));
      if (!found) continue;
      save.run(JSON.stringify(found.company), found.older && JSON.stringify(found.older), symbol);
      taken += found.taken.length;
      moved.push(...found.taken.filter(({ was, is }) => Math.abs(was - is) >= 0.005).map(({ end, was, is }) => `${symbol} ${end} ${was} > ${is}`));
    }
    db.exec("RELEASE given");
    say(`Fourth quarters taken from the companies' releases: ${taken}, ${moved.length} of them another figure than the one worked out${moved.length ? ` (${moved.slice(0, NAMED).join("; ")}${moved.length > NAMED ? "; …" : ""})` : ""}`);
  } catch {
    db.exec("ROLLBACK TO given; RELEASE given");
    // The log is public, and an error's text may hold anything.
    say("The fourth quarters from the companies' releases stopped on an error. All stay as they were worked out.");
  }
}
