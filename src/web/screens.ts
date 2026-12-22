import { fields, maxRules, validRules, type Rule } from "../shared/screens.ts";
import { el } from "./format.ts";

export interface SavedScreen {
  id: string;
  folder: string;
  name: string;
  rules: Rule[];
}

const key = "stock-desk:screens";

// Remember the actual response date. A later bulk refresh can change the available session.
export const lastScreenDates = new Map<string, string>();

export function readScreens(): SavedScreen[] {
  const screens = JSON.parse(localStorage.getItem(key) ?? "[]");
  if (!Array.isArray(screens) || !screens.every(s => s && typeof s.id === "string" &&
    typeof s.name === "string" && typeof s.folder === "string" && validRules(s.rules))) {
    throw new Error("Couldn't read saved screens");
  }
  return screens.sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}

export function groupScreens(picker: HTMLSelectElement, screens: SavedScreen[]) {
  picker.querySelectorAll("optgroup[data-screens]").forEach(group => group.remove());
  for (const [folder, items] of Map.groupBy(screens, s => s.folder)) {
    const group = el("optgroup", "", { label: folder, "data-screens": "" });
    for (const item of items) group.append(new Option(item.name, item.id));
    picker.append(group);
  }
}

export function setupScreens(picker: HTMLSelectElement) {
  const dialog = document.querySelector<HTMLDialogElement>("#editor")!;
  const saved = dialog.querySelector<HTMLSelectElement>("#saved-screen")!;
  const folder = dialog.querySelector<HTMLInputElement>("#folder")!;
  const name = dialog.querySelector<HTMLInputElement>("#screen-name")!;
  const rows = dialog.querySelector<HTMLElement>("#rules")!;
  const add = dialog.querySelector<HTMLButtonElement>("#add-rule")!;
  const remove = dialog.querySelector<HTMLButtonElement>("#remove-screen")!;
  let screens: SavedScreen[] = [];

  function limits() {
    add.disabled = rows.childElementCount >= maxRules;
    rows.querySelectorAll("button").forEach(b => b.disabled = rows.childElementCount === 1);
  }

  function append(rule: Rule = { field: "price", op: ">=", value: 10 }) {
    const row = el("div");
    const field = el("select", "", { "aria-label": "Metric" });
    for (const [id, title] of Object.entries(fields)) field.append(new Option(title, id));
    field.value = rule.field;
    const op = el("select", "", { "aria-label": "Comparison" });
    op.append(new Option("≥", ">="), new Option("≤", "<="));
    op.value = rule.op;
    const value = el("input", "", { type: "number", step: "any", required: "", "aria-label": "Threshold" });
    value.value = String(rule.value);
    const drop = el("button", "×", { type: "button", "aria-label": "Remove rule" });
    drop.onclick = () => { row.remove(); limits(); };
    row.append(field, op, value, drop);
    rows.append(row);
    limits();
  }

  function edit() {
    const item = screens.find(s => s.id === saved.value);
    name.value = item?.name ?? "";
    folder.value = item?.folder ?? "My screens";
    remove.hidden = !item;
    rows.replaceChildren();
    if (item) item.rules.forEach(append);
    else append();
  }

  function refresh() {
    try {
      screens = readScreens();
      const current = picker.value;
      groupScreens(picker, screens);
      picker.value = current;
      groupScreens(saved, screens);
      dialog.querySelector("#folders")!.replaceChildren(...[...new Set(screens.map(s => s.folder))].map(f => new Option(f, f)));
      return true;
    } catch {
      alert("Cannot read saved screens in this browser.");
      return false;
    }
  }

  function commit(item?: SavedScreen) {
    try {
      const next = readScreens().filter(s => s.id !== saved.value);
      if (item) {
        if (next.some(s => s.folder === item.folder && s.name === item.name)) return alert("Name already used in this folder.");
        next.push(item);
      }
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return alert("Could not save screens. Check browser storage.");
    }
    const active = picker.value;
    refresh();
    dialog.close();
    if (item) lastScreenDates.delete(item.id);
    document.dispatchEvent(new Event("screens-changed"));
    if (!item && active !== saved.value && active === picker.value) return;
    picker.value = item?.id ?? "";
    picker.dispatchEvent(new Event("change"));
  }

  refresh();
  document.querySelector<HTMLButtonElement>("#screens")!.onclick = () => {
    if (!refresh()) return;
    saved.value = screens.find(s => s.id === picker.value)?.id ?? "";
    edit();
    dialog.showModal();
  };
  saved.onchange = edit;
  add.onclick = () => append();
  dialog.querySelector<HTMLButtonElement>("#cancel-screen")!.onclick = () => dialog.close();
  remove.onclick = () => {
    if (confirm("Delete the selected saved screen?")) commit();
  };
  dialog.querySelector("form")!.onsubmit = event => {
    event.preventDefault();
    if (!name.value.trim() || !folder.value.trim()) return alert("Enter a folder and screen name.");
    const rules = [...rows.children].map(row => {
      const [field, op] = row.querySelectorAll("select");
      return { field: field.value, op: op.value, value: row.querySelector("input")!.valueAsNumber };
    });
    if (!validRules(rules)) return alert("Check the rules.");
    commit({ id: saved.value || "screen-" + Date.now(), folder: folder.value.trim(), name: name.value.trim(), rules });
  };
  return (id: string) => screens.find(s => s.id === id);
}
