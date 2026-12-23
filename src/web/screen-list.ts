// The saved screens in the page's pickers, and the way to their editor, which is fetched when it's first opened.
import { el } from "./format.ts";
import { own } from "./keep.ts";
import type { ScreenEditor } from "./screens.ts";
import { key, readScreens, type SavedScreen } from "./stored-screens.ts";
import { loadLater } from "./build.ts";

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

export function openScreen(id = "") {
  document.dispatchEvent(new CustomEvent("edit-screen", { detail: id }));
}

export function setupScreens(picker: HTMLSelectElement) {
  let screens: SavedScreen[] = [];
  let editor: Promise<ScreenEditor> | null = null;
  function refresh() {
    try {
      screens = readScreens();
    } catch {
      alert("Cannot read saved screens in this browser.");
      return null;
    }
    const current = picker.value;
    groupScreens(picker, screens);
    picker.value = current;
    return screens;
  }
  async function edit(id: string) {
    editor ??= loadLater().then(all => new all.ScreenEditor(picker, refresh));
    try {
      await (await editor).open(id);
    } catch {
      // After an update of the app the file has another name.
      editor = null;
      alert("The editor couldn't be loaded. Please reload the page.");
    }
  }
  refresh();
  own.on(key, () => {
    if (refresh()) document.dispatchEvent(new Event("screens-changed"));
  });
  document.querySelector<HTMLButtonElement>("#screens")!.onclick = () => openScreen(picker.value);
  document.addEventListener("edit-screen", event => void edit((event as CustomEvent<string>).detail));
  return (id: string) => screens.find(s => s.id === id);
}
