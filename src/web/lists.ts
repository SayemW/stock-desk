// The watchlists: which one is open, and making, renaming, deleting and filling them.
import type { Watchlist } from "../shared/types.ts";
import { api } from "./api.ts";
import { $ } from "./dom.ts";
import { enc } from "./kept.ts";
import { Refused } from "./own.ts";

interface Hooks {
  /** The stock on the chart, which the button at the top adds or removes. */
  symbol(): string;
  /** The open list or its stocks changed. */
  opened(symbols: string[]): void;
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

export function makeLists({ symbol, opened, chosen }: Hooks) {
  let lists: Watchlist[] = [];
  let watched: string[] = [];

  function showKeep() {
    $("#keep").textContent = watched.includes(symbol()) ? "Remove from list" : "Add to list";
  }

  function open(id = Number(picker.value)) {
    const list = lists.find((l) => l.id === id) ?? lists[0]!;
    picker.replaceChildren(...lists.map((l) => new Option(l.name, String(l.id))));
    picker.value = String(list.id);
    localStorage.setItem("watchlist", picker.value);
    watched = list.symbols;
    showKeep();
    opened(watched);
    $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
  }

  async function change(path: string | null, method: "PUT" | "DELETE", creating = false) {
    if (path === null) return;
    const controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("#lists, [data-list], #keep");
    controls.forEach((c) => (c.disabled = true));
    try {
      lists = await api<Watchlist[]>(path, method);
      if (creating) chosen();
      open(creating ? lists.at(-1)!.id : undefined);
    } catch (error) {
      // Signing in is offered then.
      if (!(error instanceof Refused && [401, 412].includes(error.status))) alert((error as Error).message);
    } finally {
      controls.forEach((c) => (c.disabled = false));
      $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
    }
  }

  picker.onchange = () => {
    chosen();
    open();
  };
  $("#keep").onclick = () => void change(`watch/${picker.value}?symbol=${enc(symbol())}`, watched.includes(symbol()) ? "DELETE" : "PUT");
  $("#new-list").onclick = () => void change(REQUESTS.create(), "PUT", true);
  $("#rename-list").onclick = () => void change(REQUESTS.rename(), "PUT");
  $("#delete-list").onclick = () => void change(REQUESTS.remove(watched.length), "DELETE");

  return {
    picker,
    showKeep,
    /** Once they're loaded, which opens one too. */
    open: () => { if (lists.length) open(); },
    async load() {
      lists = await api<Watchlist[]>("watch");
      open(Number(localStorage.getItem("watchlist")));
      return watched;
    },
  };
}
