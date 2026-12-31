import { choice, onMenu, openMenu, type Spot } from "./context-menu.ts";
import { el } from "./format.ts";
import type { makeLists } from "./lists.ts";
import { changeScreen, openScreen, readScreens, type SavedScreen } from "./screen-list.ts";
import { say } from "./undo.ts";

type Lists = ReturnType<typeof makeLists>;

/** Type in the tree. Escape or leaving an empty field cancels. */
function inline(row: HTMLElement, label: string, initial: string, save: (text: string) => void) {
  const input = el("input", "", { "aria-label": label, placeholder: label, maxlength: "60" });
  input.value = initial;
  if (label === "Folder") {
    input.setAttribute("list", "folders");
    input.maxLength = 40;
  }
  const before = [...row.childNodes];
  row.replaceChildren(input);
  input.focus();
  input.select();
  function finish(cancel: boolean) {
    input.onblur = null;
    const value = input.value.trim();
    row.replaceChildren(...before);
    if (!cancel && value) save(value);
    if (!before.length) row.remove();
    else row.querySelector("button")?.focus({ preventScroll: true });
  }
  input.onblur = () => finish(false);
  input.onkeydown = event => {
    if (event.isComposing || !["Enter", "Escape"].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    finish(event.key === "Escape");
  };
}

export function addList(content: HTMLElement, lists: Lists) {
  if (lists.picker.disabled) return;
  const row = el("div");
  content.prepend(row);
  inline(row, "New list name", "", name => void lists.create(name));
}

function removeList(lists: Lists, id: string, name: string) {
  if (lists.picker.options.length <= 1) return alert("Keep at least one list.");
  // Wait for Undo before deleting, so rules referring to this list keep their IDs.
  lists.hide(id, true);
  let waiting = true;
  const settle = () => {
    if (waiting) void lists.remove(id);
    waiting = false;
    window.removeEventListener("pagehide", settle);
  };
  window.addEventListener("pagehide", settle);
  say("Deleted " + name, () => {
    if (waiting) lists.hide(id, false);
    waiting = false;
    settle();
  }, settle);
}

function screenChoices(row: HTMLElement, screen: SavedScreen, lists: Lists) {
  const { id, folder, name } = screen;
  return [
    choice("Edit rules", () => openScreen(id)),
    choice("Move to folder", () => inline(row, "Folder", folder, next => changeScreen(id, { ...screen, folder: next }))),
    choice("Delete", () => {
      const reports = document.querySelector<HTMLSelectElement>("#reports")!;
      const wasOpen = reports.value === id, list = lists.picker.value;
      if (changeScreen(id)) say("Deleted " + name, () => {
        changeScreen(id, screen, wasOpen && !reports.value && lists.picker.value === list);
      });
    }),
  ];
}

function offer(row: HTMLElement, button: HTMLButtonElement, show: (spot: Spot) => void) {
  const more = el("button", "⋯", { class: "tree-action", "aria-haspopup": "menu", "aria-label": "More for " + button.title });
  more.onclick = () => {
    const { left, bottom } = more.getBoundingClientRect();
    show({ x: left, y: bottom });
  };
  row.append(more);
  onMenu(row, (at, on) => {
    if (on instanceof HTMLInputElement) return false;
    show(at);
  });
}

export function editable(button: HTMLButtonElement, id: string, lists: Lists, isScreen: boolean) {
  const row = el("div", "", { class: "tree-entry" });
  row.append(button);
  const screen = () => isScreen ? readScreens().find(s => s.id === id) : undefined;
  const edit = (duplicate = false) => {
    const item = screen();
    const original = button.title;
    const start = duplicate ? original.slice(0, 55) + " copy" : original;
    inline(row, duplicate ? "Copy name" : "Rename", start, name => {
      if (item) changeScreen(id, { ...item, id: duplicate ? "screen-" + crypto.randomUUID() : id, name });
      else if (!isScreen) void (duplicate ? lists.create(name, id) : lists.rename(id, name));
    });
  };
  button.onkeydown = e => {
    if (e.key === "F2") { e.preventDefault(); edit(); }
  };
  button.ondblclick = () => edit();
  offer(row, button, at => {
    if (button.disabled) return;
    const item = screen();
    const lines = [
      choice("Open", () => button.click()),
      choice("Rename", () => edit()),
      choice("Duplicate", () => edit(true)),
    ];
    if (item) lines.push(...screenChoices(row, item, lists));
    else if (!isScreen) lines.push(choice("Delete", () => removeList(lists, id, button.title)));
    openMenu(at, button.title, lines);
  });
  return row;
}
