// What fills the table, under three tabs: screens, lists and reports. The two pickers load and select;
// this shows what is in them, also when the editor changes a folder.
import { addList, editable } from "./tree-actions.ts";
import { openScreen, readScreens } from "./screen-list.ts";
import { describe } from "./screen-rules.ts";
import type { makeLists } from "./lists.ts";
import { el } from "./format.ts";

export const TABS = ["Screens", "Lists", "Reports"] as const;
export type Tab = (typeof TABS)[number];

interface Entry {
  tab: Tab;
  /** Of a screen; empty for the others. */
  folder: string;
  option: HTMLOptionElement;
  picker: HTMLSelectElement;
}
export interface Shown {
  /** Which entry, by its picker and value; empty before any is loaded. */
  key: string;
  tab: Tab;
}

/** The tab stays as it was chosen, until something under another one fills the table. */
export function tabToShow(kept: Tab, before: Shown | null, now: Shown | null): Tab {
  return before && now && now.key !== before.key ? now.tab : kept;
}

/** With fewer entries than this, looking is quicker than typing. */
const MANY = 12;
const TAB = "tree-tab", FOLDED = "folded-folders";

function kept<T>(name: string, read: (value: unknown) => T | undefined, otherwise: T): T {
  try { return read(JSON.parse(localStorage.getItem(name) ?? "null")) ?? otherwise; }
  catch { return otherwise; }
}

function entriesOf(lists: HTMLSelectElement, reports: HTMLSelectElement): Entry[] {
  const options = (picker: HTMLSelectElement, at: string) => [...picker.querySelectorAll<HTMLOptionElement>(at)].filter((o) => o.value);
  return [
    ...options(lists, "option").map((option): Entry => ({ tab: "Lists", folder: "", option, picker: lists })),
    ...options(reports, ":scope > option").map((option): Entry => ({ tab: "asList" in option.dataset ? "Lists" : "Reports", folder: "", option, picker: reports })),
    ...options(reports, "optgroup[data-screens] > option").map((option): Entry =>
      ({ tab: "Screens", folder: option.parentElement!.getAttribute("label") ?? "", option, picker: reports })),
  ];
}

interface Places {
  /** Where the tabs and what is under them go. */
  root: HTMLElement;
  /** Where the name of what fills the table goes. */
  name: HTMLElement;
  lists: HTMLSelectElement;
  reports: HTMLSelectElement;
  actions: ReturnType<typeof makeLists>;
  summary: HTMLButtonElement;
}

/** The three tabs; the arrow keys go from one to the next. */
function makeTabs(choose: (tab: Tab) => void) {
  const bar = el("div", "", { role: "tablist", "aria-label": "What fills the table" });
  const tabs = TABS.map((title) => {
    const button = el("button", title, { role: "tab" });
    button.onclick = () => choose(title);
    return button;
  });
  bar.append(...tabs);
  bar.onkeydown = (event) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const at = tabs.findIndex((button) => button.tabIndex === 0), next = (at + by + TABS.length) % TABS.length;
    choose(TABS[next]!);
    tabs[next]!.focus();
  };
  const show = (tab: Tab) => tabs.forEach((button, i) => {
    button.setAttribute("aria-selected", String(TABS[i] === tab));
    button.tabIndex = TABS[i] === tab ? 0 : -1;
  });
  return { bar, show };
}

/** Folders of screens; which are folded is kept. */
function makeFolders() {
  const folded = new Set(kept(FOLDED, (value) => (Array.isArray(value) ? value.map(String) : undefined), []));
  return (title: string, inside: readonly HTMLElement[], searching: boolean) => {
    const group = el("details"), summary = el("summary", title);
    group.open = searching || !folded.has(title);
    summary.onclick = () => {
      if (searching) return;
      if (group.open) folded.add(title);
      else folded.delete(title);
      localStorage.setItem(FOLDED, JSON.stringify([...folded]));
    };
    const add = el("button", "+", { class: "tree-action", "aria-label": "New screen in " + title });
    add.onclick = event => {
      event.preventDefault();
      event.stopPropagation();
      openScreen("", title);
    };
    summary.append(add);
    group.append(summary, ...inside);
    return group;
  };
}

