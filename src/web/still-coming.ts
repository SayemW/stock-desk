// What stands over a screen during the first download, where stocks have only their closes so far.
import type { Rule, ScreenResult } from "../shared/measure-types.ts";
import { parseKey } from "../shared/measures.ts";

/** Of how many stocks a rule's figure is there, for the rule that most still wait for; "" where nothing is missing. */
export function stillComing({ total, waiting = [] }: Pick<ScreenResult, "total" | "waiting">, rules: readonly Rule[]): string {
  // A company without such a figure isn't waited for.
  const [most] = rules.flatMap(({ measure }, i) => { const about = parseKey(measure)?.measure; return (about?.group === "price" || about?.needs === "days") && waiting[i] ? [{ about, n: waiting[i] }] : []; }).sort((a, b) => b.n - a.n);
  return most ? `Not complete yet: “${most.about.short}” is there for ${(total - most.n).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} stocks` : "";
}
