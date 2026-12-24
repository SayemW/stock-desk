// Everything the comparison needs of our side, from the stored data and as of its last day.
import { allBars, storedDay } from "../../src/server/bulk.ts";
import { listed } from "../../src/server/company-shares.ts";
import { allCompanies } from "../../src/server/companies.ts";
import { currentGroups } from "../../src/server/groups.ts";
import { ownRanks, rank } from "../../src/server/refresh.ts";
import { allSymbols } from "../../src/server/symbols.ts";
import { history } from "../../src/server/yahoo.ts";
import { priceParts } from "../../src/shared/combined.ts";
import { RANKED, STRENGTH, type Components } from "../../src/shared/formulas.ts";
import { changesOver, isGrown, onDays, ranksOn } from "../../src/shared/strength.ts";
import type { Bar } from "../../src/shared/types.ts";
import { tradingOf, type Trading } from "./buying.ts";

export const PERIODS = ["months3", "months6", "months12"] as const;
export type Period = (typeof PERIODS)[number];
export type Parts = Pick<Components, "buying" | "offHigh">;

/** A stock's changes over every period's sessions, for rating it under other rules. */
export interface Young { symbol: string; days: number; ranked: boolean; changes: Record<Period, number[]> }

export async function ourSide() {
  const infos = await allSymbols(), symbols = infos.map((s) => s.symbol), day = await storedDay(symbols);
  if (!day) throw new Error("No stored prices. Set DATA_DIR to the folder with the comparison data.");
  const index = (await history("^GSPC")).bars.filter((b) => b.time <= day);
  if (index.at(-1)?.time !== day) throw new Error(`The stored S&P 500 ends before ${day}, the day of the stocks' prices.`);
  await rank();
  const rankings = ownRanks();
  if (!rankings) throw new Error("The stored prices can't be ranked.");
  const companies = new Map([...allCompanies(symbols)].map((c) => [c.symbol, c]));
  const calendar = index.slice(-(RANKED.sessions + 253)).map((b) => b.time), last = calendar.length - 1;
  const days = new Map(calendar.map((time, i) => [time, i])), { companies: ranked, outstanding } = await listed(companies.values());
  const parts = priceParts(), firstDays = new Map<string, string>(), trading = new Map<string, Trading>(), young: Young[] = [];
  const add = (symbol: string, bars: readonly Bar[]) => {
    parts.add(symbol, bars);
    if (bars[0]) firstDays.set(symbol, bars[0].time);
    const recent = tradingOf(bars);
    if (recent) trading.set(symbol, recent);
    const own = onDays(bars, days);
    if (!own) return;
    const changes = Object.fromEntries(PERIODS.map((p) => [p, changesOver(own, last, STRENGTH[p])])) as Young["changes"];
    young.push({ symbol, days: last - own.first, ranked: ranked.has(symbol) && isGrown(own, last) && ranksOn(own, last, outstanding.get(symbol)), changes });
  };
  for (const [symbol, bars] of allBars(symbols)) add(symbol, bars);
  const { prices, grades } = rankings;
  return { day, infos, companies, firstDays, trading, young, groups: currentGroups(), strength: prices.ratings, ranks: grades.ranks, overall: grades.strength!.combined, parts: parts.parts as ReadonlyMap<string, Parts> };
}
export type Ours = Awaited<ReturnType<typeof ourSide>>;
