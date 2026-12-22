import { GROUPS, type Measure, type Rule } from "../shared/measure-types.ts";
import { IN } from "../shared/measures.ts";
import { own } from "./keep.ts";
import { evaluateScreen, scarce } from "./run-screen.ts";
import { describe } from "./screen-rules.ts";
import { sourcesBut } from "./sources.ts";
import { key, readScreens, storedScreens, type SavedScreen } from "./stored-screens.ts";
import { editCriterion } from "./criterion.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";

export { readScreens, type SavedScreen } from "./stored-screens.ts";

/** What a rule can go by: a measure, or being in a list, which no table column has. */
export type Choice = Omit<Measure, "group"> & { group: Measure["group"] | "in" };
const IN_LISTS: Choice = { id: IN, group: "in", name: "In a list, a report or another screen", short: "In", kind: "flag" };
const GROUPS_HERE = { ...GROUPS, in: "Lists and screens" };

// Remember the actual response date. A later bulk refresh can change the available session.
export const lastScreenDates = new Map<string, string>();

export function groupScreens(picker: HTMLSelectElement, screens: SavedScreen[]) {
  picker.querySelectorAll("optgroup[data-screens]").forEach(group => group.remove());
  for (const [folder, items] of Map.groupBy(screens, s => s.folder)) {
    const group = el("optgroup", "", { label: folder, "data-screens": "" });
    for (const item of items) group.append(new Option(item.name, item.id));
    picker.append(group);
  }
}

let editor: ScreenEditor;
export function openScreen(id = "", folder?: string) {
  void editor.open(id, folder);
}

export function changeScreen(id: string, item?: SavedScreen) {
  return editor.commit(id, item);
}

export function setupScreens(picker: HTMLSelectElement) {
  editor = new ScreenEditor(picker);
  return (id: string) => editor.screens.find(s => s.id === id);
}

class ScreenEditor {
  private picker: HTMLSelectElement;
  dialog = document.querySelector<HTMLDialogElement>("#editor")!;
  saved = this.dialog.querySelector<HTMLSelectElement>("#saved-screen")!;
  folder = this.dialog.querySelector<HTMLInputElement>("#folder")!;
  name = this.dialog.querySelector<HTMLInputElement>("#screen-name")!;
  rows = this.dialog.querySelector<HTMLElement>("#rules")!;
  groups = this.dialog.querySelector<HTMLElement>("#measure-groups")!;
  catalog = this.dialog.querySelector<HTMLElement>("#measures")!;
  search = this.dialog.querySelector<HTMLInputElement>("#measure-search")!;
  form = this.dialog.querySelector<HTMLFormElement>("#criterion")!;
  count = this.dialog.querySelector<HTMLElement>("#screen-count")!;
  save = this.dialog.querySelector<HTMLButtonElement>("#save-screen")!;
  copy = this.dialog.querySelector<HTMLButtonElement>("#copy-screen")!;
  stars = key + ":stars";
  screens: SavedScreen[] = [];
  measures: Choice[] = [];
  rules: Rule[] = [];
  favorites = new Set<string>();
  group = "ratings";
  revision = 0;
  editing = "";
  original = "";
  snapshot = () => JSON.stringify([this.name.value, this.folder.value, this.rules]);
  discard = () => (this.snapshot() === this.original && !this.form.childElementCount) || confirm("Discard unsaved screen changes?");

  constructor(picker: HTMLSelectElement) {
    this.picker = picker;
    this.refresh();
    own.on(key, () => {
      if (this.refresh()) document.dispatchEvent(new Event("screens-changed"));
    });
    this.dialog.onclose = () => { this.revision++; };
    this.search.oninput = () => this.browse();
    this.saved.onchange = () => {
      if (this.discard()) this.edit();
      else this.saved.value = this.editing;
    };
    this.dialog.querySelector<HTMLButtonElement>("#cancel-screen")!.onclick = () => this.dialog.close();
    this.dialog.onkeydown = e => {
      if (e.key === "Escape") {
        e.preventDefault();
        if (e.target === this.search && this.search.value) {
          this.search.value = "";
          this.browse();
        } else if (this.form.childElementCount) this.reset();
        else if (this.discard()) this.dialog.close();
      }
    };
    this.save.onclick = () => this.store(false);
    this.copy.onclick = () => this.store(true);
  }

  store(copy: boolean) {
    const name = this.name.value.trim(), folder = this.folder.value.trim();
    if (!name || !folder) return alert("Enter a folder and screen name.");
    if (!this.rules.length) return alert("Add at least one rule.");
    const id = !copy && this.editing || "screen-" + crypto.randomUUID();
    const item = { id, folder, name, rules: this.rules };
    if (this.commit(this.editing, item)) this.dialog.close();
  }

  async open(id: string, folder?: string) {
    if (this.dialog.open && !this.discard()) return;
    if (!this.refresh()) return;
    try {
      this.measures = [...(await api<Measure[]>("measures")).filter(m => m.kind !== "text"), IN_LISTS];
      this.favorites = new Set(JSON.parse(own.getItem(this.stars) ?? "[]"));
    } catch {
      return alert("Could not load measures or favourites.");
    }
    this.saved.value = this.screens.find(s => s.id === id)?.id ?? "";
    this.edit(folder);
    if (!this.dialog.open) this.dialog.show();
    this.name.focus();
  }

  ruleEditor(m: Choice, index = -1) {
    this.copy.disabled = this.save.disabled = true;
    this.save.textContent = "Finish rule first";
    editCriterion(this.form, m, this.rules[index], { count: this.rules.length, sources: sourcesBut(this.saved.value), cancel: () => this.reset(), apply: rule => {
      if (index < 0) this.rules.push(rule);
      else this.rules[index] = rule;
      this.reset();
      this.render();
    }});
    this.form.scrollIntoView({ block: "nearest" });
  }

