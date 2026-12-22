import { shortAmount } from "./screen-amount.ts";
import { nameOf } from "./sources.ts";
import { IN, parseKey, validRule } from "../shared/measures.ts";
import type { Rule, Value } from "../shared/measure-types.ts";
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
  const name = rule.measure === IN && nameOf(rule.of!);
  if (rule.measure === IN) return `${rule.is ? "In" : "Not in"} ${name ? `“${name}”` : "something that is gone"}`;
  const { measure, n, unit } = parseKey(rule.measure)!;
  const period = measure.period ? ` · ${rule.n ?? n}${rule.unit ?? unit}` : "";
  const low = limit(rule.min ?? rule.from, measure.unit);
  const high = limit(rule.max ?? rule.to, measure.unit);
  const range = low === undefined ? "≤ " + high : high === undefined ? "≥ " + low : low + " – " + high;
  const bound = rule.grades?.join(", ") ?? (rule.is === undefined ? range : rule.is ? "Yes" : "No");
  return measure.name + period + " · " + bound;
}
