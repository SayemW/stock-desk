import { parseKey, validRule } from "../shared/measures.ts";
import type { Rule } from "../shared/measure-types.ts";
import { validRules } from "../shared/screens.ts";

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

export function describe(rule: Rule): string {
  const { measure, n, unit } = parseKey(rule.measure)!;
  const period = measure.period ? ` · ${rule.n ?? n}${rule.unit ?? unit}` : "";
  const suffix = measure.unit ? " " + measure.unit : "";
  const low = rule.min ?? rule.from;
  const high = rule.max ?? rule.to;
  const range = low === undefined ? "≤ " + high : high === undefined ? "≥ " + low : low + " – " + high;
  const bound = rule.grades?.join(", ") ?? (rule.is === undefined ? range + suffix : rule.is ? "Yes" : "No");
  return measure.name + period + " · " + bound;
}
