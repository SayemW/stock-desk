// Flags in five colours that one puts on stocks, kept in the browser. Each has its number too, so nobody has to tell colours apart.
import { el } from "./format.ts";
import { own } from "./keep.ts";

export const COLORS = [["red", "#c0392b"], ["orange", "#b45309"], ["green", "#2e7d32"], ["blue", "#1f5fae"], ["purple", "#7b3fa0"]] as const;
const KEPT = "stock-flags";
/** One colour's number, any flag, none, or no filter. */
export type Filter = number | "any" | "none" | null;

/** The flags by symbol; anything else in the storage is passed over. */
export function readFlags(raw: string | null): Map<string, number> {
  try {
    const saved: unknown = JSON.parse(raw ?? "null");
    if (saved && typeof saved === "object") return new Map(Object.entries(saved).filter(([, flag]) => Number.isInteger(flag) && flag >= 1 && flag <= COLORS.length));
  } catch { /* No flags, then. */ }
  return new Map();
}

/** Which flags there are and which rows they let through. */
export function flagStore(raw: string | null) {
  let flags = readFlags(raw), filter: Filter = null;
  /** Flagged anew since the filter was chosen: they stay, or a stock would vanish while one works through the list. */
  const staying = new Set<string>();
  const fits = (flag: number | undefined) => filter === null || (filter === "any" ? !!flag : filter === "none" ? !flag : flag === filter);
  return {
    of: (symbol: string) => flags.get(symbol) ?? null,
    /** Every flagged stock: by flag, then by symbol. */
    all: () => [...flags].sort((a, b) => a[1] - b[1] || a[0].localeCompare(b[0])).map(([symbol]) => symbol),
    get filter() { return filter; },
    text: () => JSON.stringify(Object.fromEntries(flags)),
    shows: (symbol: string) => fits(flags.get(symbol)) || staying.has(symbol),
    /** The same flag again takes it off, and so does 0. */
    put(symbol: string, flag: number) {
      if (fits(flags.get(symbol))) staying.add(symbol);
      if (!flag || flags.get(symbol) === flag) flags.delete(symbol);
      else flags.set(symbol, flag);
    },
    /** Just these flags, 0 for none, whatever was there. Gives what they were, to put back. */
    set(next: ReadonlyMap<string, number>) {
      const before = new Map([...next.keys()].map((symbol) => [symbol, flags.get(symbol) ?? 0]));
      for (const [symbol, flag] of next) {
        if (fits(flags.get(symbol))) staying.add(symbol);
        if (flag) flags.set(symbol, flag);
        else flags.delete(symbol);
      }
      return before;
    },
    choose(next: Filter) {
      filter = next;
      staying.clear();
    },
    /** Another list in the table. */
    settle: () => staying.clear(),
    /** What another tab has kept meanwhile. */
    replace(next: string | null) { flags = readFlags(next); },
  };
}

/** What the table lets the flags do. */
interface Hooks {
  /** The rows of the open list or report, whatever the filter leaves of them. */
  symbols(): string[];
  /** Another filter, or other flags. */
  redraw(): void;
  sort(): void;
}

export const nameOf = (flag: number) => `${flag} ${COLORS[flag - 1]![0]}`;

export function chip(flag: number | null) {
  const mark = el("span", flag ? String(flag) : "", { class: "flag" });
  if (flag) mark.style.background = COLORS[flag - 1]![1];
  return mark;
}

function item(flag: number | null, text: string, act: () => void, chosen?: boolean) {
  const button = el("button", "", { type: "button", ...(chosen !== undefined && { "aria-pressed": String(chosen) }) });
  if (flag) button.append(chip(flag));
  button.append(text);
  button.onclick = act;
  return button;
}

