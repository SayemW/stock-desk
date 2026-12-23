// Holds what a release says of a quarter against the later filing, and counts how it comes out.
import type { Table } from "../src/shared/html-tables.ts";
import { daysBetween } from "../src/shared/periods.ts";
import type { Pair } from "../src/shared/release-eps.ts";
import { figuresIn, type Figures } from "../src/shared/release-figures.ts";
import { profitOf } from "../src/shared/release-quarter.ts";
import type { Period } from "../src/shared/types.ts";

const WHAT = ["sales", "eps", "profit"] as const;
const RESULTS = ["the same", "rounded", "differs", "left out", "nothing to compare"] as const;
type Result = (typeof RESULTS)[number];
export interface Compared { symbol: string; end: string; newest: boolean; release: Figures; filing: Figures; results: Record<keyof Figures, Result>; /** Of what is left out: that no row fits, or that those that do disagree. */ why: Partial<Record<keyof Figures, string>> }

const YEAR = 364.5, NEAR = 11;
const NOTHING: Figures = { sales: null, profit: null, eps: null };
const figuresOf = (q: Period | undefined): Figures => (q ? { sales: q.sales, profit: profitOf(q), eps: q.epsEstimated ? null : q.eps } : NOTHING);

/** `step` is how exactly the release gives it. */
function resultOf(said: number | null, filed: number | null, step: number): Result {
  if (filed === null) return "nothing to compare";
  if (said === null) return "left out";
  const off = Math.abs(said - filed);
  return off <= Math.abs(filed) * 1e-9 + 1e-6 ? "the same" : off <= 0.501 * step ? "rounded" : "differs";
}

export function compared(tables: readonly Table[], { end, official }: { end: string; official: Pair }, quarters: readonly Period[]): Omit<Compared, "symbol"> {
  const at = (back: number) => quarters.find((q) => Math.abs(daysBetween(q.end, end) - back) <= NEAR), now = at(0), before = at(YEAR), filing = figuresOf(now);
  const found = figuresIn(tables, { end, figures: figuresOf(before), derived: before?.epsDerived, official });
  const result = (what: keyof Figures) => (before ? resultOf(found[what], filing[what], what === "eps" ? 0 : found.steps[what] ?? 0) : "nothing to compare");
  return {
    end, newest: now !== undefined && now === quarters.at(-1), release: { sales: found.sales, profit: found.profit, eps: found.eps }, filing,
    results: { sales: result("sales"), profit: result("profit"), eps: result("eps") },
    why: found.why,
  };
}

function countOf(all: readonly Compared[], what: keyof Figures): string {
  const some = all.filter((c) => c.results[what] !== "nothing to compare"), of = (r: Result) => some.filter((c) => c.results[what] === r).length;
  const share = (n: number) => `${n} (${some.length ? ((100 * n) / some.length).toFixed(1) : "0"}%)`;
  return `${what}: ${some.length} compared; ${RESULTS.slice(0, 4).map((r) => `${r} ${share(of(r))}`).join(", ")}`;
}

/** Of each company's newest filed quarter, which is what the page would have shown, and of all. */
export function summary(all: readonly Compared[]): string {
  const part = (name: string, some: readonly Compared[]) => [`${name}: ${some.length} releases of ${new Set(some.map((c) => c.symbol)).size} companies`, ...WHAT.map((w) => `  ${countOf(some, w)}`)];
  return [...part("Newest quarter filed", all.filter((c) => c.newest)), ...part("All quarters", all)].join("\n");
}

/** Those that aren't the same, to look at. */
export const linesOf = (all: readonly Compared[]): string[] => ["symbol,quarter,figure,result,release,filing,why", ...all.flatMap((c) =>
  WHAT.flatMap((w) => (["the same", "nothing to compare"].includes(c.results[w]) ? [] : [[c.symbol, c.end, w, c.results[w], c.release[w] ?? "", c.filing[w] ?? "", c.results[w] === "left out" ? c.why[w] ?? "" : ""].join(",")])))];

/** What a release says of a quarter: its adjusted and official earnings, each beside those of the year before. */
interface Said { end: string; pair: Pair; official: Pair }
/** A quarter whose adjusted earnings another release gives again, a year later. */
export interface Again { end: string; own: number; later: number; /** Whether the official ones are the same in both; null where one lacks them. */ official: boolean | null }

/** Holds each quarter's own release against the one a year later. */
export const givenAgain = (said: readonly Said[]): Again[] => said.flatMap(({ end, pair, official }) => {
  const own = said.find((s) => Math.abs(daysBetween(s.end, end) - YEAR) <= NEAR);
  if (!own || own.pair.now === null || pair.before === null) return [];
  const [then, now] = [own.official.now, official.before];
  return [{ end: own.end, own: own.pair.now, later: pair.before, official: then === null || now === null ? null : isSame(then, now) }];
});
/** To the cent. */
const isSame = (a: number, b: number) => Math.abs(a - b) < 0.00501;

/** With the same official figure it's the right quarter, and the company has changed what it leaves out. */
export function againSummary(all: readonly Again[]): string {
  const other = all.filter((a) => !isSame(a.own, a.later)), of = (official: boolean | null) => other.filter((a) => a.official === official).length;
  return `Adjusted EPS given again a year later: ${all.length}; the same ${all.length - other.length}, another ${other.length} (official EPS the same in ${of(true)}, another too in ${of(false)}, not in both in ${of(null)})`;
}
export const againLines = (symbol: string, all: readonly Again[]): string[] =>
  all.filter((a) => !isSame(a.own, a.later)).map((a) => [symbol, a.end, "adjusted", `another a year later; official ${a.official === null ? "not in both" : a.official ? "the same" : "another too"}`, a.own, a.later, ""].join(","));
