// The watchlists: which one is open, and making, renaming, deleting and filling them.
import type { Watchlist } from "../shared/types.ts";
import { api } from "./api.ts";
import { $ } from "./dom.ts";
import { enc } from "./kept.ts";
import { Refused } from "./own.ts";

interface Hooks {
  /** The stock on the chart, which the button at the top adds or removes. */
  symbol(): string;
  /** The open list or its stocks changed; `same` where only its stocks did. */
  opened(symbols: string[], same: boolean): void;
  /** A list was chosen, so it takes the table from a report. */
  chosen(): void;
}

/** What was done to many stocks at once. */
export interface Change {
  count: number;
  undo(): Promise<boolean>;
}

const picker = $<HTMLSelectElement>("#lists");
const openName = () => picker.selectedOptions[0]!.text;

/** What the buttons ask the server for; null when the question was cancelled. */
const REQUESTS = {
  create() {
    const name = prompt("New watchlist name");
    return name === null ? null : `watch?name=${enc(name)}`;
  },
  rename() {
    const name = prompt("Rename watchlist", openName());
    return name === null ? null : `watch/${picker.value}?name=${enc(name)}`;
  },
  remove: (entries: number) => (confirm(`Delete “${openName()}” and its ${entries} entries?`) ? `watch/${picker.value}` : null),
};

export function makeLists({ symbol, opened, chosen }: Hooks) {
  let lists: Watchlist[] = [];
  let watched: string[] = [];

  function showKeep() {
    $("#keep").textContent = watched.includes(symbol()) ? "Remove from list" : "Add to list";
  }

  function open(id = Number(picker.value), same = false) {
    const list = lists.find((l) => l.id === id) ?? lists[0]!;
    picker.replaceChildren(...lists.map((l) => new Option(l.name, String(l.id))));
    picker.value = String(list.id);
    localStorage.setItem("watchlist", picker.value);
    watched = list.symbols;
    showKeep();
    opened(watched, same);
    $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
  }

  /** `then` shows the answer. Whether it worked. */
  async function change(path: string | null, method: "PUT" | "DELETE", then = () => open()): Promise<boolean> {
    if (path === null) return false;
    const controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("#lists, [data-list], #keep");
    controls.forEach((c) => (c.disabled = true));
    try {
      lists = await api<Watchlist[]>(path, method);
      then();
      return true;
    } catch (error) {
      // Signing in is offered then.
      if (!(error instanceof Refused && [401, 412].includes(error.status))) alert((error as Error).message);
      return false;
    } finally {
      controls.forEach((c) => (c.disabled = false));
      $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
    }
  }

  const openNew = () => {
    chosen();
    open(lists.at(-1)!.id);
  };
  /** Another list than the open one leaves the table as it is. */
  const redraw = (id: number) => () => { if (id === Number(picker.value)) open(id, true); };

  /** Puts stocks into a list or takes them off it. Gives how many that changed and what takes it back; null where it didn't work. */
  async function put(id: number, symbols: readonly string[], included: boolean): Promise<Change | null> {
    const before = lists.find((l) => l.id === id)?.symbols ?? [];
    const meant = symbols.filter((s) => before.includes(s) !== included), path = (some: readonly string[]) => `watch/${id}?symbol=${enc(some.join(","))}`;
    if (!meant.length) return { count: 0, undo: () => Promise.resolve(true) };
    if (!(await change(path(meant), included ? "PUT" : "DELETE", redraw(id)))) return null;
    // Back in their old places, where they were taken off.
    return { count: meant.length, undo: () => (included ? change(path(meant), "DELETE", redraw(id)) : change(`${path(before)}&first`, "PUT", redraw(id))) };
  }

  /** A new list with these stocks. The table stays as it is. */
  async function make(symbols: readonly string[]): Promise<(Change & { name: string }) | null> {
    if (!(await change(REQUESTS.create(), "PUT", () => open(undefined, true)))) return null;
    const { id, name } = lists.at(-1)!, remove = () => change(`watch/${id}`, "DELETE", () => open(undefined, true));
    if (await put(id, symbols, true)) return { name, count: symbols.length, undo: remove };
    await remove();
    return null;
  }

  picker.onchange = () => {
    chosen();
    open();
  };
  $("#keep").onclick = () => void change(`watch/${picker.value}?symbol=${enc(symbol())}`, watched.includes(symbol()) ? "DELETE" : "PUT");
  $("#new-list").onclick = () => void change(REQUESTS.create(), "PUT", openNew);
  $("#rename-list").onclick = () => void change(REQUESTS.rename(), "PUT");
  $("#delete-list").onclick = () => void change(REQUESTS.remove(watched.length), "DELETE");

  return {
    picker,
    showKeep,
    put,
    make,
    all: () => lists.map(({ id, name }) => ({ id, name })),
    now: () => Number(picker.value),
    /** Once they're loaded, which opens one too. */
    open: () => { if (lists.length) open(); },
    async load() {
      lists = await api<Watchlist[]>("watch");
      open(Number(localStorage.getItem("watchlist")));
      return watched;
    },
  };
}
