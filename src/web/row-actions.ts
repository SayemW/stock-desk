// What can be done with many rows of the table at once: the buttons over the table, the right-click and the
// keys that lead to it. The menus themselves are in row-menu.ts, fetched at the first use.
import { isGroup } from "../shared/industry.ts";
import type { AlertStore } from "./alert-store.ts";
import { onMenu, type Spot } from "./context-menu.ts";
import { $ } from "./dom.ts";
import type { Flags } from "./flags.ts";
import { el } from "./format.ts";
import type { makeLists } from "./lists.ts";
import { loadLater } from "./build.ts";

export interface Page {
  flags: Flags;
  lists: ReturnType<typeof makeLists>;
  alerts: AlertStore;
  /** The rows selected, in the order shown. */
  picked(): string[];
  clear(): void;
  /** Whether a list is in the table, all flagged stocks, or something else. */
  showing(): "list" | "flagged" | "other";
  /** Puts all flagged stocks into the table again. */
  again(): void;
}

type Menus = ReturnType<typeof import("./later.ts").rowMenu>;

const under = (button: Element): Spot => {
  const { left, bottom } = button.getBoundingClientRect();
  return { x: left, y: bottom + 2 };
};

export function makeRowActions(table: HTMLElement, page: Page) {
  let made: Menus | undefined;
  async function menus(act: (all: Menus) => void) {
    try { made ??= (await loadLater()).rowMenu(page); }
    // After an update of the app the file has another name.
    catch { return alert("This couldn't be loaded. Please reload the page."); }
    act(made);
  }
  const many = el("button", "", { type: "button", "aria-haspopup": "menu", title: "Flag them, add them to a list, set an alert, copy them" });
  const none = el("button", "×", { type: "button", title: "Select none (Esc)", "aria-label": "Select none" });
  const unflag = el("button", "Remove flags…", { type: "button", "aria-haspopup": "menu" });
  const selection = el("span", "", { id: "selection" });
  selection.append(many, none);
  $("#row-count").after(selection, unflag);

  const menu = (at: Spot, symbols: string[]) => void menus((all) => all.open(at, symbols));
  many.onclick = () => menu(under(many), page.picked());
  none.onclick = page.clear;
  unflag.onclick = () => void menus((all) => all.remove(under(unflag)));
  onMenu(table, (at, on) => {
    const symbol = on.closest("tr")?.dataset.symbol, picked = page.picked();
    if (!symbol || isGroup(symbol)) return false;
    // A row beside the selection is meant by itself.
    menu(at, picked.includes(symbol) ? picked : [symbol]);
    return true;
  });

  /** Brings the buttons beside the table's name up to date. */
  function show() {
    const count = page.picked().length;
    // So that a key's flag is there at once.
    if (count && !made) loadLater().catch(() => {});
    selection.hidden = !count;
    many.textContent = `${count} selected ▾`;
    unflag.hidden = page.showing() !== "flagged" || !page.flags.all().length;
  }
  show();
  return {
    show,
    /** A key's flag for the rows selected. Whether there were any. */
    flagPicked(flag: number) {
      const symbols = page.picked();
      if (symbols.length) void menus((all) => all.put(symbols, flag));
      return symbols.length > 0;
    },
  };
}
