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

/** Switches off what changes lists until `ask` is through, and says why if it doesn't work. */
async function meanwhileOff(ask: () => Promise<boolean>, after: () => void): Promise<boolean> {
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
    after();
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
  const change = (path: string | null, method: "PUT" | "DELETE", then = () => open()) => meanwhileOff(async () => {
    if (path === null) return false;
    lists = noted(await api<Watchlist[]>(path, method));
    then();
    return true;
  }, () => { $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1; });

  const openNew = () => {
    chosen();
    open(lists.at(-1)!.id);
  };
  const all = () => lists, now = () => Number(picker.value);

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
    all,
    now,
    ...listChanges({ all, change, create: REQUESTS.create, redraw: () => open(undefined, true), now }),
    /** Once they're loaded, which opens one too. */
    open: () => { if (lists.length) open(); },
    async load() {
      lists = await allLists();
      open(Number(localStorage.getItem("watchlist")));
      return watched;
    },
  };
}
