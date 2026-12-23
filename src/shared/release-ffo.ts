// Funds from operations (FFO) per share, by which real estate trusts go more than by earnings. SEC's data doesn't
// have them, so nothing official tells which row is meant. Many trusts give several kinds side by side, which
// differ by a lot: each is read under its own name, and one that has two values is left out.
import type { Table } from "./html-tables.ts";
import type { Pair } from "./release-eps.ts";
import { latestNumber, rowsOf, sideOf, type Row } from "./release-figures.ts";
import { besideOfficial } from "./release-text.ts";

/** The kinds, in the order in which one is chosen for a company. Plain FFO comes last: it has currencies and write-offs in it, and swings most. */
export const FFO_KINDS = ["core", "normalized", "as adjusted", "real estate", "before", "adjusted", "modified", "core affo", "affo", "plain"] as const;
export type FfoKind = (typeof FFO_KINDS)[number];
export interface Ffo { now: number; before: number | null; label: string }
export type FfoFound = Partial<Record<FfoKind, Ffo>>;

const FFO = /\b[nm]?ffo\b|\bfunds (?:provided )?(?:from|by) operations\b/i;
/** Less what the buildings need, or what can be paid out. */
const AFFO = /\baffo\b|\badjusted funds from operations\b|\b(?:funds|cash) available for (?:distribution|dividends)\b|\b[fc]ad\b/i;
const PER = /\bper\b[^.;]*\b(?:shares?|units?)\b|\/ ?(?:\w+ ){0,3}(?:share|unit)\b/i;
/** Hopes, changes, and items between the figures. */
const NOT = /\bpayout\b|\bguidance\b|\boutlook\b|\bprojected\b|\bestimated\b|\bexpected\b|\brange\b|\blow\b|\bhigh\b|\bgrowth\b|\bchange\b|\bmultiple\b|\badjustments?\b|\bimpact\b|\bweighted\b|\bprevious\b|\bannualized\b/i;
const HOPED = /\bguidance\b|\boutlook\b|\blow\b|\bhigh\b|\bprojected\b|\bfull[- ]year\b|\bforecast\b/i;
/** A row under "Core FFO per share" may be named only so; any other is of something else. */
const SHORT = /^\W*(?:basic|dilut\w*|assuming dilution|per (?:(?:common|diluted|basic) )*(?:share|unit)|(?:(?:nareit|core|normali[sz]ed|adjusted|operating|modified) )*(?:[a-z]{0,2}ffo|funds from operations))\b/i;
const OTHER = /\bnet (?:income|loss|earnings)\b|\bgaap\b|\bdepreciation\b|\bdividends?\b(?! equivalents)|\bdistributions? (?:per|paid|declared)\b/i;
/** The number of shares by which something is divided is part of a name; a row of its own it isn't. */
const plainly = (label: string) => label.replace(/\b(?:per|\/) ?(?:diluted |basic )?(?:weighted[- ]average|wgt\.? avg\.?)\b/i, "per");

/** "Core FFO, excluding promotes" stands beside the core FFO itself. */
const LESS = /\bbefore\b|\bexcluding\b/i;
const NAMES: readonly [RegExp, FfoKind][] = [
  [/\bcore\b|\bcffo\b/i, "core"], [/\bnormali[sz]ed\b|\bnffo\b/i, "normalized"], [/\bas adjusted\b|\boperating ffo\b/i, "as adjusted"],
  [/\breal estate ffo\b/i, "real estate"], [/\bcomparable\b/i, "before"], [/\badjusted\b/i, "adjusted"], [/\bmodified\b|\bmffo\b/i, "modified"],
];

/** Something else than FFO, or only hoped for. */
const isOther = (label: string, over: string) => NOT.test(label) || HOPED.test(over) || (OTHER.test(label) && !/^\W*\w*ffo\b/i.test(label));
const isFfo = (text: string) => FFO.test(text) || AFFO.test(text);

/** Which kind a row holds by its name, that of the line above it and the words over its column; null for anything else. */
export function ffoKind(own: string, above: string, over: string): FfoKind | null {
  const label = plainly(own), line = above.length <= 120 && SHORT.test(label) ? above : "", names = isFfo(label) ? label : line;
  if (isOther(label, over) || !isFfo(names) || ![label, line, over].some((t) => PER.test(t))) return null;
  const kind = LESS.test(names) ? "before" : NAMES.find(([words]) => words.test(names))?.[1] ?? "plain";
  if (!AFFO.test(names)) return kind;
  return kind === "core" || kind === "normalized" ? "core affo" : "affo";
}

/** Diluted goes before what doesn't say, and that before basic. */
function rankOf({ label, above }: Pick<Row, "label" | "above">): number {
  const text = [label, above].find((t) => /\bbasic\b|\bdilut/i.test(t)) ?? "";
  return /\bdilut/i.test(text) ? 2 : /\bbasic\b/i.test(text) ? 0 : 1;
}

type Said = Ffo & { kind: FfoKind; rank: number };

function saidBy(row: Row, end: string, latest: number, months: number): Said[] {
  const at = (side: "now" | "before") => row.cells.filter((c) => c.amount.step < 1 && sideOf(c.heading, end, latest, months) === side)
    .flatMap((c) => { const kind = ffoKind(row.label, row.above, c.over); return kind ? [{ kind, value: c.amount.value }] : []; });
  const before = at("before")[0]?.value ?? null;
  return at("now").slice(0, 1).map(({ kind, value }) => ({ kind, now: value, before, label: row.label || row.above, rank: rankOf(row) }));
}

/** The one value of a kind: with the year before if any row has it, and by the best of its rows. */
function onlyOne(all: readonly Said[]): Ffo | null {
  const paired = all.filter((s) => s.before !== null), some = paired.length ? paired : all, best = Math.max(...some.map((s) => s.rank));
  const [first, ...others] = some.filter((s) => s.rank === best);
  return first && others.every((s) => s.now === first.now && s.before === first.before) ? { now: first.now, before: first.before, label: first.label } : null;
}

const byKind = (said: readonly Said[]): FfoFound =>
  Object.fromEntries([...Map.groupBy(said, (s) => s.kind)].flatMap(([kind, all]) => { const one = onlyOne(all); return one ? [[kind, one]] : []; }));

/** What a release says of the quarter that ends about `end`, or of so many months up to it. */
export function ffoIn(tables: readonly Table[], end: string, months = 3): FfoFound {
  const rows = tables.flatMap(rowsOf), latest = latestNumber(rows), said = rows.flatMap((row) => saidBy(row, end, latest, months));
  return byKind(said);
}

/** The same from a text without tables, where the official earnings per share show which figure is of when. */
export const ffoInText = (text: string, official: Pair): FfoFound =>
  byKind(besideOfficial(text, official, (label) => ffoKind(label, "", "")).map((one) => ({ ...one, rank: rankOf({ label: one.label, above: "" }) })));

/** The first kind that every one of a company's quarters has, with the year before; null if none has them all. */
export const commonKind = (quarters: readonly FfoFound[]): FfoKind | null =>
  (quarters.length ? FFO_KINDS.find((kind) => quarters.every((q) => typeof q[kind]?.before === "number")) : undefined) ?? null;
