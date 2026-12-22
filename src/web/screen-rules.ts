import { shortAmount } from "./screen-amount.ts";
import { api, post } from "./api.ts";
import type { ScreenResult } from "../shared/measure-types.ts";
import { parseKey, validRule } from "../shared/measures.ts";
import type { Rule, Value } from "../shared/measure-types.ts";
import { validRules } from "../shared/screens.ts";

/** Without the rules on the distance to a buy point, which there no longer is. */
export const stillKnown = (rules: readonly unknown[]) => rules.filter((r) => (r as Rule | null)?.measure !== "toPivot");

/** Decode older browser saves without writing them back until the user saves. */
export function decodeRule(input: unknown): Rule {
  if (validRule(input)) return input;
  const legacy = [input];
  if (!validRules(legacy)) throw new Error("Unknown screen rule");
  const { field, op, value } = legacy[0];
  const change = field === "epsChange" || field === "salesChange";
  const metric = field === "yearChange" ? { measure: "changeOver", n: 12, unit: "m" as const }
    : { measure: change ? field + "0" : field };
  return { ...metric, [op === ">=" ? "min" : "max"]: value };
}

function limit(value: number | string | undefined, unit?: string) {
  if (typeof value !== "number") return value;
  if (unit === "$") return "$" + shortAmount(value);
  if (unit === "shares") return shortAmount(value) + " shares";
  return value + (unit ?? "");
}

export function checklistValue(rule: Rule, value: NonNullable<Value>) {
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value !== "number") return value;
  const unit = parseKey(rule.measure)!.measure.unit;
  if (unit !== "$" && unit !== "shares") return value.toLocaleString(undefined, { maximumFractionDigits: 4 });
  const rounded = Math.abs(value) >= 1e3 ? Number(value.toPrecision(5)) : Number(value.toFixed(4));
  return (rounded === value ? "" : "≈ ") + limit(rounded, unit);
}

export function describe(rule: Rule): string {
  const { measure, n, unit } = parseKey(rule.measure)!;
  const period = measure.period ? ` · ${rule.n ?? n}${rule.unit ?? unit}` : "";
  const low = limit(rule.min ?? rule.from, measure.unit);
  const high = limit(rule.max ?? rule.to, measure.unit);
  const range = low === undefined ? "≤ " + high : high === undefined ? "≥ " + low : low + " – " + high;
  const bound = rule.grades?.join(", ") ?? (rule.is === undefined ? range : rule.is ? "Yes" : "No");
  return measure.name + period + " · " + bound;
}

/** During startup the first measures snapshot can lag behind the page. */
export async function evaluateScreen(rules: Rule[], columns: string[], active: () => boolean) {
  for (let attempt = 0; ; attempt++) {
    const result = await post<ScreenResult>("screen", { rules, columns });
    if (result.asOf || attempt >= 8 || !active()) return result;
    const state = await api<{ ranking: boolean }>("status");
    if (!state.ranking || !active()) return result;
    await new Promise(resolve => setTimeout(resolve, 750));
    if (!active()) return result;
  }
}
