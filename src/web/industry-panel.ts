// The Industry panel: how the stock's group ranks, and its place in it.
import type { IndustryView } from "../shared/types.ts";
import { api } from "./api.ts";
import { direction, el, signed } from "./format.ts";
import type { Panel } from "./panels.ts";

function facts(view: IndustryView): [string, string, string?][] {
  const rank = (r: number | null) => (r === null ? "—" : String(r));
  return [
    ["Rank now", view.rank === null ? "Not ranked" : `${view.rank} of ${view.of} (${view.letter})`],
    ["A week ago", rank(view.weekAgo)],
    ["3 months ago", rank(view.quarterAgo)],
    ["Change today", signed(view.change), direction(view.change)],
    ["Stocks", String(view.size)],
    ["At a new high", String(view.newHighs)],
    ["At a new low", String(view.newLows)],
    ["This stock's place", view.place === null ? "—" : `${view.place} of ${view.rated}`],
  ];
}

interface Group { rank: number; name: string; stocks: number; strongest: string }

/** Left open while going from group to group, though the panel is drawn again for each stock. */
let listing = false;
/** The last answer, shown at once while a new one is on its way. */
let groups: Group[] = [];
/** How far down the panel was when a group in the list was chosen. */
let place = 0;

function groupTable(pick: (symbol: string) => void) {
  const table = el("table");
  const head = table.createTHead().insertRow();
  head.append(el("th", "#"), el("th", "Group", { class: "text" }), el("th", "Stocks"));
  const body = table.createTBody();
  for (const group of groups) {
    const row = body.insertRow();
    const button = el("button", group.name, { title: `Show ${group.strongest}, its strongest` });
    button.onclick = () => {
      place = table.closest("#panel")?.scrollTop ?? 0;
      pick(group.strongest);
    };
    const name = el("td", "", { class: "text" });
    name.append(button);
    row.append(el("td", String(group.rank)), name, el("td", String(group.stocks)));
  }
  return table;
}

/** The table of all groups, fetched when opened. */
function allGroups(pick: (symbol: string) => void) {
  const details = el("details");
  const summary = el("summary", "All groups, ranked");
  const show = () => {
    const panel = details.closest("#panel");
    const at = panel?.scrollTop || place;
    details.replaceChildren(summary, groups.length ? groupTable(pick) : el("p", "No groups ranked yet."));
    if (panel) panel.scrollTop = at;
    place = 0;
  };
  const load = async () => {
    if (groups.length) show();
    try {
      groups = await api<Group[]>("groups");
      show();
    } catch (error) {
      details.replaceChildren(summary, el("p", (error as Error).message));
    }
  };
  let asked = false;
  details.append(summary);
  details.ontoggle = () => {
    listing = details.open;
    if (!details.open || asked) return;
    asked = true;
    void load();
  };
  details.open = listing;
  return details;
}

export const industryPanel = (pick: (symbol: string) => void): Panel => ({
  id: "industry",
  title: "Industry",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (!symbol) return;
    root.append(el("p", "Getting the group…"));
    try {
      const { view, complete } = await api<{ view: IndustryView | null; complete: boolean }>(`industry/${encodeURIComponent(symbol)}`);
      const unfinished = complete ? [] : [el("p", "The download of all stocks isn't complete, so ranks may change.")];
      if (!view) return root.replaceChildren(el("p", "No industry available for this symbol."), allGroups(pick), ...unfinished);
      const list = el("dl");
      for (const [label, value, className] of facts(view)) list.append(el("dt", label), el("dd", value, className ? { class: className } : {}));
      const strongest = el("div");
      for (const other of view.strongest) {
        const button = el("button", other);
        button.onclick = () => pick(other);
        strongest.append(button, " ");
      }
      root.replaceChildren(
        el("h3", view.name),
        list,
        ...(view.strongest.length ? [el("h3", "Strongest first"), strongest] : []),
        allGroups(pick),
        ...unfinished,
      );
    } catch (error) {
      root.replaceChildren(el("p", (error as Error).message), allGroups(pick));
    }
  },
});
