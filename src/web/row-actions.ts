// What can be done with many rows of the table at once: flag them, put them into a list, copy them.
// Nothing asks first; what was done is said over the table, with Undo for a while.
import { isGroup } from "../shared/industry.ts";
import { choice, onMenu, openMenu, type Spot } from "./context-menu.ts";
import { $ } from "./dom.ts";
import { chip, COLORS, nameOf, type Flags } from "./flags.ts";
import { el } from "./format.ts";
import type { Change } from "./list-changes.ts";
import type { makeLists } from "./lists.ts";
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
type Symbols = readonly string[];

const stocks = (symbols: Symbols) => (symbols.length === 1 ? symbols[0]! : `${symbols.length} stocks`);
const under = (button: Element): Spot => {
  const { left, bottom } = button.getBoundingClientRect();
  return { x: left, y: bottom + 2 };
};

function flagging({ flags, showing, again }: Page) {
  /** Shows the flagged stocks anew, if they're in the table and some have no flag now. */
  function set(next: ReadonlyMap<string, number>, text: string) {
    const back = flags.set(next), redraw = () => { if (showing() === "flagged") again(); };
    if ([...next.values()].includes(0)) redraw();
    say(text, () => { back(); redraw(); });
  }
  const none = (symbols: Symbols, text: string) => set(new Map(symbols.map((s) => [s, 0])), text);
  const all = (symbols: Symbols, flag: number) => symbols.every((s) => flags.of(s) === flag);

  /** The flag that all of them have is taken off, as with one stock. */
  function put(symbols: Symbols, flag: number) {
    if (!flag || all(symbols, flag)) none(symbols, `No flag on ${stocks(symbols)}`);
    else set(new Map(symbols.map((s) => [s, flag])), `Flag ${nameOf(flag)} on ${stocks(symbols)}`);
  }

  const lines = (symbols: Symbols) => [
    ...COLORS.map(([name], i) => {
      const line = choice(name, () => put(symbols, i + 1), chip(i + 1));
      line.setAttribute("role", "menuitemcheckbox");
      line.setAttribute("aria-checked", String(all(symbols, i + 1)));
      return line;
    }),
    ...(symbols.some((s) => flags.of(s)) ? [choice("No flag", () => put(symbols, 0))] : []),
  ];

  /** To remove the flags in one colour, or all. */
  function removing() {
    const flagged = flags.all();
    const line = (name: string, symbols: Symbols, flag?: number) =>
      choice(`Remove ${name} (${symbols.length})`, () => none(symbols, `Removed ${name} from ${stocks(symbols)}`), flag ? chip(flag) : undefined);
    const colours = COLORS.flatMap(([name], i) => {
      const own = flagged.filter((s) => flags.of(s) === i + 1);
      return own.length ? [line(name, own, i + 1)] : [];
    });
    return [line("all flags", flagged), ...colours];
  }
  return { put, lines, removing };
}

function listing({ lists, showing }: Page) {
  const told = (change: Change | null, text: string) => { if (change) say(text, change.count ? change.undo : undefined); };
  const now = () => (showing() === "list" ? lists.all().find((l) => l.id === lists.now()) : undefined);

  async function add(symbols: Symbols, id: number, name: string) {
    const change = await lists.put(id, symbols, true), already = symbols.length - (change?.count ?? 0);
    told(change, change?.count ? `Added to “${name}”: ${change.count}${already ? `, and ${already} already there` : ""}` : `Already in “${name}”: ${stocks(symbols)}`);
  }
  async function addToNew(symbols: Symbols) {
    const change = await lists.make(symbols);
    told(change, `New list “${change?.name}” with ${stocks(symbols)}`);
  }
  const choose = (at: Spot, symbols: Symbols) => openMenu(at, `Add ${stocks(symbols)} to a list`, [
    ...lists.all().filter((l) => l.id !== now()?.id).map(({ id, name }) => choice(name, () => void add(symbols, id, name))),
    choice("New list…", () => void addToNew(symbols)),
  ]);

  return (symbols: Symbols) => {
    const open = now();
    return [
      choice("Add to a list…", (at) => choose(at, symbols)),
      ...(open ? [choice(`Take off “${open.name}”`, () => void lists.put(open.id, symbols, false).then((change) => told(change, `Taken off “${open.name}”: ${stocks(symbols)}`)))] : []),
    ];
  };
}

async function copy(symbols: Symbols) {
  try {
    await navigator.clipboard.writeText(symbols.join(", "));
    say(`Copied: ${stocks(symbols)}`);
  } catch { alert("The browser didn't let the symbols be copied."); }
}

export function makeRowActions(table: HTMLElement, page: Page) {
  const flags = flagging(page), linesOfLists = listing(page);
  const many = el("button", "", { type: "button", "aria-haspopup": "menu", title: "Flag them, add them to a list, copy them" });
  const none = el("button", "×", { type: "button", title: "Select none (Esc)", "aria-label": "Select none" });
  const unflag = el("button", "Remove flags…", { type: "button", "aria-haspopup": "menu" });
  const selection = el("span", "", { id: "selection" });
  selection.append(many, none);
  $("#row-count").after(selection, unflag);

  const menu = (at: Spot, symbols: Symbols) => openMenu(at, stocks(symbols), [
    el("strong", stocks(symbols)), ...flags.lines(symbols), ...linesOfLists(symbols),
    choice(symbols.length === 1 ? "Copy symbol" : "Copy symbols", () => void copy(symbols)),
  ]);
  many.onclick = () => menu(under(many), page.picked());
  none.onclick = page.clear;
  unflag.onclick = () => openMenu(under(unflag), "Remove flags", flags.removing());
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
      if (symbols.length) flags.put(symbols, flag);
      return symbols.length > 0;
    },
  };
}