function rowOf({ option, picker, tab }: Entry, open: boolean, content: HTMLElement, actions: Places["actions"]) {
  const button = el("button", option.text, { title: option.text, "data-entry": option.value, "data-opens": `${picker.id} ${option.value}` });
  if (open) button.setAttribute("aria-current", "true");
  button.disabled = picker.disabled;
  button.onclick = e => {
    if (e.detail > 1) return;
    picker.value = option.value;
    picker.dispatchEvent(new Event("change"));
    // Drawing again replaced the button that was pressed.
    content.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
  };
  if (tab === "Reports" || "asList" in option.dataset) return button;
  return editable(button, option.value, actions, tab === "Screens");
}

function showRules(summary: HTMLButtonElement, open?: Entry) {
  const screen = open?.tab === "Screens" && readScreens().find(s => s.id === open.option.value);
  summary.hidden = !screen;
  if (!screen) return;
  summary.textContent = screen.rules.map(describe).join("  ·  ") || "Add a rule";
  summary.title = "Edit rules · " + summary.textContent;
  summary.onclick = () => openScreen(screen.id);
}

export function makeTree({ root, name, lists, reports, actions, summary }: Places) {
  let tab = kept(TAB, (value) => TABS.find((t) => t === value), "Lists");
  let shown: Shown | null = null;
  const folder = makeFolders();
  const search = el("input", "", { type: "search", placeholder: "Find…" });
  const content = el("div", "", { role: "tabpanel" });
  const tabs = makeTabs((next) => {
    if (next !== tab) search.value = "";
    tab = next;
    localStorage.setItem(TAB, JSON.stringify(tab));
    draw();
  });
  const line = el("div", "", { class: "tree-tools" });
  const add = el("button", "+ New");
  line.append(search, add);
  root.append(tabs.bar, line, content);
  add.onclick = () => {
    search.value = "";
    draw();
    if (tab === "Screens") openScreen();
    else addList(content, actions);
  };

  const isOpen = ({ option, picker }: Entry) => option.selected && (picker === reports || !reports.value);

  const fill = makeFill({ content, search, add, actions, folder });
  function draw() {
    const all = entriesOf(lists, reports), open = all.find(isOpen);
    const now = open ? { key: `${open.picker.id} ${open.option.value}`, tab: open.tab } : null;
    tab = tabToShow(tab, shown, now);
    shown = now ?? shown;
    name.title = name.textContent = open?.option.text ?? "";
    showRules(summary, open);
    tabs.show(tab);
    fill(tab, all.filter((e) => e.tab === tab), isOpen);
  }

  followPickers([lists, reports], draw);
  search.oninput = draw;
  draw();
}

function followPickers(pickers: HTMLSelectElement[], draw: () => void) {
  const observer = new MutationObserver(draw);
  for (const picker of pickers) {
    observer.observe(picker, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    picker.addEventListener("change", draw);
  }
}

interface Fill {
  content: HTMLElement;
  search: HTMLInputElement;
  add: HTMLButtonElement;
  actions: Places["actions"];
  folder: ReturnType<typeof makeFolders>;
}

function makeFill({ content, search, add, actions, folder }: Fill) {
  let rendered = "";
  return (tab: Tab, under: readonly Entry[], isOpen: (e: Entry) => boolean) => {
    search.hidden = tab === "Reports" && under.length < MANY;
    add.hidden = tab === "Reports";
    add.title = tab === "Screens" ? "New screen" : "New list";
    search.setAttribute("aria-label", `Find in ${tab.toLowerCase()}`);
    const query = search.hidden ? "" : search.value.trim().toLowerCase();
    const found = under.filter((e) => `${e.folder} ${e.option.text}`.toLowerCase().includes(query));
    // Keep the button under the pointer through a first click so dblclick and focus survive.
    const shape = JSON.stringify([tab, query, found.map(e => [e.folder, e.option.value, e.option.text, e.picker.disabled])]);
    if (shape === rendered) {
      const current = found.find(isOpen)?.option.value;
      content.querySelectorAll<HTMLElement>("[data-entry]").forEach(b => {
        if (current === b.dataset.entry) b.setAttribute("aria-current", "true");
        else b.removeAttribute("aria-current");
      });
      return;
    }
    rendered = shape;
    const rows = [...Map.groupBy(found, (e) => e.folder)].flatMap(([title, entries]): HTMLElement[] => {
      const inside = entries.map((e) => rowOf(e, isOpen(e), content, actions));
      return title ? [folder(title, inside, !!query)] : inside;
    });
    content.setAttribute("aria-label", tab);
    content.replaceChildren(...rows);
    if (!under.length) content.append(el("small", "None yet"));
    else if (!found.length) content.append(el("small", "No matches"));
  };
}
