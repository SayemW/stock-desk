import { GROUPS, type Measure, type Rule } from "../shared/measure-types.ts";
import { MAX_RULES } from "../shared/measures.ts";
import { decodeRule, describe, evaluateScreen } from "./screen-rules.ts";
import { editCriterion } from "./criterion.ts";
import { api } from "./api.ts";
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
    typeof s.name === "string" && typeof s.folder === "string" && Array.isArray(s.rules) && s.rules.length > 0 && s.rules.length <= MAX_RULES)) {
    throw new Error("Couldn't read saved screens");
  }
  for (const s of screens) s.rules = s.rules.map(decodeRule);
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

export function openScreen(id = "") {
  document.dispatchEvent(new CustomEvent("edit-screen", { detail: id }));
}

export function setupScreens(picker: HTMLSelectElement) {
  const dialog = document.querySelector<HTMLDialogElement>("#editor")!;
  const saved = dialog.querySelector<HTMLSelectElement>("#saved-screen")!;
  const folder = dialog.querySelector<HTMLInputElement>("#folder")!;
  const name = dialog.querySelector<HTMLInputElement>("#screen-name")!;
  const rows = dialog.querySelector<HTMLElement>("#rules")!;
  const groups = dialog.querySelector<HTMLElement>("#measure-groups")!;
  const catalog = dialog.querySelector<HTMLElement>("#measures")!;
  const search = dialog.querySelector<HTMLInputElement>("#measure-search")!;
  const form = dialog.querySelector<HTMLFormElement>("#criterion")!;
  const count = dialog.querySelector<HTMLElement>("#screen-count")!;
  const save = dialog.querySelector<HTMLButtonElement>("#save-screen")!;
  const remove = dialog.querySelector<HTMLButtonElement>("#remove-screen")!;
  const stars = key + ":stars";
  let screens: SavedScreen[] = [];
  let measures: Measure[] = [];
  let rules: Rule[] = [];
  let favorites = new Set<string>();
  let group = "ratings";
  let revision = 0;

  function ruleEditor(m: Measure, index = -1) {
    save.disabled = true;
    editCriterion(form, m, rules[index], rules.length, rule => {
      if (index < 0) rules.push(rule);
      else rules[index] = rule;
      reset();
      render();
    }, reset);
    form.scrollIntoView({ block: "nearest" });
  }

  function reset() {
    form.replaceChildren();
    save.disabled = false;
  }

  function browse() {
    groups.replaceChildren();
    const query = search.value.trim().toLowerCase();
    const starred = (m: Measure) => favorites.has(m.id);
    const belongs = (m: Measure, id: string) => id === "stars" ? starred(m) : m.group === id;
    for (const [id, label] of Object.entries({ stars: "★ Favourites", ...GROUPS })) {
      const used = rules.filter(r => measures.some(m => m.id === r.measure && belongs(m, id))).length;
      const button = el("button", label, { "aria-pressed": String(!query && group === id) });
      button.append(el("span", String(used)));
      button.onclick = () => { group = id; search.value = ""; browse(); };
      groups.append(button);
    }
    catalog.replaceChildren();
    for (const m of measures) {
      if (query ? ![m.name, m.short, GROUPS[m.group]].join(" ").toLowerCase().includes(query) : !belongs(m, group)) continue;
      const row = el("div");
      const star = el("button", starred(m) ? "★" : "☆", {
        "aria-label": "Favourite " + m.name, "aria-pressed": String(starred(m)),
      });
      star.onclick = () => {
        if (starred(m)) favorites.delete(m.id);
        else favorites.add(m.id);
        browse();
      };
      const choose = el("button", m.name);
      choose.onclick = () => ruleEditor(m);
      row.append(star, choose);
      catalog.append(row);
    }
    if (!catalog.childElementCount) catalog.append(el("p", query ? "No matching measures." : "Star a measure to keep it here."));
  }

  async function preview() {
    const id = ++revision;
    count.textContent = "Counting…";
    try {
      const result = await evaluateScreen(rules, [], () => revision === id && dialog.open);
      if (revision !== id) return;
      count.textContent = result.asOf ? `${result.rows.length.toLocaleString()} of ${result.total.toLocaleString()} · ${result.asOf}` : "Waiting for prices";
      rows.querySelectorAll("output").forEach((out, i) => out.textContent = result.after[i].toLocaleString());
    } catch (error) {
      if (revision === id) count.textContent = (error as Error).message;
    }
  }

  function render() {
    browse();
    rows.replaceChildren();
    rules.forEach((rule, i) => {
      const line = el("li");
      const edit = el("button", describe(rule));
      edit.onclick = () => {
        const m = measures.find(m => m.id === rule.measure)!;
        group = m.group;
        search.value = "";
        browse();
        ruleEditor(m, i);
      };
      const drop = el("button", "×", { "aria-label": "Remove " + describe(rule) });
      drop.onclick = () => { rules.splice(i, 1); reset(); render(); };
      line.append(edit, el("output", "…", { title: "Stocks left" }), drop);
      rows.append(line);
    });
    if (!rules.length) rows.append(el("li", "Choose a measure to add a rule."));
    void preview();
  }

  function edit() {
    const item = screens.find(s => s.id === saved.value);
    name.value = item?.name ?? "";
    folder.value = item?.folder ?? "My screens";
    remove.hidden = !item;
    rules = structuredClone(item?.rules ?? []);
    search.value = "";
    group = measures.find(m => m.id === rules[0]?.measure)?.group ?? "ratings";
    reset();
    render();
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
      if (item) localStorage.setItem(stars, JSON.stringify([...favorites]));
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      return alert("Could not save screens. Check browser storage.");
    }
    const deleted = saved.value;
    const active = picker.value;
    refresh();
    dialog.close();
    if (item) lastScreenDates.delete(item.id);
    document.dispatchEvent(new Event("screens-changed"));
    if (!item && active !== deleted && active === picker.value) return;
    picker.value = item?.id ?? "";
    picker.dispatchEvent(new Event("change"));
  }

  refresh();
  dialog.onclose = () => { revision++; };
  search.oninput = browse;
  document.querySelector<HTMLButtonElement>("#screens")!.onclick = () => openScreen(picker.value);
  document.addEventListener("edit-screen", async event => {
    if (dialog.open || !refresh()) return;
    try {
      measures = (await api<Measure[]>("measures")).filter(m => m.kind !== "text");
      favorites = new Set(JSON.parse(localStorage.getItem(stars) ?? "[]"));
    } catch {
      return alert("Could not load measures or favourites.");
    }
    saved.value = screens.find(s => s.id === (event as CustomEvent).detail)?.id ?? "";
    edit();
    dialog.show();
    name.focus();
  });
  saved.onchange = edit;
  dialog.querySelector<HTMLButtonElement>("#cancel-screen")!.onclick = () => dialog.close();
  dialog.onkeydown = e => {
    if (e.key === "Escape") {
      if (form.childElementCount) reset();
      else dialog.close();
    }
  };
  remove.onclick = () => {
    if (confirm("Delete the selected saved screen?")) commit();
  };
  save.onclick = () => {
    if (!name.value.trim() || !folder.value.trim()) return alert("Enter a folder and screen name.");
    if (!rules.length) return alert("Add at least one rule.");
    commit({ id: saved.value || "screen-" + Date.now(), folder: folder.value.trim(), name: name.value.trim(), rules });
  };
  return (id: string) => screens.find(s => s.id === id);
}
