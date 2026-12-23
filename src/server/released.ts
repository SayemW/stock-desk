// The newest quarter of companies whose results are out, but not yet in SEC's data: from their own releases,
// by what was kept when those were read. Nobody is asked for anything here.
import { quartersSaid } from "./adjusted.ts";
import { filedCompany, keepReleased, olderFigures } from "./companies.ts";
import { trailing } from "./financials.ts";
import { statementsIn } from "./release-statements.ts";
import { allFigures } from "../shared/older-figures.ts";
import { figuresIn } from "../shared/release-figures.ts";
import { checkedBy, quarterFrom, withReleased, type Released } from "../shared/release-quarter.ts";
import type { Pair } from "../shared/release-eps.ts";

/** What the reader of adjusted earnings has kept of a quarter. */
interface Said { end: string; official: Pair; filing: string | null; filed: string }

export function releasedOf(symbol: string, said: readonly Said[]): Released | null {
  const company = filedCompany(symbol), newest = said.filter((s) => s.filing).toSorted((a, b) => a.end.localeCompare(b.end)).at(-1);
  const by = company && newest && checkedBy(company.quarters, newest.end);
  if (!by) return null;
  const { filing, filed, official } = newest;
  const quarter = quarterFrom(figuresIn(statementsIn(filing!.slice(0, filing!.lastIndexOf("/"))), { ...by.known, official }), by, filed);
  if (!quarter) return null;
  const { quarters } = withReleased({ quarters: allFigures(company, olderFigures(symbol)).quarters }, { filed, quarter });
  // Where the quarters kept don't go back far enough, the growth up to the quarter before stays.
  const over = (key: "trailing" | "trailing5", spans?: number[]) => {
    const now = (of: "eps" | "sales") => trailing(quarters, of, spans) ?? company[key]?.[of] ?? null;
    return { eps: now("eps"), sales: now("sales") };
  };
  return { filed, quarter, trailing: over("trailing"), trailing5: over("trailing5", [5]) };
}

/** Looks through all companies anew, and says how many have such a quarter. */
export function takeReleased(): number {
  const found = new Map([...quartersSaid()].flatMap(([symbol, said]) => {
    const released = releasedOf(symbol, said);
    return released ? [[symbol, released] as const] : [];
  }));
  keepReleased(found);
  return found.size;
}
