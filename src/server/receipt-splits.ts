// Which splits of a receipt were splits of the company's shares too. Most only change how many shares one receipt stands
// for: then earnings per share, which are of one share, stay as they were filed.
import { filed, type CompanyFacts, type Fact } from "./facts.ts";
import { EPS_TAGS } from "./financials.ts";
import type { Split } from "../shared/types.ts";

/** How often a period filed before the split alone was filed again after it on the shares of after, less how often as it was. */
function restated(data: CompanyFacts, { date, ratio }: Split, others: readonly Split[]): number {
  const units = (tag: string) => { const [names, name] = tag.split(":") as [string, string]; return Object.keys(data.facts?.[names]?.[name]?.units ?? {}); };
  const periods = EPS_TAGS.flatMap((tag) => units(tag).flatMap((unit) => [...Map.groupBy(filed(data, tag, unit), (f) => `${f.start} ${f.end}`).values()]));
  const byDay = (a: Fact, b: Fact) => a.filed.localeCompare(b.filed);
  return periods.reduce((sum, list) => {
    const before = list.filter((f) => f.filed < date).sort(byDay).at(-1), after = list.filter((f) => f.filed >= date).sort(byDay)[0];
    if (!before?.val || !after?.val || others.some((s) => s.date > before.filed && s.date <= after.filed)) return sum;
    const change = Math.abs(after.val / before.val);
    return sum + (Math.abs(Math.log(change * ratio)) < Math.abs(Math.log(change)) ? 1 : -1);
  }, 0);
}

/** Those that the company's own reports have put earlier earnings per share right for. */
export const ofShares = (data: CompanyFacts, splits: readonly Split[]): Split[] =>
  splits.filter((split) => restated(data, split, splits.filter((s) => s !== split)) > 0);
