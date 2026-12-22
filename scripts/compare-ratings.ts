// Shows what a changed formula does to every stock's ratings, from the stored data:
//   npm run ratings -- save before.json
//   (change src/shared/formulas.ts)
//   npm run ratings -- compare before.json [SYMBOL ...]
import { readFileSync, writeFileSync } from "node:fs";
import { allBars, storedDay } from "../src/server/bulk.ts";
import { companyShares } from "../src/server/company-shares.ts";
import { allCompanies } from "../src/server/companies.ts";
import { buildGroups, currentGroups } from "../src/server/groups.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { history } from "../src/server/yahoo.ts";
import { combine } from "../src/shared/combined.ts";
import { companyRatings } from "../src/shared/company-ratings.ts";
import { businessScore } from "../src/shared/formulas.ts";
import { unsteadiness } from "../src/shared/measures.ts";
import { volumePressure } from "../src/shared/pressure.ts";
import { rankMetrics } from "../src/shared/ratings.ts";
import { ratingReport } from "../src/shared/strength.ts";
import { ratingChanges, type Saved } from "./rating-changes.ts";

async function allRatings(): Promise<{ day: string; ratings: Saved }> {
  const symbols = (await allSymbols()).map((s) => s.symbol);
  const day = storedDay(symbols);
  if (!day) throw new Error("No stored prices. Start the app first, or set DATA_DIR.");
  const index = (await history("^GSPC")).bars.filter((b) => b.time <= day);
  // As of the prices' day, so that running it later changes nothing.
  const stored = [...allCompanies(symbols)];
  const companies = companyRatings(stored, day);
  const others = rankMetrics(stored.map(({ symbol, quarters }) => {
    const { sales, margin, roe } = companies.ranks[symbol]!;
    const strays = unsteadiness(quarters);
    return { symbol, business: businessScore([sales, margin, roe]), steadiness: strays === null ? null : -strays };
  }), ["business", "steadiness"]);
  const pressure = new Map<string, number | null>();
  function* bars() {
    for (const [symbol, list] of allBars(symbols)) {
      pressure.set(symbol, volumePressure(list)?.percent ?? null);
      yield [symbol, list] as [string, typeof list];
    }
  }
  const prices = ratingReport(bars(), index, await companyShares());
  if (!prices) throw new Error("No S&P 500 prices to compare with.");
  await buildGroups(symbols, index);
  const { combined, industry } = combine(currentGroups(), prices, companies);
  const ratings = Object.fromEntries([...pressure].map(([symbol, percent]) => [symbol, {
    combined: combined[symbol] ?? null,
    ...(companies.ranks[symbol] ?? { earnings: null, sales: null, margin: null, roe: null }),
    ...(others.get(symbol) ?? { business: null, steadiness: null }),
    ...(prices.ratings[symbol] ?? { months3: null, months6: null, months12: null }),
    industry: industry[symbol] ?? null,
    "pressure, percent": percent,
  }]));
  console.log(`Rated against ${prices.ranked} companies' shares.`);
  return { day, ratings };
}

const short = (x: number | null | undefined) => (x == null ? "none" : String(+x.toFixed(1)));

function print(before: Saved, after: Saved, symbols: string[]) {
  for (const c of ratingChanges(before, after)) {
    console.log(`${c.rating}: ${c.moved} of ${c.both} moved, by ${c.mean.toFixed(2)} on average; ${c.gained} newly rated, ${c.lost} no longer`);
    if (c.moved) console.log(`  most: ${c.biggest.map((b) => `${b.symbol} ${short(b.from)} → ${short(b.to)}`).join(", ")}`);
  }
  for (const symbol of symbols) {
    const now = after[symbol];
    console.log(now ? `${symbol}: ${Object.keys(now).map((k) => `${k} ${short(before[symbol]?.[k])} → ${short(now[k])}`).join(", ")}` : `${symbol}: no stored prices`);
  }
}

const [what, file, ...named] = process.argv.slice(2);
if (!file || (what !== "save" && what !== "compare")) {
  console.error("Use: npm run ratings -- save FILE, then npm run ratings -- compare FILE [SYMBOL ...]");
  process.exit(1);
}
// Read first: a mistyped name shouldn't cost the whole run.
const saved = what === "compare" ? (JSON.parse(readFileSync(file, "utf8")) as { day: string; ratings: Saved }) : null;
const { day, ratings } = await allRatings();
if (saved) {
  if (saved.day !== day) console.log(`Not only the formulas differ: the saved prices are of ${saved.day}, these of ${day}.`);
  print(saved.ratings, ratings, named.map((s) => s.toUpperCase()));
} else {
  writeFileSync(file, JSON.stringify({ day, ratings }));
  console.log(`Saved the ratings of ${Object.keys(ratings).length} stocks as of ${day}.`);
}
