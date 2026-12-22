// What can be done with many rows of the table at once: flag them, put them into a list, copy them.
// Nothing asks first; what was done is said beside the table's name, with Undo for a while.
import { $ } from "./dom.ts";
import { COLORS, item, makeList, nameOf, type Flags } from "./flags.ts";
import { el } from "./format.ts";
import type { Change, makeLists } from "./lists.ts";
import { say } from "./undo.ts";

interface Page {
  flags: Flags;
  lists: ReturnType<typeof makeLists>;
  /** The rows selected, in the order shown. */
  picked(): string[];
  clear(): void;
  /** Whether a list is in the table, all flagged stocks, or something else. */
  showing(): "list" | "flagged" | "other";
  /** Puts all flagged stocks into the table again. */
  again(): void;
}

const stocks = (symbols: readonly string[]) => (symbols.length === 1 ? symbols[0]! : `${symbols.length} stocks`);

export function makeRowActions(page: Page) {
  const { flags, lists } = page, { open, closing } = makeList();
  const many = el("button", "", { type: "button", "aria-haspopup": "dialog", title: "Flag them, add them to a list, copy them" });
  const none = el("button", "×", { type: "button", title: "Select none (Esc)", "aria-label": "Select none" });
  const unflag = el("button", "Remove flags…", { type: "button" });
  const selection = el("span", "", { id: "selection" });
  selection.append(many, none);
  $("#row-count").after(selection, unflag);

  /** Sets flags, says so, and shows the flagged stocks anew if they're in the table and some have no flag now. */
  function set(next: ReadonlyMap<string, number>, text: string) {
    const back = flags.set(next), again = () => { if (page.showing() === "flagged") page.again(); };
    if ([...next.values()].includes(0)) again();
    say(text, () => { back(); again(); });
  }

  /** The flag that all of them have is taken off, as with one stock. */
  function flag(symbols: readonly string[], to: number) {
    const off = !to || symbols.every((s) => flags.of(s) === to);
    set(new Map(symbols.map((s) => [s, off ? 0 : to])), off ? `No flag on ${stocks(symbols)}` : `Flag ${nameOf(to)} on ${stocks(symbols)}`);
  }

  function told(change: Change | null, text: string) {
    if (change) say(text, change.count ? change.undo : undefined);
  }

  async function add(symbols: string[], id: number, name: string) {
    const change = await lists.put(id, symbols, true);
    told(change, change?.count ? `Added to “${name}”: ${change.count} of ${symbols.length}` : `Already in “${name}”: ${stocks(symbols)}`);
  }

  async function addToNew(symbols: string[]) {
    const change = await lists.make(symbols);
    told(change, `New list “${change?.name}” with ${stocks(symbols)}`);
  }

  async function takeOff(symbols: string[], id: number, name: string) {
    told(await lists.put(id, symbols, false), `Taken off “${name}”: ${stocks(symbols)}`);
  }

  async function copy(symbols: string[]) {
    try {
      await navigator.clipboard.writeText(symbols.join(", "));
      say(`Copied: ${stocks(symbols)}`);
    } catch { alert("The browser didn't let the symbols be copied."); }
  }

  const openList = () => (page.showing() === "list" ? lists.all().find((l) => l.id === lists.now()) : undefined);

  function chooseList(at: Element, symbols: string[]) {
    const now = openList();
    open(at, `Add ${stocks(symbols)} to a list`, [
      ...lists.all().filter((l) => l.id !== now?.id).map(({ id, name }) => item(null, name, closing(() => void add(symbols, id, name)))),
      item(null, "New list…", closing(() => void addToNew(symbols))),
    ]);
  }

  function menu(at: Element, symbols: string[]) {
    const now = openList(), all = (n: number) => symbols.every((s) => flags.of(s) === n);
    open(at, `With ${stocks(symbols)}`, [
      ...COLORS.map(([name], i) => item(i + 1, name, closing(() => flag(symbols, i + 1)), all(i + 1))),
      ...(symbols.some((s) => flags.of(s)) ? [item(null, "No flag", closing(() => flag(symbols, 0)))] : []),
      item(null, "Add to a list…", closing(() => chooseList(at, symbols))),
      ...(now ? [item(null, `Take off “${now.name}”`, closing(() => void takeOff(symbols, now.id, now.name)))] : []),
      item(null, symbols.length === 1 ? "Copy symbol" : "Copy symbols", closing(() => void copy(symbols))),
    ]);
  }

  /** Removes the flags in one colour, or all. */
  function offerUnflag() {
    const flagged = flags.all(), remove = (symbols: string[], text: string) => closing(() => set(new Map(symbols.map((s) => [s, 0])), `${text} removed from ${stocks(symbols)}`));
    const colours = COLORS.flatMap(([name], i) => {
      const own = flagged.filter((s) => flags.of(s) === i + 1);
      return own.length ? [item(i + 1, `Remove ${name} (${own.length})`, remove(own, `Flag ${nameOf(i + 1)}`))] : [];
    });
    open(unflag, "Remove flags", [item(null, `Remove all flags (${flagged.length})`, remove(flagged, "Flags")), ...colours]);
  }

  /** Brings the buttons beside the table's name up to date. */
  function show() {
    const count = page.picked().length;
    selection.hidden = !count;
    many.textContent = `${count} selected ▾`;
    unflag.hidden = page.showing() !== "flagged" || !flags.all().length;
  }

  many.onclick = () => menu(many, page.picked());
  none.onclick = page.clear;
  unflag.onclick = offerUnflag;
  show();
  return {
    show, menu,
    /** A key's flag for the rows selected. Whether there were any. */
    flagPicked(to: number) {
      const symbols = page.picked();
      if (symbols.length) flag(symbols, to);
      return symbols.length > 0;
    },
  };
}
