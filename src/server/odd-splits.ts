// What Yahoo lists as splits of odd shares: spin-offs, which are left out, and reverse splits, which count from some ratio on.
// Each is named in the log, as nothing else keeps those left out, and a false one among the others is seen by its name.
import { daysAfter } from "../shared/periods.ts";
import { oddOnes, type ChartAnswer } from "../shared/yahoo-chart.ts";

/** By stock and day, as the same answer can come twice. */
const seen = new Map<string, { date: string; ratio: number; counts: boolean; text: string }>();
/** So many days a split that counts is named among the new ones: a rights plan can be listed like one, and then it belongs in `NOT_SPLITS`. */
const NEW = 14;

export function noteOdd(symbol: string, answer: ChartAnswer): void {
  for (const { date, numerator, denominator, counts } of oddOnes(symbol, answer)) {
    seen.set(`${symbol} ${date}`, { date, ratio: numerator / denominator, counts, text: `${symbol} ${date} ${numerator}:${denominator}` });
  }
}

/** Each by its name, and those that make fewer shares first: a spin-off alone can't do that. Says each once; nothing where there's none. */
export function sayOdd(now = Date.now()): void {
  const all = [...seen.values()].sort((a, b) => a.ratio - b.ratio), out = all.filter((s) => !s.counts), fewer = out.filter((s) => s.ratio < 1), counted = all.filter((s) => s.counts), since = daysAfter(new Date(now).toISOString().slice(0, 10), -NEW);
  seen.clear();
  const named = (some: typeof all) => (some.length ? `${some.length}: ${some.map((s) => s.text).join(", ")}` : "0");
  if (out.length) console.log(`Listed splits left out as spin-offs, with fewer shares after them ${named(fewer)}; with more ${named(out.slice(fewer.length))}`);
  if (counted.length) console.log(`Listed splits of odd shares that count, new ones to be looked at ${named(counted.filter((s) => s.date >= since))}; older ${named(counted.filter((s) => s.date < since))}`);
}
