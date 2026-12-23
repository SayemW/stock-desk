// The watchlists: which one is open, and making, renaming, deleting and filling them.
import type { Watchlist } from "../shared/types.ts";
import { api } from "./api.ts";
import { $ } from "./dom.ts";
import { own } from "./keep.ts";
import { enc } from "./kept.ts";
import { listChanges } from "./list-changes.ts";
import { Refused } from "./own.ts";

interface Hooks {
  /** The stock on the chart, which the button at the top adds or removes. */
  symbol(): string;
  /** The open list or its stocks changed; `same` where only its stocks did. */
  opened(symbols: string[], same: boolean): void;
  /** A list was chosen, so it takes the table from a report. */
  chosen(): void;
}

const picker = $<HTMLSelectElement>("#lists");
function newName() {
  const name = prompt("New watchlist name");
  return name === null ? null : `watch?name=${enc(name)}`;
}

/** Switches off what changes lists until `ask` is through, and says why if it doesn't work. */
async function meanwhileOff(ask: () => Promise<boolean>): Promise<boolean> {
  const controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("#lists, [data-list], #keep");
  controls.forEach((c) => (c.disabled = true));
  try {
    return await ask();
  } catch (error) {
    // Signing in is offered then.
    if (!(error instanceof Refused && [401, 412].includes(error.status))) alert((error as Error).message);
    return false;
  } finally {
    controls.forEach((c) => (c.disabled = false));
  }
}

function noted(lists: Watchlist[]): Watchlist[] {
  own.noteAnswer("watch", lists);
  return lists;
}

/** Without the network, as they were the last time. */
const allLists = () => api<Watchlist[]>("watch").then(noted, (error: unknown) => {
  const last = error instanceof Refused ? null : own.lastAnswer<Watchlist[]>("watch");
  if (!last) throw error;
  return last;
});

export function makeLists({ symbol, opened, chosen }: Hooks) {
  let lists: Watchlist[] = [];
  let watched: string[] = [];
  const pending = new Set<number>();

  function showKeep() {
    $("#keep").textContent = watched.includes(symbol()) ? "Remove from list" : "Add to list";
  }

  function open(id = Number(picker.value), same = false) {
    const visible = all();
    const list = visible.find(l => l.id === id) ?? visible[0];
    if (!list) return;
    picker.replaceChildren(...visible.map((l) => new Option(l.name, String(l.id))));
    picker.value = String(list.id);
    localStorage.setItem("watchlist", picker.value);
    watched = list.symbols;
    showKeep();
    opened(watched, same);
  }

  /** `then` shows the answer. Whether it worked. */
  const change = (path: string | null, method: "PUT" | "DELETE", then = () => open()) => meanwhileOff(async () => {
    if (path === null) return false;
    lists = noted(await api<Watchlist[]>(path, method));
    then();
    return true;
  });

  const openNew = () => {
    chosen();
    open(lists.at(-1)!.id);
  };
  const all = () => lists.filter(l => !pending.has(l.id)), now = () => Number(picker.value);

  picker.onchange = () => { chosen(); open(); };
  $("#keep").onclick = () => void change(`watch/${picker.value}?symbol=${enc(symbol())}`, watched.includes(symbol()) ? "DELETE" : "PUT");

  return {
    picker,
    create: (name: string, source = "") => change(`watch?name=${enc(name)}${source ? "&copy=" + source : ""}`, "PUT", openNew),
    rename: (id: string, name: string) => change(`watch/${id}?name=${enc(name)}`, "PUT"),
    ...pendingChanges(pending, open, change),
    showKeep,
    all,
    now,
    ...listChanges({ all, change, create: newName, redraw: () => open(undefined, true), now }),
    /** Once they're loaded, which opens one too. */
    open: () => { if (lists.length) open(); },
    async load() {
      lists = await allLists();
      open(Number(localStorage.getItem("watchlist")));
      return watched;
    },
  };
}

// During the Undo window the original list and every reference to its ID stay intact.
function pendingChanges(pending: Set<number>, open: () => void, change: (path: string, method: "DELETE") => Promise<boolean>) {
  return {
    hide(id: string, hidden: boolean) {
      if (hidden) pending.add(Number(id));
      else pending.delete(Number(id));
      open();
    },
    async remove(id: string) {
      const done = await change("watch/" + id, "DELETE");
      pending.delete(Number(id));
      if (!done) open();
    },
  };
}
