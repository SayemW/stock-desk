// The Industry panel: the stock's group, where the stock stands in it, and the other groups of its sector.
import { groupSymbol, isGroup, ofSector, stocksOfGroup, stocksOfSector, type GroupRow, type Groups, type InGroup, type Place } from "../shared/industry.ts";
import { NAMES } from "../shared/names.ts";
import { amount, direction, el, signed } from "./format.ts";
import { enc, get } from "./kept.ts";
import { figures, section, wideButton, type Line } from "./panel-parts.ts";
import type { Panel } from "./panels.ts";

export const ALL_GROUPS = "all-groups";
export const getGroups = () => get<Groups>("groups");

interface Doing {
  /** Shows a stock, or a group's index, on the chart. */
  open(symbol: string): void;
  /** Fills the table with a report. */
  report(name: string): void;
}

const dayMonth = (day: string) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });

const changeLine = (name: string, change: number | null): Line => [name, signed(change), direction(change)];

export function summary(group: GroupRow, ranked: number): Line[] {
  return [
    ["Rank", group.rank === null ? "Too few stocks" : `${group.rank} of ${ranked}`],
    [NAMES.industryRating.name, group.rating === null ? "—" : String(group.rating)],
    ["Market value", group.marketValue === null ? "—" : `$${amount(group.marketValue)}`],
    ["Stocks", String(group.stocks)],
    ["At a new high", String(group.newHighs)],
    ["At a new low", String(group.newLows)],
  ];
}

export const placeLines = (places: readonly Place[]): Line[] =>
  places.map(({ measure, place, of }) => [NAMES[measure].name, place === null ? "—" : `${place} of ${of}`]);

/** The sector's groups, each with its rating; a click shows that group in the panel. */
function sectorTable(groups: readonly GroupRow[], shown: GroupRow, show: (group: GroupRow) => void) {
  const table = el("table", "", { class: "groups" }), body = table.createTBody();
  for (const group of groups) {
    const button = el("button", group.name, { type: "button", ...(group === shown ? { "aria-current": "true" } : {}) });
    button.onclick = () => show(group);
    const name = el("td", "", { class: "text" });
    name.append(button);
    body.insertRow().append(name, el("td", group.rating === null ? "—" : String(group.rating), { title: NAMES.industryRating.name }));
  }
  return table;
}

function content(shown: GroupRow, { groups, asOf, complete }: Groups, stock: { symbol: string; place: InGroup | null }, { open, report }: Doing, show: (group: GroupRow) => void) {
  const { symbol, place } = stock, sector = ofSector(groups, shown.sector);
  const parts: (HTMLElement | false)[] = [
    el("h3", shown.name),
    figures([changeLine(asOf ? `Change, ${dayMonth(asOf)}` : "Change", shown.change), changeLine("This year", shown.yearChange)]),
    symbol !== shown.symbol && shown.rank !== null && wideButton("Show the group's chart", () => open(shown.symbol)),
    ...section("Summary", figures(summary(shown, groups.filter((g) => g.rank !== null).length))),
    ...(place?.group === shown.name ? section(`${symbol} in its group`, figures(placeLines(place.places))) : []),
    wideButton("Show the group's stocks", () => report(stocksOfGroup(shown.name))),
    ...(shown.sector ? section(shown.sector, sectorTable(sector, shown, show), wideButton("Show the sector's stocks", () => report(stocksOfSector(shown.sector)))) : []),
    wideButton("All groups", () => report(ALL_GROUPS)),
    !complete && el("p", "The download of all stocks isn't complete, so ranks may change."),
  ];
  return parts.filter((part) => part !== false);
}

export const industryPanel = (doing: Doing): Panel => ({
  id: "industry",
  title: "Industry",
  symbolOnly: true,
  async render(root, { symbol }) {
    if (!symbol) return;
    try {
      const [all, place] = await Promise.all([getGroups(), isGroup(symbol) || symbol.startsWith("^") ? null : get<InGroup | null>(`industry/${enc(symbol)}`)]);
      const own = isGroup(symbol) ? symbol : place && groupSymbol(place.group);
      const show = (group: GroupRow) => root.replaceChildren(...content(group, all, { symbol, place }, doing, show));
      const found = all.groups.find((g) => g.symbol === own);
      if (found) return show(found);
      root.replaceChildren(el("p", symbol.startsWith("^") ? "An index is in no industry group." : "No industry is known for this stock."), wideButton("All groups", () => doing.report(ALL_GROUPS)));
    } catch (error) {
      root.replaceChildren(el("p", (error as Error).message));
    }
  },
});
