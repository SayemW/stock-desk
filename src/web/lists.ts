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
export function makeLists({ symbol, opened, chosen }: Hooks) {
  let lists: Watchlist[] = [];
  let watched: string[] = [];

  const showKeep = () => { $("#keep").textContent = watched.includes(symbol()) ? "Remove from list" : "Add to list"; };

  const pending = new Set<number>();

  function open(id = Number(picker.value)) {
    const visible = lists.filter(l => !pending.has(l.id));
    const list = visible.find(l => l.id === id) ?? visible[0];
    if (!list) return;
    picker.replaceChildren(...visible.map((l) => new Option(l.name, String(l.id))));
    picker.value = String(list.id);
    localStorage.setItem("watchlist", picker.value);
    watched = list.symbols;
    showKeep();
    opened(watched);
  }

  async function change(path: string, method: "PUT" | "DELETE", creating = false) {

    const controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("#lists, [data-list], #keep");
    controls.forEach((c) => (c.disabled = true));
    try {
      lists = await api<Watchlist[]>(path, method);
      if (creating) chosen();
      open(creating ? lists.at(-1)!.id : undefined);
    } catch (error) {
      open();
      // Signing in is offered then.
      if (!(error instanceof Refused && [401, 412].includes(error.status))) alert((error as Error).message);
    } finally {
      controls.forEach((c) => (c.disabled = false));
    }
  }

  picker.onchange = () => { chosen(); open(); };
  $("#keep").onclick = () => void change(`watch/${picker.value}?symbol=${enc(symbol())}`, watched.includes(symbol()) ? "DELETE" : "PUT");

  return {
    picker,
    change,
    create: (name: string, source = "") => change(`watch?name=${enc(name)}${source ? "&copy=" + source : ""}`, "PUT", true),
    rename: (id: string, name: string) => change(`watch/${id}?name=${enc(name)}`, "PUT"),
    hide(id: string, hidden: boolean) {
      if (hidden) pending.add(Number(id));
      else pending.delete(Number(id));
      open();
    },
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
