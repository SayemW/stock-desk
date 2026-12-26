import { loadLater } from "./build.ts";
import type { ScreenEditor } from "./screens.ts";
import { own } from "./keep.ts";
import { key, readScreens, restingOf, storedScreens, type SavedScreen } from "./stored-screens.ts";
import { el } from "./format.ts";

export { readScreens, type SavedScreen } from "./stored-screens.ts";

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

let picker: HTMLSelectElement;
let screens: SavedScreen[] = [];

let editor: ScreenEditor | undefined;
export function openScreen(id = "", folder?: string) {
  void loadLater().then(all => (editor ??= new all.ScreenEditor()).open(id, folder))
    .catch(() => alert("Could not open the screen editor. Reload the page to try again."));
}

function refresh() {
  try {
    screens = readScreens();
    const current = picker.value;
    groupScreens(picker, screens);
    picker.value = current;
    document.querySelector("#folders")!.replaceChildren(...[...new Set(screens.map(s => s.folder))].map(f => new Option(f, f)));
    document.dispatchEvent(new Event("screens-changed"));
  } catch {
    alert("Cannot read saved screens in this browser.");
  }
}

export function setupScreens(select: HTMLSelectElement) {
  picker = select;
  refresh();
  own.on(key, refresh);
  return (id: string) => screens.find(s => s.id === id);
}

export function changeScreen(id: string, item?: SavedScreen, open = false) {
  const active = picker.value;
  try {
    const all = storedScreens(own.getItem(key));
    const next = all.filter(s => s.id !== (item?.id ?? id));
    if (item) {
      const resting = restingOf(all.find(s => s.id === id), open);
      if (next.some(s => s.rules.length && s.folder === item.folder && s.name === item.name)) {
        alert("Name already used in this folder.");
        return false;
      }
      next.push(resting.length ? { ...item, resting } : item);
    }
    own.setItem(key, JSON.stringify(next));
  } catch {
    alert("Could not save screens. Check browser storage.");
    return false;
  }
  refresh();
  lastScreenDates.delete(item?.id ?? id);
  if (open || active === id || (item && item.id !== id)) {
    picker.value = item?.id ?? "";
    picker.dispatchEvent(new Event("change"));
  }
  return true;
}