/** The one small list that opens under whatever was clicked. */
function makeList() {
  const box = el("div", "", { class: "flags", popover: "auto", role: "dialog" });
  document.body.append(box);
  return {
    open(at: Element, label: string, items: HTMLElement[]) {
      box.setAttribute("aria-label", label);
      box.replaceChildren(...items);
      box.showPopover();
      const { left, bottom, top } = at.getBoundingClientRect(), { width, height } = box.getBoundingClientRect();
      box.style.left = `${Math.max(4, Math.min(left, innerWidth - width - 4))}px`;
      box.style.top = `${bottom + height + 6 > innerHeight ? Math.max(4, top - height - 2) : bottom + 2}px`;
      items[0]!.focus();
    },
    /** Closes it, then acts. */
    closing: (act: () => void) => () => { box.hidePopover(); act(); },
  };
}

/** Changes flags, keeps them and shows them. */
function changing(store: ReturnType<typeof flagStore>, redraw: () => void) {
  function save() {
    try { own.setItem(KEPT, store.text()); }
    catch { alert("Could not save flags in this browser."); }
    redraw();
  }
  /** Many at once. Gives what takes it back. */
  function set(next: ReadonlyMap<string, number>): () => void {
    const before = store.set(next);
    save();
    return () => void set(before);
  }
  return {
    set,
    put(symbol: string, flag: number) {
      if (!symbol) return;
      store.put(symbol, flag);
      save();
    },
  };
}

export function makeFlags() {
  const { open, closing } = makeList();
  const store = flagStore(own.getItem(KEPT));
  let hooks: Hooks = { symbols: () => [], redraw() {}, sort() {} };

  const { put, set } = changing(store, () => hooks.redraw());

  function offer(at: Element, symbol: string) {
    const now = store.of(symbol);
    const choices = COLORS.map(([name], i) => item(i + 1, name, closing(() => { if (now !== i + 1) put(symbol, i + 1); }), now === i + 1));
    open(at, `Flag ${symbol}`, [...choices, ...(now ? [item(null, "No flag", closing(() => put(symbol, 0)))] : [])]);
  }

  function menu(at: Element) {
    const flags = hooks.symbols().map(store.of), count = (test: (flag: number | null) => boolean) => flags.filter(test).length;
    const choice = (filter: Filter, text: string, many: number, flag: number | null = null) =>
      item(flag, `${text} (${many})`, closing(() => { store.choose(filter); hooks.redraw(); }), store.filter === filter);
    open(at, "Flags in the table", [
      choice(null, "All stocks", flags.length), ...COLORS.map(([name], i) => choice(i + 1, name, count((f) => f === i + 1), i + 1)),
      choice("any", "Any flag", count((f) => f !== null)), choice("none", "No flag", count((f) => f === null)), item(null, "Sort by flag", closing(hooks.sort)),
    ]);
  }

  own.on(KEPT, (value) => {
    store.replace(value);
    hooks.redraw();
  });

  return {
    of: store.of, all: store.all, shows: store.shows, settle: store.settle, put, set,
    attach: (table: Hooks) => void (hooks = table),
    /** What the table is cut down to, for the line that counts its rows. */
    about: () => (store.filter === null ? "" : store.filter === "any" ? "any flag" : store.filter === "none" ? "no flag" : `flag ${nameOf(store.filter)}`),
    /** Puts a stock's flag before its symbol. The keys do the same, so it isn't a stop for Tab in every row. */
    mark(cell: HTMLElement, symbol: string) {
      const flag = store.of(symbol), title = flag ? `${symbol}: flag ${nameOf(flag)}` : `Flag ${symbol}`;
      const button = el("button", "", { type: "button", class: "flagging", title, "aria-label": title, tabindex: "-1" });
      button.append(chip(flag));
      button.onclick = (event) => { event.stopPropagation(); offer(button, symbol); };
      cell.prepend(button);
    },
    /** The button in the heading that opens the filter. */
    heading(cell: HTMLElement) {
      const title = "Show or sort by flags. Keys 1 to 5 flag the open stock, 0 takes the flag off.";
      const button = el("button", "⚑", { type: "button", class: "flagging", title, "aria-label": title, "aria-pressed": String(store.filter !== null) });
      button.onclick = (event) => { event.stopPropagation(); menu(button); };
      cell.prepend(button);
    },
  };
}
export type Flags = ReturnType<typeof makeFlags>;
