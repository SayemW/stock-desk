import { GROUPS, type Measure, type Rule } from "../shared/measure-types.ts";
import { PATTERN_MEASURE, PATTERNS } from "../shared/bases.ts";
import { MAX_RULES } from "../shared/measures.ts";
import { own } from "./keep.ts";
import { decodeRule, describe, evaluateScreen } from "./screen-rules.ts";
import { editCriterion } from "./criterion.ts";
import { api } from "./api.ts";
import { el } from "./format.ts";

export interface SavedScreen {
  id: string;
  folder: string;
  name: string;
  rules: Rule[];
  /** Rules on what is switched off now, to come back with it. A screen with no others isn't shown. */
  resting?: unknown[];
}

const key = "stock-desk:screens";

// Remember the actual response date. A later bulk refresh can change the available session.
export const lastScreenDates = new Map<string, string>();

const rests = (rule: unknown) => !PATTERNS && (rule as Rule | null)?.measure === PATTERN_MEASURE;

/** Every screen in the storage, also one that has only resting rules. */
export function storedScreens(raw: string | null): SavedScreen[] {
  const screens = JSON.parse(raw ?? "[]");
  if (!Array.isArray(screens) || !screens.every(s => s && typeof s.id === "string" &&
    typeof s.name === "string" && typeof s.folder === "string" && Array.isArray(s.rules) && s.rules.length <= MAX_RULES &&
    s.rules.length + (s.resting?.length ?? 0) > 0)) {
    throw new Error("Couldn't read saved screens");
  }
  return screens.map(({ resting: before = [], ...s }) => {
    const all: unknown[] = [...s.rules, ...before], resting = all.filter(rests);
    return { ...s, rules: all.filter((r) => !rests(r)).slice(0, MAX_RULES).map(decodeRule), ...(resting.length ? { resting } : {}) };
  });
}

export function readScreens(): SavedScreen[] {
  return storedScreens(own.getItem(key)).filter((s) => s.rules.length)
    .sort((a, b) => a.folder.localeCompare(b.folder) || a.name.localeCompare(b.name));
}

export function groupScreens(picker: HTMLSelectElement, screens: SavedScreen[]) {
  picker.querySelectorAll("optgroup[data-screens]").forEach(group => group.remove());
  for (const [folder, items] of Map.groupBy(screens, s => s.folder)) {
    const group = el("optgroup", "", { label: folder, "data-screens": "" });
    for (const item of items) group.append(new Option(item.name, item.id));
    picker.append(group);
  }
}

export function openScreen(id = "") {
  document.dispatchEvent(new CustomEvent("edit-screen", { detail: id }));
}

export function setupScreens(picker: HTMLSelectElement) {
  const editor = new ScreenEditor(picker);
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
  remove = this.dialog.querySelector<HTMLButtonElement>("#remove-screen")!;
  stars = key + ":stars";
  screens: SavedScreen[] = [];
  measures: Measure[] = [];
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
    document.querySelector<HTMLButtonElement>("#screens")!.onclick = () => openScreen(this.picker.value);
    document.addEventListener("edit-screen", event => { void this.open((event as CustomEvent).detail); });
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
    this.remove.onclick = () => {
      if (confirm("Delete the selected saved screen?")) this.commit();
    };
    this.save.onclick = () => {
      if (!this.name.value.trim() || !this.folder.value.trim()) return alert("Enter a folder and screen name.");
      if (!this.rules.length) return alert("Add at least one rule.");
      this.commit({ id: this.saved.value || "screen-" + Date.now(), folder: this.folder.value.trim(), name: this.name.value.trim(), rules: this.rules });
    };
  }

  async open(id: string) {
    if (this.dialog.open || !this.refresh()) return;
    try {
      this.measures = (await api<Measure[]>("measures")).filter(m => m.kind !== "text");
      this.favorites = new Set(JSON.parse(own.getItem(this.stars) ?? "[]"));
    } catch {
      return alert("Could not load measures or favourites.");
    }
    this.saved.value = this.screens.find(s => s.id === id)?.id ?? "";
    this.edit();
    this.dialog.show();
    this.name.focus();
  }

  ruleEditor(m: Measure, index = -1) {
    this.save.disabled = true;
    this.save.textContent = "Finish rule first";
    editCriterion(this.form, m, this.rules[index], { count: this.rules.length, cancel: () => this.reset(), apply: rule => {
      if (index < 0) this.rules.push(rule);
      else this.rules[index] = rule;
      this.reset();
      this.render();
    }});
    this.form.scrollIntoView({ block: "nearest" });
  }

  reset() {
    this.form.replaceChildren();
    this.save.disabled = false;
    this.save.textContent = "Save and run";
  }

  browse() {
    this.groups.replaceChildren();
    const query = this.search.value.trim().toLowerCase();
    const starred = (m: Measure) => this.favorites.has(m.id);
    const belongs = (m: Measure, id: string) => id === "stars" ? starred(m) : m.group === id;
    for (const [id, label] of Object.entries({ stars: "★ Favourites", ...GROUPS })) {
      const used = this.rules.filter(r => this.measures.some(m => m.id === r.measure && belongs(m, id))).length;
      const button = el("button", label, { "aria-pressed": String(!query && this.group === id) });
      button.append(el("span", String(used)));
      button.onclick = () => { this.group = id; this.search.value = ""; this.browse(); };
      this.groups.append(button);
    }
    this.catalog.replaceChildren();
    for (const m of this.measures) {
      if (query ? ![m.name, m.short, GROUPS[m.group]].join(" ").toLowerCase().includes(query) : !belongs(m, this.group)) continue;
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
      const result = await evaluateScreen(this.rules, [], () => this.revision === id && this.dialog.open);
      if (this.revision !== id) return;
      this.count.textContent = result.asOf ? `${result.rows.length.toLocaleString()} of ${result.total.toLocaleString()} · ${result.asOf}` : "Waiting for prices";
      this.rows.querySelectorAll("output").forEach((out, i) => out.textContent = result.after[i].toLocaleString());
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

  edit() {
    const item = this.screens.find(s => s.id === this.saved.value);
    this.name.value = item?.name ?? "";
    this.folder.value = item?.folder ?? "My screens";
    this.remove.hidden = !item;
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
      this.screens = readScreens();
      const current = this.picker.value;
      groupScreens(this.picker, this.screens);
      this.picker.value = current;
      groupScreens(this.saved, this.screens);
      this.dialog.querySelector("#folders")!.replaceChildren(...[...new Set(this.screens.map(s => s.folder))].map(f => new Option(f, f)));
      return true;
    } catch {
      alert("Cannot read saved screens in this browser.");
      return false;
    }
  }

  commit(item?: SavedScreen) {
    try {
      const all = storedScreens(own.getItem(key)), next = all.filter(s => s.id !== this.saved.value);
      if (item) {
        const resting = all.find(s => s.id === item.id)?.resting;
        if (resting) item.resting = resting;
        if (next.some(s => s.rules.length && s.folder === item.folder && s.name === item.name)) return alert("Name already used in this folder.");
        next.push(item);
      }
      own.setItem(key, JSON.stringify(next));
    } catch {
      return alert("Could not save screens. Check browser storage.");
    }
    const deleted = this.saved.value;
    const active = this.picker.value;
    this.refresh();
    this.dialog.close();
    if (item) lastScreenDates.delete(item.id);
    document.dispatchEvent(new Event("screens-changed"));
    if (!item && active !== deleted && active === this.picker.value) return;
    this.picker.value = item?.id ?? "";
    this.picker.dispatchEvent(new Event("change"));
  }
}
