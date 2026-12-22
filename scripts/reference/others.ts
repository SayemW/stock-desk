// Questions 2, 3 and 6: the overall rating, young stocks, and what is rated there but not here.
import { COMBINED_WEIGHTS, combinedScore, countBelow, groupLetter, ratingAmong, STRENGTH, type Components } from "../../src/shared/formulas.ts";
import { earningsGrowth } from "../../src/shared/earnings-rating.ts";
import { isBlankCheck, isCompanyShare } from "../../src/shared/company-shares.ts";
import { gradeScores } from "../../src/shared/ratings.ts";
import type { Company, SymbolInfo } from "../../src/shared/types.ts";
import type { Reference } from "./file.ts";
import { PERIODS, type Ours, type Period, type Young } from "./ours.ts";
import { fitWeights, overallWith } from "./overall-weights.ts";
import { furthest, GAP_HEAD, gapCells, isFitted, pairs, table, variants } from "./text.ts";

// ---- Overall ----

type Rows = ReadonlyMap<string, Components>;
const OPTIONAL = ["buying", "quality", "industry"] as const;

/** `missing` is where a stock without a letter or a group stands on it. */
export function overallOf(rows: Rows, missing = 0.5): Map<string, number> {
  const score = (parts: Components) => OPTIONAL.reduce((sum, part) => sum + (parts[part] === null ? COMBINED_WEIGHTS[part] * (missing - 0.5) : 0), combinedScore(parts));
  return gradeScores(new Map([...rows].map(([symbol, parts]) => [symbol, score(parts)])), ratingAmong);
}

function ourRows({ ranks, strength, parts, groups }: Ours): Map<string, Components> {
  const groupOf = new Map(groups.flatMap((g) => g.members.map((m) => [m.symbol, g] as const)));
  return new Map(Object.entries(ranks).flatMap(([symbol, { earnings, business }]) => {
    const months12 = strength[symbol]?.months12 ?? null, own = parts.get(symbol);
    return months12 === null || earnings === null || !own ? [] : [[symbol, { strength: months12, earnings, quality: business, industry: groupOf.get(symbol) ?? null, ...own }] as const];
  }));
}

const RANKS = 1000;
/** The middle rank among those that have a letter: the reference gives no more than the letter. */
const rankWith = new Map([...Map.groupBy(Array.from({ length: RANKS }, (_, i) => i + 1), (rank) => groupLetter(rank, RANKS))].map(([letter, ranks]) => [letter, ranks[ranks.length >> 1]!]));

/** The reference's own value for each part it has; null where it lacks that one for a stock. */
function theirParts(theirs: Reference): Record<string, (symbol: string) => Partial<Components> | null> {
  const from = <T>(map: ReadonlyMap<string, T>, make: (value: T) => Partial<Components>) => (symbol: string) => (map.has(symbol) ? make(map.get(symbol)!) : null);
  const every = {
    "12-month strength": [theirs.months12, from(theirs.months12, (strength) => ({ strength }))],
    earnings: [theirs.earnings, from(theirs.earnings, (earnings) => ({ earnings }))],
    "business letter": [theirs.business, from(theirs.business, (quality) => ({ quality }))],
    "industry letter": [theirs.industry, from(theirs.industry, (letter) => ({ industry: { rank: rankWith.get(letter) ?? RANKS, of: RANKS } }))],
    "buying letter": [theirs.buying, from(theirs.buying, (buying) => ({ buying }))],
  } as const;
  return Object.fromEntries(Object.entries(every).filter(([, [map]]) => map.size).map(([name, [, part]]) => [name, part]));
}

/** Whether other weights would come closer, on the reference's own parts so that no error of ours is fitted. */
function weightsReport(rows: Rows, theirs: ReadonlyMap<string, number>): string[] {
  const fitted = fitWeights(rows, theirs, isFitted), names = Object.keys(fitted) as (keyof typeof fitted)[];
  return [
    "Weights that come closest with all their parts, strength staying at 1:",
    table([["", ...names], ["now", ...names.map((name) => String(COMBINED_WEIGHTS[name]))], ["fitted on half 1", ...names.map((name) => String(fitted[name]))]]),
    variants([["weights as now", overallOf(rows)], ["weights as fitted", overallWith(rows, fitted)]], theirs),
  ];
}

