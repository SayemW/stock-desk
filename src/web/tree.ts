// What fills the table, under three tabs: screens, lists and reports. The two pickers load and select;
// this shows what is in them, also when the editor changes a folder.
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
  /** What only makes sense for the open list. */
  ofList: readonly HTMLElement[];
  newScreen(): void;
}

export function makeTree({ root, name, lists, reports, ofList, newScreen }: Places) {
  let tab = kept(TAB, (value) => TABS.find((t) => t === value), "Lists");
  let shown: Shown | null = null;
  const folded = new Set(kept(FOLDED, (value) => (Array.isArray(value) ? value.map(String) : undefined), []));
  const bar = el("div", "", { role: "tablist", "aria-label": "What fills the table" });
  const search = el("input", "", { type: "search", placeholder: "Find…" });
  const content = el("div", "", { role: "tabpanel" });
  root.append(bar, search, content);

  const choose = (next: Tab) => {
    if (next !== tab) search.value = "";
    tab = next;
    localStorage.setItem(TAB, JSON.stringify(tab));
    draw();
  };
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
    choose(TABS.at((TABS.indexOf(tab) + by) % TABS.length)!);
    tabs[TABS.indexOf(tab)]!.focus();
  };

  const isOpen = ({ option, picker }: Entry) => option.selected && (picker === reports || !reports.value);

  function row(entry: Entry) {
    const { option, picker } = entry, button = el("button", option.text, { title: option.text });
    if (isOpen(entry)) button.setAttribute("aria-current", "true");
    button.disabled = picker.disabled;
    button.onclick = () => {
      picker.value = option.value;
      picker.dispatchEvent(new Event("change"));
      // Drawing again replaced the button that was pressed.
      content.querySelector<HTMLElement>("[aria-current]")?.focus({ preventScroll: true });
    };
    return button;
  }

  function folder(title: string, entries: readonly Entry[], searching: boolean) {
    const group = el("details"), summary = el("summary", title);
    group.open = searching || !folded.has(title);
    summary.onclick = () => {
      if (searching) return;
      if (group.open) folded.add(title);
      else folded.delete(title);
      localStorage.setItem(FOLDED, JSON.stringify([...folded]));
    };
    group.append(summary, ...entries.map(row));
    return group;
  }

  function nothing() {
    if (tab !== "Screens") return [el("small", "None yet")];
    const add = el("button", "New screen…");
    add.onclick = newScreen;
    return [add];
  }

  function draw() {
    const all = entriesOf(lists, reports), open = all.find(isOpen);
    const now = open ? { key: `${open.picker.id} ${open.option.value}`, tab: open.tab } : null;
    tab = tabToShow(tab, shown, now);
    shown = now ?? shown;
    name.title = name.textContent = open?.option.text ?? "";
    for (const item of ofList) item.hidden = open?.picker !== lists;
    tabs.forEach((button, i) => {
      button.setAttribute("aria-selected", String(TABS[i] === tab));
      button.tabIndex = TABS[i] === tab ? 0 : -1;
    });
    const under = all.filter((e) => e.tab === tab);
    search.hidden = under.length < MANY;
    search.setAttribute("aria-label", `Find in ${tab.toLowerCase()}`);
    const query = search.hidden ? "" : search.value.trim().toLowerCase();
    const found = under.filter((e) => `${e.folder} ${e.option.text}`.toLowerCase().includes(query));
    content.setAttribute("aria-label", tab);
    content.replaceChildren(...[...Map.groupBy(found, (e) => e.folder)].flatMap(([title, entries]): HTMLElement[] =>
      (title ? [folder(title, entries, !!query)] : entries.map(row))));
    if (!under.length) content.append(...nothing());
    else if (!found.length) content.append(el("small", "No matches"));
  }

  const observer = new MutationObserver(draw);
  for (const picker of [lists, reports]) {
    observer.observe(picker, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    picker.addEventListener("change", draw);
  }
  search.oninput = draw;
  draw();
}
