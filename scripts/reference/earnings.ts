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

export function earningsReport({ companies, firstDays, day, infos }: Ours, theirs: ReadonlyMap<string, number>): string[] {
  const names = new Map(infos.map((s) => [s.symbol, s])), stored = [...companies.values()].filter((c) => names.has(c.symbol));
  const found = Object.entries(EARNINGS_RULES).map(([name, rule]) => [name, earningsUnder(rule, stored, firstDays, day)] as const);
  const [, now] = found[0]!;
  const moved = new Set(found.slice(1).flatMap(([, ours]) => [...now].flatMap(([symbol, value]) => (Math.abs((ours.get(symbol) ?? value) - value) > 5 ? [symbol] : []))));
  // Left out of a rule is no better than wrong, so each is also judged on the stocks that all of them rate.
  const all = (symbol: string) => found.every(([, ours]) => ours.has(symbol));
  return [
    `Rated here: ${found.map(([name, ours]) => `${ours.size} (${name})`).join(", ")}.`,
    "All stocks that every rule rates:", variants(found, theirs, all),
    `Only the ${moved.size} that some rule moves by more than 5:`, variants(found, theirs, (symbol) => all(symbol) && moved.has(symbol)),
    "Listed for under a year of our prices, both halves:",
    table([["", ...GAP_HEAD], ...found.map(([name, ours]) => [name, ...gapCells(pairs(ours, theirs, (s) => all(s) && isYoung(firstDays.get(s), day)))])]),
    furthest(pairs(now, theirs)),
  ];
}

const isYoung = (first: string | undefined, day: string) => first !== undefined && daysBetween(first, day) < 365;