  reset() {
    this.form.replaceChildren();
    this.copy.disabled = this.save.disabled = false;
    this.save.textContent = "Save";
  }

  browse() {
    this.groups.replaceChildren();
    const query = this.search.value.trim().toLowerCase();
    const starred = (m: Choice) => this.favorites.has(m.id);
    const belongs = (m: Choice, id: string) => id === "stars" ? starred(m) : m.group === id;
    for (const [id, label] of Object.entries({ stars: "★ Favourites", ...GROUPS_HERE })) {
      const used = this.rules.filter(r => this.measures.some(m => m.id === r.measure && belongs(m, id))).length;
      const button = el("button", label, { "aria-pressed": String(!query && this.group === id) });
      button.append(el("span", String(used)));
      button.onclick = () => { this.group = id; this.search.value = ""; this.browse(); };
      this.groups.append(button);
    }
    this.catalog.replaceChildren();
    for (const m of this.measures) {
      if (query ? ![m.name, m.short, GROUPS_HERE[m.group]].join(" ").toLowerCase().includes(query) : !belongs(m, this.group)) continue;
      const row = el("div");
      const star = el("button", starred(m) ? "★" : "☆", {
        "aria-label": "Favourite " + m.name, "aria-pressed": String(starred(m)),
      });
      star.onclick = () => {
        const next = new Set(this.favorites);
        if (starred(m)) next.delete(m.id);
        else next.add(m.id);
        try {
          own.setItem(this.stars, JSON.stringify([...next]));
          this.favorites = next;
        } catch {
          return alert("Could not save favourites.");
        }
        this.browse();
      };
      const choose = el("button", m.name);
      choose.onclick = () => this.ruleEditor(m);
      row.append(star, choose);
      this.catalog.append(row);
    }
    if (!this.catalog.childElementCount) this.catalog.append(el("p", query ? "No matching measures." : "Star a measure to keep it here."));
  }

  async preview() {
    const id = ++this.revision;
    this.count.textContent = "Counting…";
    try {
      const result = await evaluateScreen(this.rules, [], () => this.revision === id && this.dialog.open, this.saved.value ? [this.saved.value] : []);
      if (this.revision !== id) return;
      this.count.textContent = result.asOf ? `${result.rows.length.toLocaleString()} of ${result.total.toLocaleString()} · ${result.asOf}` : "Waiting for prices";
      const few = scarce(result);
      this.rows.querySelectorAll("output").forEach((out, i) => {
        out.textContent = few.has(i) ? "no data" : result.after[i].toLocaleString();
        out.title = few.has(i) ? `Known for ${result.known[i]} of ${result.total.toLocaleString()} stocks` : "Stocks left";
      });
    } catch (error) {
      if (this.revision === id) this.count.textContent = (error as Error).message;
    }
  }

  render() {
    this.browse();
    this.rows.replaceChildren();
    this.rules.forEach((rule, i) => {
      const line = el("li");
      const edit = el("button", describe(rule));
      edit.onclick = () => {
        const m = this.measures.find(m => m.id === rule.measure)!;
        this.group = m.group;
        this.search.value = "";
        this.browse();
        this.ruleEditor(m, i);
      };
      const drop = el("button", "×", { "aria-label": "Remove " + describe(rule) });
      drop.onclick = () => { this.rules.splice(i, 1); this.reset(); this.render(); };
      line.append(edit, el("output", "…", { title: "Stocks left" }), drop);
      this.rows.append(line);
    });
    if (!this.rules.length) this.rows.append(el("li", "Choose a measure to add a rule."));
    void this.preview();
  }

  edit(folder?: string) {
    const item = this.screens.find(s => s.id === this.saved.value);
    this.name.value = item?.name ?? "";
    this.folder.value = item?.folder ?? folder ?? "My screens";
    this.copy.hidden = !item;
    this.rules = structuredClone(item?.rules ?? []);
    this.editing = this.saved.value;
    this.original = this.snapshot();
    this.search.value = "";
    this.group = this.measures.find(m => m.id === this.rules[0]?.measure)?.group ?? "ratings";
    this.reset();
    this.render();
  }

  refresh() {
    try {
      const editing = this.saved.value;
      this.screens = readScreens();
      const current = this.picker.value;
      groupScreens(this.picker, this.screens);
      this.picker.value = current;
      groupScreens(this.saved, this.screens);
      this.saved.value = editing;
      this.dialog.querySelector("#folders")!.replaceChildren(...[...new Set(this.screens.map(s => s.folder))].map(f => new Option(f, f)));
      return true;
    } catch {
      alert("Cannot read saved screens in this browser.");
      return false;
    }
  }

  commit(id: string, item?: SavedScreen) {
    const active = this.picker.value;
    try {
      const all = storedScreens(own.getItem(key));
      const next = all.filter(s => s.id !== (item?.id ?? id));
      if (item) {
        const resting = all.find(s => s.id === id)?.resting;
        if (next.some(s => s.rules.length && s.folder === item.folder && s.name === item.name)) {
          alert("Name already used in this folder.");
          return false;
        }
        next.push(resting ? { ...item, resting } : item);
      }
      own.setItem(key, JSON.stringify(next));
    } catch {
      alert("Could not save screens. Check browser storage.");
      return false;
    }
    this.refresh();
    lastScreenDates.delete(item?.id ?? id);
    document.dispatchEvent(new Event("screens-changed"));
    if (item || active === id) {
      this.picker.value = item?.id ?? "";
      this.picker.dispatchEvent(new Event("change"));
    }
    return true;
  }
}
