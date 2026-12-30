// Shows what a changed formula does to every stock's ratings, from the stored data:
//   npm run ratings -- save before.json
//   (change src/shared/formulas.ts)
//   npm run ratings -- compare before.json [SYMBOL ...]
import { readFileSync, writeFileSync } from "node:fs";
import { allBars, storedDay } from "../src/server/bulk.ts";
import { blankChecksOf, listed } from "../src/server/company-shares.ts";
import { allCompanies } from "../src/server/companies.ts";
import { companyGrades } from "../src/server/company-grades.ts";
import { buildGroups, currentGroups } from "../src/server/groups.ts";
import { allSymbols } from "../src/server/symbols.ts";
import { history } from "../src/server/yahoo.ts";
import { combine, priceParts } from "../src/shared/combined.ts";
import { unsteadiness } from "../src/shared/measures.ts";
import { volumePressure } from "../src/shared/pressure.ts";
import { rankMetrics } from "../src/shared/ratings.ts";
import { strengthBuilder } from "../src/shared/strength.ts";
import { ratingChanges, type Saved } from "./rating-changes.ts";

async function allRatings(): Promise<{ day: string; ratings: Saved }> {
  const stocks = await allSymbols(), symbols = stocks.map((s) => s.symbol);
  const day = await storedDay(symbols);
  if (!day) throw new Error("No stored prices. Start the app first, or set DATA_DIR.");
  const index = (await history("^GSPC")).bars.filter((b) => b.time <= day);
  // As of the prices' day, so that running it later changes nothing.
  const stored = [...allCompanies(symbols)];
  const companies = companyGrades(stored, day, undefined, blankChecksOf(stocks, new Map(stored.map((c) => [c.symbol, c]))));
  const steady = rankMetrics(stored.map(({ symbol, quarters }) => {
    const strays = unsteadiness(quarters);
    return { symbol, steadiness: strays === null ? null : -strays };
  }), ["steadiness"]);
  const pressure = new Map<string, number | null>();
  const strength = strengthBuilder(index, await listed(stored)), others = priceParts();
  for (const [symbol, bars] of allBars(symbols)) {
    pressure.set(symbol, volumePressure(bars)?.score ?? null);
    strength.add(symbol, bars);
    others.add(symbol, bars);
  }
  const prices = strength.finish();
  if (!prices) throw new Error("No S&P 500 prices to compare with.");
  await buildGroups(symbols, index);
  const { combined, industry } = combine(currentGroups(), prices, companies, others.parts);
  const ratings = Object.fromEntries([...pressure].map(([symbol, score]) => [symbol, {
    combined: combined[symbol] ?? null,
    earnings: companies.ranks[symbol]?.earnings ?? null,
    "business, A is 5": companies.ranks[symbol]?.business ? 1 + "EDCBA".indexOf(companies.ranks[symbol].business) : null,
    steadiness: steady.get(symbol)?.steadiness ?? null,
    ...(prices.ratings[symbol] ?? { months3: null, months6: null, months12: null }),
    industry: industry[symbol] ?? null,
    pressure: score,
  }]));
  console.log(`Rated against ${prices.ranked} companies' shares.`);
  return { day, ratings };
}

const short = (x: number | null | undefined) => (x == null ? "none" : String(+x.toFixed(2)));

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
