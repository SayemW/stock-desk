// Which weights for the overall rating come closest to the reference's, given the reference's own parts.
import { COMBINED_WEIGHTS, ratingAmong, type Components } from "../../src/shared/formulas.ts";
import { gradeScores } from "../../src/shared/ratings.ts";

export type Weights = Record<keyof typeof COMBINED_WEIGHTS, number>;
const NAMES = Object.keys(COMBINED_WEIGHTS) as (keyof Weights)[];
const PLUS = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "C-", "D+", "D", "D-", "E"], WHOLE = [..."ABCDE"];
const scale = (letter: string | null, letters: readonly string[]) => (letter === null ? 0.5 : 1 - letters.indexOf(letter) / (letters.length - 1));

/** Each part on its scale from 0 to 1, in the order of NAMES. */
function partsOf(c: Components): number[] {
  const industry = c.industry ? (c.industry.of + 1 - c.industry.rank) / c.industry.of : 0.5;
  const by: Weights = { earnings: c.earnings / 100, strength: c.strength / 100, buying: scale(c.buying, PLUS), quality: scale(c.quality, WHOLE), industry, offHigh: c.offHigh };
  return NAMES.map((name) => by[name]);
}

export function overallWith(rows: ReadonlyMap<string, Components>, weights: Weights): Map<string, number> {
  const w = NAMES.map((name) => weights[name]);
  return gradeScores(new Map([...rows].map(([symbol, c]) => [symbol, partsOf(c).reduce((sum, x, i) => sum + x * w[i]!, 0)])), ratingAmong);
}

/**
 * Starts at our weights and takes the best single step each time, strength staying at 1, as only their proportions
 * matter. `chosen` says which stocks to fit on: judge the result on the others.
 */
export function fitWeights(rows: ReadonlyMap<string, Components>, theirs: ReadonlyMap<string, number>, chosen: (symbol: string) => boolean): Weights {
  const list = [...rows].filter(([symbol]) => theirs.has(symbol) && chosen(symbol));
  const parts = list.map(([, c]) => partsOf(c)), goal = list.map(([symbol]) => theirs.get(symbol)!);
  // Their ratings come from all stocks and ours here from half, which only shifts places a little.
  const gap = (w: number[]) => {
    const sums = Float64Array.from(parts, (p) => p.reduce((sum, x, i) => sum + x * w[i]!, 0));
    const order = Uint32Array.from(sums, (_, i) => i).sort((a, b) => sums[a]! - sums[b]!);
    let total = 0;
    order.forEach((at, place) => { total += Math.abs(ratingAmong(place, order.length) - goal[at]!); });
    return total / order.length;
  };
  let best = NAMES.map((name) => COMBINED_WEIGHTS[name] as number), least = gap(best);
  const free = [...NAMES.keys()].filter((i) => NAMES[i] !== "strength");
  for (let step = 0.4; step > 0.01; ) {
    const near = free.flatMap((i) => [step, -step].map((by) => best.with(i, Math.max(0, best[i]! + by))));
    const gaps = near.map(gap), at = gaps.indexOf(Math.min(...gaps));
    // The best of the steps around, until none is better; then smaller ones.
    if (gaps[at]! < least - 1e-9) [best, least] = [near[at]!, gaps[at]!];
    else step /= 2;
  }
  return Object.fromEntries(NAMES.map((name, i) => [name, Math.round(best[i]! * 100) / 100])) as Weights;
}
