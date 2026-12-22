// Question 4: earnings after a loss, above all one from before a listing.
import { EARNINGS_MISSING, EARNINGS_WEIGHTS, placesScore, ratingAmong } from "../../src/shared/formulas.ts";
import { earningsGrowth, type Growth } from "../../src/shared/earnings-rating.ts";
import { daysBetween } from "../../src/shared/periods.ts";
import { gradeScores, positions } from "../../src/shared/ratings.ts";
import type { Company } from "../../src/shared/types.ts";
import type { Ours } from "./ours.ts";
import { furthest, GAP_HEAD, gapCells, pairs, table, variants } from "./text.ts";

const CHANGES = { latest: 0, before: 91, earlier: 182 } as const;
type Change = keyof typeof CHANGES;
/** What to do with a change measured from a loss: its place, null to leave it out, undefined to keep it. */
export type Rule = (from: { eps: number; end: string }, latest: number, firstDay: string | undefined) => number | null | undefined;

export const EARNINGS_RULES: Record<string, Rule> = {
  "as now": () => undefined,
  "loss from before the listing, still a loss: 0.1": (from, latest, firstDay) => (firstDay && from.end < firstDay && latest < 0 ? 0.1 : undefined),
  "loss from before the listing, still a loss: 0.3": (from, latest, firstDay) => (firstDay && from.end < firstDay && latest < 0 ? 0.3 : undefined),
  "any change from a loss left out": () => null,
};

/** The places that the rule gives instead, for the changes it is about. */
function changesFromLoss(rule: Rule, company: Company, places: Growth, firstDay: string | undefined): Partial<Growth> {
  const quarters = company.quarters.filter((q) => q.eps !== null), last = quarters.at(-1)!;
  // The same quarters that earningsGrowth compares.
  const near = (end: string, ago: number, leeway: number) => quarters.find((q) => Math.abs(daysBetween(q.end, end) - ago) <= leeway);
  return Object.fromEntries((Object.keys(CHANGES) as Change[]).flatMap((part) => {
    const now = part === "latest" ? last : near(last.end, CHANGES[part], 25), from = now && near(now.end, 365, 20);
    if (places[part] === null || !from || from.eps! >= 0) return [];
    const place = rule({ eps: from.eps!, end: from.end }, last.eps!, firstDay);
    return place === undefined ? [] : [[part, place]];
  }));
}

/** Earnings ratings under a rule. `firstDays` are the first stored bars' days, for stocks that have any. */
export function earningsUnder(rule: Rule, companies: Iterable<Company>, firstDays: ReadonlyMap<string, string>, asOf: string): Map<string, number> {
  const all = new Map([...companies].map((c) => [c.symbol, c]));
  const growth = new Map<string, Growth>();
  for (const [symbol, company] of all) {
    const found = earningsGrowth(company, Date.parse(asOf));
    if (typeof found !== "string") growth.set(symbol, found);
  }
  const parts = Object.keys(EARNINGS_WEIGHTS) as (keyof Growth)[];
  const places = new Map([...growth.keys()].map((s) => [s, Object.fromEntries(parts.map((p) => [p, null])) as Growth]));
  for (const part of parts) {
    const values = [...growth].flatMap(([s, g]) => (g[part] !== null && Number.isFinite(g[part]) ? [[s, g[part]] as const] : []));
    for (const [s, position] of positions(values)) places.get(s)![part] = position / (values.length - 1);
  }
  const scores = new Map<string, number>();
  for (const [symbol, own] of places) {
    const score = placesScore({ ...own, ...changesFromLoss(rule, all.get(symbol)!, own, firstDays.get(symbol)) }, EARNINGS_WEIGHTS, EARNINGS_MISSING);
    if (score !== null) scores.set(symbol, score);
  }
  return gradeScores(scores, ratingAmong);
}

/** Judged apart: a rule that leaves stocks out would take from the others' tables the very ones they are for. */
const LEFT_OUT = "any change from a loss left out";

export function earningsReport({ companies, firstDays, day }: Ours, theirs: ReadonlyMap<string, number>): string[] {
  const found = Object.entries(EARNINGS_RULES).map(([name, rule]) => [name, earningsUnder(rule, companies.values(), firstDays, day)] as const);
  const listing = found.filter(([name]) => name !== LEFT_OUT), [, now] = found[0]!, without = found.filter(([name]) => name === "as now" || name === LEFT_OUT);
  const moves = (symbol: string) => listing.some(([, ours]) => Math.abs(ours.get(symbol)! - now.get(symbol)!) > 5);
  const young = (symbol: string) => { const first = firstDays.get(symbol); return first !== undefined && daysBetween(first, day) < 365; };
  const both = (keep: (symbol: string) => boolean) => table([["", ...GAP_HEAD], ...listing.map(([name, ours]) => [name, ...gapCells(pairs(ours, theirs, keep))])]);
  return [
    "Losses from before the listing. Stocks that one of the two rules moves by more than 5:", variants(listing, theirs, moves), "The same, both halves together:", both(moves),
    "Listed for under a year, both halves:", both(young),
    `Changes from a loss left out altogether: that rates ${without[1]![1].size} stocks instead of ${now.size}. Those that both rate:`,
    variants(without, theirs, (symbol) => without.every(([, ours]) => ours.has(symbol))),
    furthest(pairs(now, theirs)),
    `As now, where a rule about the listing moves it. ${furthest(pairs(now, theirs, moves))}`,
  ];
}
