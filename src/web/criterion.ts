import type { Measure, Rule, PeriodUnit } from "../shared/measure-types.ts";
import { IN, validRule, MAX_RULES } from "../shared/measures.ts";
import { el } from "./format.ts";
import type { Choice } from "./screen-editor.ts";
import type { Sources } from "./sources.ts";
import { parseAmount, shortAmount } from "./screen-amount.ts";

function input(root: HTMLElement, label: string, value?: number | string, type = "number") {
  const field = el("input", "", { type, step: "any", placeholder: label, "aria-label": label });
  field.value = String(value ?? "");
  const wrap = el("label", label);
  wrap.append(field);
  root.append(wrap);
  return field;
}

function period(root: HTMLElement, spec: NonNullable<Measure["period"]>, existing?: Rule) {
  const length = input(root, "Period", existing?.n ?? spec.n);
  length.min = "1";
  length.step = "1";
  length.required = true;
  const units = el("select", "", { "aria-label": "Period unit" });
  for (const u of spec.units) units.append(new Option(({ d: "Days", w: "Weeks", m: "Months" })[u], u));
  units.value = existing?.unit ?? spec.unit;
  root.append(units);
  return () => ({ n: length.valueAsNumber, unit: units.value as PeriodUnit });
}

function numeric(root: HTMLElement, amounts: boolean, existing?: Rule) {
  function bound(label: string, value?: number) {
    const initial = amounts && value !== undefined ? shortAmount(value) : value;
    const field = input(root, label, initial, amounts ? "text" : "number");
    if (amounts) field.placeholder = "e.g. 500M";
    return () => {
      if (!field.value.trim()) return undefined;
      return amounts ? parseAmount(field.value) : field.valueAsNumber;
    };
  }
  const min = bound("Min", existing?.min), max = bound("Max", existing?.max);
  return () => ({ min: min(), max: max() });
}

function letters(root: HTMLElement, existing?: Rule) {
  const selected = new Set(existing?.grades);
  for (const grade of ["A", "B", "C", "D", "E"]) {
    const button = el("button", grade, { type: "button", "aria-pressed": String(selected.has(grade)) });
    button.onclick = () => {
      if (!selected.delete(grade)) selected.add(grade);
      button.setAttribute("aria-pressed", String(selected.has(grade)));
    };
    root.append(button);
  }
  return () => ({ grades: [...selected].sort() });
}

function membership(root: HTMLElement, sources: Sources, existing?: Rule) {
  const way = el("select", "", { "aria-label": "In or not in" }), which = el("select", "", { "aria-label": "List, report or screen" });
  way.append(new Option("In", "yes"), new Option("Not in", "no"));
  way.value = existing?.is === false ? "no" : "yes";
  for (const [label, items] of sources) {
    const group = el("optgroup", "", { label });
    group.append(...items.map(([of, name]) => new Option(name, of)));
    which.append(group);
  }
  if (existing) which.value = existing.of!;
  root.append(way, which);
  return () => ({ is: way.value === "yes", of: which.value });
}

function bounds(root: HTMLElement, m: Choice, sources: Sources, existing?: Rule) {
  if (m.id === IN) return membership(root, sources, existing);
  if (m.kind === "number") return numeric(root, m.unit === "$" || m.unit === "shares", existing);
  if (m.kind === "grade") return letters(root, existing);
  if (m.kind === "date") {
    const from = input(root, "From", existing?.from, "date"), to = input(root, "To", existing?.to, "date");
    return () => ({ from: from.value || undefined, to: to.value || undefined });
  }
  const choice = el("select", "", { "aria-label": "Required value" });
  choice.append(new Option("Yes", "yes"), new Option("No", "no"));
  choice.value = existing?.is === false ? "no" : "yes";
  root.append(choice);
  return () => ({ is: choice.value === "yes" });
}

interface Actions {
  count: number;
  /** What a stock can be in. */
  sources: Sources;
  apply: (rule: Rule) => void;
  cancel: () => void;
}

export function editCriterion(form: HTMLFormElement, m: Choice, existing: Rule | undefined, actions: Actions) {
  const controls = el("div");
  const error = el("span", "", { role: "alert" });
  const unit = m.unit ? " (" + m.unit + ")" : "";
  form.replaceChildren(el("strong", m.name + unit), controls);
  const readPeriod = m.period && period(controls, m.period, existing);
  const readBounds = bounds(controls, m, actions.sources, existing);
  const back = el("button", "Cancel", { type: "button" });
  back.onclick = actions.cancel;
  const buttons = el("div");
  buttons.append(error, back, el("button", existing ? "Update rule" : "Add rule", { type: "submit" }));
  form.append(buttons);
  form.onsubmit = event => {
    event.preventDefault();
    const rule: Rule = { measure: m.id, ...readPeriod?.(), ...readBounds() };
    if (!existing && actions.count >= MAX_RULES) error.textContent = `Limit: ${MAX_RULES} rules`;
    else if (!validRule(rule)) error.textContent = m.id === IN ? "Choose a list, a report or a screen." : "Check the period and choose a limit or grade.";
    else if ((rule.min ?? -Infinity) > (rule.max ?? Infinity) || (rule.from ?? "") > (rule.to ?? "9999"))
      error.textContent = "Lower limit exceeds upper limit.";
    else actions.apply(rule);
  };
}