export function overallReport(ours: Ours, theirs: Reference): string[] {
  const rows = ourRows(ours), given = theirParts(theirs), names = Object.keys(given);
  // Only stocks that have every part the file has a column for, so that each line below is about the same ones.
  const complete = new Map([...rows].filter(([symbol]) => theirs.overall.has(symbol) && names.every((name) => given[name]!(symbol))));
  const using = (parts: readonly string[]) => overallOf(new Map([...complete].map(([symbol, own]) => [symbol, Object.assign({}, own, ...parts.map((name) => given[name]!(symbol)))])));
  const line = (name: string, found: ReadonlyMap<string, number>) => [name, ...gapCells(pairs(found, theirs.overall))];
  const withTheirs = new Map([...complete].map(([symbol, parts]) => [symbol, Object.assign({}, parts, ...names.map((name) => given[name]!(symbol))) as Components]));
  const own = overallOf(withTheirs), days = new Map(ours.young.map((s) => [s.symbol, s.days]));
  const tried = [0.5, 0.25, 0].map((missing) => [`missing at ${missing}${missing === 0.5 ? " (now)" : ""}`, overallOf(rows, missing)] as const);
  const lacks = (symbol: string) => OPTIONAL.some((part) => rows.get(symbol)?.[part] === null);
  const ages: [string, (d: number) => boolean][] = [["under 65 days", (d) => d < 65], ["65 to 251 days", (d) => d >= 65 && d < 252], ["252 days or more", (d) => d >= 252]];
  const aged = (test: (d: number) => boolean) => (symbol: string) => test(days.get(symbol) ?? 0);
  return [
    `Our formula with the reference's own parts (${names.join(", ")}; the rest is ours), among the ${complete.size} stocks that have them all.\nThey are ranked among themselves here, so a small lean says nothing:`,
    complete.size < 2 ? "Too few stocks." : table([["", ...GAP_HEAD], line("all their parts", own), line("all our parts", using([])),
      ...names.map((name) => line(`ours, but their ${name}`, using([name]))), ...names.map((name) => line(`theirs, but our ${name}`, using(names.filter((n) => n !== name))))]),
    `With all their parts. ${furthest(pairs(own, theirs.overall))}`,
    ...(complete.size < 200 ? [] : weightsReport(withTheirs, theirs.overall)),
    "Where a stock without a letter or a group stands. All rated stocks:", variants(tried, theirs.overall),
    "Only the stocks that lack one:", variants(tried, theirs.overall, lacks),
    ...ages.flatMap(([name, test]) => [`Traded for ${name}, both halves:`, table([["", ...GAP_HEAD], ...tried.map(([rule, found]) => [rule, ...gapCells(pairs(found, theirs.overall, aged(test)))])])]),
    furthest(pairs(new Map(tried[0]![1]), theirs.overall)),
  ];
}

// ---- Young stocks ----

const YOUNG = { "as now": () => 1, "middle for a period it lacks": () => 0, "partly, by the days it has": (had: number) => had } as const;
export type YoungRule = keyof typeof YOUNG;

/** The strength over a period, where one that starts before a stock's first day is counted as the rule says. */
export function strengthUnder(rule: YoungRule, stocks: readonly Young[], period: Period): Map<string, number> {
  const ranked = stocks.filter((s) => s.ranked), sums = new Map(stocks.map((s) => [s.symbol, 0]));
  STRENGTH[period].forEach(([sessions, weight], i) => {
    const sorted = Float64Array.from(ranked, (s) => s.changes[period][i]!).sort();
    for (const s of stocks) {
      const place = countBelow(sorted, s.changes[period][i]!), had = Math.min(1, s.days / sessions), own = had === 1 ? 1 : YOUNG[rule](had);
      sums.set(s.symbol, sums.get(s.symbol)! + weight * (own * place + (1 - own) * (ranked.length / 2)));
    }
  });
  const sorted = Float64Array.from(ranked, (s) => sums.get(s.symbol)!).sort();
  return new Map([...sums].map(([symbol, sum]) => [symbol, ratingAmong(countBelow(sorted, sum), sorted.length)]));
}

export function youngReport({ young, strength }: Ours, theirs: Reference): string[] {
  const days = new Map(young.map((s) => [s.symbol, s.days])), rules = Object.keys(YOUNG) as YoungRule[];
  const ages: [string, number, number][] = [["under 63 days", 0, 63], ["63 to 125 days", 63, 126], ["126 to 251 days", 126, 252]];
  return PERIODS.filter((period) => theirs[period].size).flatMap((period) => {
    const found = rules.map((rule) => [rule, strengthUnder(rule, young, period)] as const);
    const shown = (from: number, to: number) => (symbol: string) => strength[symbol]?.[period] != null && days.get(symbol)! >= from && days.get(symbol)! < to;
    return [
      `${period.replace("months", "")} months, all under 252 days:`, variants(found, theirs[period], shown(0, 252)),
      table([["by age, both halves", ...GAP_HEAD], ...ages.flatMap(([name, from, to]) => found.map(([rule, map]) => [`${name}: ${rule}`, ...gapCells(pairs(map, theirs[period], shown(from, to)))]))]),
      furthest(pairs(found[0]![1], theirs[period], shown(0, 252))),
    ];
  });
}

// ---- Rated there, not here ----

/** `today` is the day of the ratings, as a time. */
export function unratedCause(info: SymbolInfo | undefined, company: Company | undefined, today: number): string {
  if (!info) return "not in our list of stocks";
  if (isBlankCheck(info.name, company?.sic)) return "blank-check company";
  if (!isCompanyShare(info, company?.sic)) return "fund, note or business development company";
  if (!company) return "not found at SEC";
  if (!company.quarters.length && !company.years.length) return "no figures in dollars at SEC";
  const growth = earningsGrowth(company, today);
  return typeof growth === "string" ? growth : "has growth figures, so it should be rated";
}

export function unratedReport({ infos, companies, ranks, trading, day }: Ours, theirs: ReadonlyMap<string, number>): string[] {
  const known = new Map(infos.map((s) => [s.symbol, s])), dollars = (symbol: string) => trading.get(symbol)?.dollars ?? 0;
  const missing = [...theirs.keys()].filter((symbol) => ranks[symbol]?.earnings == null);
  const causes = [...Map.groupBy(missing, (symbol) => unratedCause(known.get(symbol), companies.get(symbol), Date.parse(day)))].sort((a, b) => b[1].length - a[1].length);
  return [
    `${missing.length} stocks have an earnings rating there and none here. By cause, with the 20 that trade the most dollars a day:`,
    ...causes.map(([cause, symbols]) => `${symbols.length}  ${cause}\n  ${symbols.sort((a, b) => dollars(b) - dollars(a)).slice(0, 20).join(" ")}`),
  ];
}
