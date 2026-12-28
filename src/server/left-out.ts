// Which splits that Yahoo lists were taken for spin-offs and left out: for the log, as nothing else keeps them.
import { leftOut, type ChartAnswer } from "../shared/yahoo-chart.ts";

/** By stock and day, as the same answer can come twice. */
const seen = new Map<string, { ratio: number; text: string }>();

export function noteLeftOut(symbol: string, answer: ChartAnswer): void {
  for (const { date, numerator, denominator } of leftOut(answer)) {
    seen.set(`${symbol} ${date}`, { ratio: numerator / denominator, text: `${symbol} ${date} ${numerator}:${denominator}` });
  }
}

/** Each by its name, and those that make fewer shares first: a spin-off alone can't do that. Says each once; nothing where there's none. */
export function sayLeftOut(): void {
  const all = [...seen.values()].sort((a, b) => a.ratio - b.ratio), fewer = all.filter((s) => s.ratio < 1), more = all.slice(fewer.length);
  seen.clear();
  const named = (some: typeof all) => (some.length ? `${some.length}: ${some.map((s) => s.text).join(", ")}` : "0");
  if (all.length) console.log(`Listed splits left out as spin-offs, with fewer shares after them ${named(fewer)}; with more ${named(more)}`);
}
