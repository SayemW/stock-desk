// What stands over a screen during the first download, where stocks have only their closes so far.
import type { Rule, ScreenResult } from "../shared/measure-types.ts";
import { parseKey } from "../shared/measures.ts";

/** Of how many stocks a rule's figure is there; "" where closes are enough for every rule. */
export function stillComing({ total, closesOnly = 0 }: Pick<ScreenResult, "total" | "closesOnly">, rules: readonly Rule[]): string {
  const waiting = rules.map(({ measure }) => parseKey(measure)?.measure).find((measure) => measure?.needs === "days");
  return waiting ? `Not complete yet: “${waiting.short}” is there for ${(total - closesOnly).toLocaleString("en-US")} of ${total.toLocaleString("en-US")} stocks` : "";
}
