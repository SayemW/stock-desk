// Fourth quarters whose year and first nine months weren't filed of the same company: it sold a part, and a later
// report gave only one of the two anew, without that part.
import type { Fact } from "./facts.ts";
import { days, isYear, round, type Value } from "./fact-values.ts";

/** Two filed figures this much apart, as a part of the larger, aren't the same one rounded. */
const ANEW = 0.02;
/** By so much nearer to the quarters before it, as a logarithm, another pair has to bring the quarter: some 15%. */
const NEARER = 0.15;

const dayBefore = (day: string) => new Date(Date.parse(day) - 86_400_000).toISOString().slice(0, 10);

/** What was filed for a period, oldest first; a whole year in the report of a quarter is another period under wrong dates. */
const filedFor = (facts: readonly Fact[], start: string, end: string) =>
  facts.filter((f) => f.start === start && f.end === end && !(days(start, end) >= 350 && /^10-Q/.test(f.form ?? ""))).sort((a, b) => a.filed.localeCompare(b.filed));

/** Whether what was filed for a period says different things of it. */
const isAnew = (vals: readonly number[]) => Math.max(...vals) - Math.min(...vals) > ANEW * Math.max(...vals);

/** How far the sales a day of the rest of a year are from those of its part: 0 where they're the same. */
function offBy(whole: number, part: number, partDays: number, restDays: number): number {
  const rate = (whole - part) / restDays / (part / partDays);
  return rate > 0 ? Math.abs(Math.log(rate)) : Infinity;
}

/** The year and its first part as they stood side by side: each version of one with the latest of the other then. */
function sideBySide(wholes: readonly Fact[], parts: readonly Fact[]): [whole: Fact, part: Fact][] {
  const then = (list: readonly Fact[], day: string) => list.findLast((f) => f.filed <= day);
  return [
    ...wholes.flatMap((whole): [Fact, Fact][] => { const part = then(parts, whole.filed); return part ? [[whole, part]] : []; }),
    ...parts.flatMap((part): [Fact, Fact][] => { const whole = then(wholes, part.filed); return whole ? [[whole, part]] : []; }),
  ];
}

/** The quarter by the pair that brings it nearest to the quarters before it, if one was filed anew and the quarter is far better for it. */
function onOneFooting(quarter: Value, year: Value, lists: readonly (readonly Fact[])[]): Value {
  const end = dayBefore(quarter.start), part = round(year.val - quarter.val);
  const filed = lists.map((facts) => ({ wholes: filedFor(facts, year.start, year.end), parts: filedFor(facts, year.start, end) }));
  const all = (of: "wholes" | "parts") => filed.flatMap((list) => list[of].map((f) => f.val));
  if (part <= 0 || !(isAnew(all("wholes")) || isAnew(all("parts")))) return quarter;
  // Under another name may stand another kind of sales, so one of the two has to be the figure used now.
  const pairs = filed.flatMap(({ wholes, parts }) => sideBySide(wholes, parts)).filter(([w, p]) => p.val > 0 && (round(w.val) === year.val || round(p.val) === part));
  const off = (whole: number, first: number) => offBy(whole, first, days(year.start, end), days(end, year.end));
  const best = pairs.map(([w, p]) => ({ val: round(w.val - p.val), off: off(w.val, p.val) })).sort((a, b) => a.off - b.off)[0];
  return best && off(year.val, part) - best.off > NEARER ? { ...quarter, val: best.val } : quarter;
}

/** `quarters` of sales, those worked out from a year with a pair of figures that belong together. `lists` holds all that was filed, by its tag. */
export const withOneFooting = (quarters: readonly Value[], values: readonly Value[], lists: readonly (readonly Fact[])[]): Value[] =>
  quarters.map((q) => {
    const year = q.derived ? values.find((v) => v.end === q.end && isYear(v)) : undefined;
    return year ? onOneFooting(q, year, lists) : q;
  });
