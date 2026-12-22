import type { Measure, Rule, PeriodUnit } from "../shared/measure-types.ts";
import { validRule, MAX_RULES } from "../shared/measures.ts";
import { el } from "./format.ts";

export function editCriterion(form: HTMLFormElement, m: Measure, existing: Rule | undefined,
  count: number, apply: (rule: Rule) => void, cancel: () => void) {
  const controls = el("div");
  const error = el("span", "", { role: "alert" });
  const unit = m.unit ? " (" + m.unit + ")" : "";
  form.replaceChildren(el("strong", m.name + unit), controls);
  const rule: Rule = { measure: m.id };
  function input(label: string, value: number | string | undefined, type = "number") {
    const field = el("input", "", { type, step: "any", placeholder: label, "aria-label": label });
    field.value = String(value ?? "");
    const wrap = el("label", label);
    wrap.append(field);
    controls.append(wrap);
    return field;
  }
  const read: (() => void)[] = [];
  if (m.period) {
    const length = input("Period", existing?.n ?? m.period.n);
    length.min = "1";
    length.step = "1";
    length.required = true;
    const units = el("select", "", { "aria-label": "Period unit" });
    for (const u of m.period.units) units.append(new Option(({ d: "Days", w: "Weeks", m: "Months" })[u], u));
    units.value = existing?.unit ?? m.period.unit;
    controls.append(units);
    read.push(() => { rule.n = length.valueAsNumber; rule.unit = units.value as PeriodUnit; });
  }
  if (m.kind === "number") {
    const min = input("Min", existing?.min), max = input("Max", existing?.max);
    read.push(() => {
      rule.min = min.value ? min.valueAsNumber : undefined;
      rule.max = max.value ? max.valueAsNumber : undefined;
    });
  } else if (m.kind === "date") {
    const from = input("From", existing?.from, "date"), to = input("To", existing?.to, "date");
    read.push(() => { rule.from = from.value || undefined; rule.to = to.value || undefined; });
  } else if (m.kind === "grade") {
    rule.grades = [...(existing?.grades ?? [])];
    for (const grade of ["A", "B", "C", "D", "E"]) {
      const button = el("button", grade, { type: "button", "aria-pressed": String(rule.grades.includes(grade)) });
      button.onclick = () => {
        const selected = rule.grades!.includes(grade);
        rule.grades = selected ? rule.grades!.filter(g => g !== grade) : [...rule.grades!, grade].sort();
        button.setAttribute("aria-pressed", String(!selected));
      };
      controls.append(button);
    }
  } else {
    const choice = el("select", "", { "aria-label": "Required value" });
    choice.append(new Option("Yes", "yes"), new Option("No", "no"));
    choice.value = existing?.is === false ? "no" : "yes";
    controls.append(choice);
    read.push(() => { rule.is = choice.value === "yes"; });
  }
  const back = el("button", "Cancel", { type: "button" });
  back.onclick = cancel;
  const actions = el("div");
  actions.append(error, back, el("button", existing ? "Update rule" : "Add rule", { type: "submit" }));
  form.append(actions);
  form.onsubmit = event => {
    event.preventDefault();
    read.forEach(fn => fn());
    if (!existing && count >= MAX_RULES) error.textContent = `Limit: ${MAX_RULES} rules`;
    else if (!validRule(rule)) error.textContent = "Check the period and choose a limit or grade.";
    else if ((rule.min ?? -Infinity) > (rule.max ?? Infinity) || (rule.from ?? "") > (rule.to ?? "9999"))
      error.textContent = "Lower limit exceeds upper limit.";
    else apply(rule);
  };
}
