import { percentChange } from "../shared/series.ts";
// Puts the page together: each part is made here and told about the others.
import { pricesAsOf, type LiveAnswer } from "../shared/live.ts";
import type { Market } from "../shared/types.ts";
import { makeAlerts } from "./alerts.ts";
import { api } from "./api.ts";
import { makeTimeframes, setupArrangement } from "./arrangement.ts";
import { basesPanel } from "./bases-panel.ts";
import { makeChart } from "./chart.ts";
import { checklist } from "./checklist.ts";
import { $ } from "./dom.ts";
import { el } from "./format.ts";
import { industryPanel } from "./industry-panel.ts";
import { expect, getHistory, getIndex } from "./kept.ts";
import { startLive } from "./live.ts";
import { makeLists } from "./lists.ts";
import { marketPanel } from "./market-panel.ts";
import { newsPanel } from "./news-panel.ts";
import { notesPanel } from "./notes-panel.ts";
import { numbersPanel } from "./numbers.ts";
import { ownersPanel } from "./owners.ts";
import { makePanels } from "./panels.ts";
import { makePlayer } from "./player.ts";
import { followRankings, type Rankings } from "./rankings.ts";
import { makeReports } from "./reports.ts";
import { makeRowLoader } from "./row-loader.ts";
import { findSymbols, makeSearchBox } from "./search-box.ts";
import { dayText, StockView } from "./stock-view.ts";
import { makeTable } from "./table.ts";
import { technicalPanel } from "./technical.ts";
import { makeTree } from "./tree.ts";

let rankings: Rankings = { prices: null, ratings: null, grades: null };

/** Chosen by hand, which stops the player. */
function open(symbol: string) {
  player.stop();
  void stock.select(symbol);
}

async function step(by: number) {
  const next = table.neighbour(by);
  if (!next) return;
  await stock.select(next);
  // Someone going through a list will want the one after, unless they've moved on already.
  const after = stock.symbol === next && table.neighbour(by);
  if (after) expect(after);
}

const player = makePlayer($("#play"), () => void step(1));
const chart = makeChart($("#chart"), { legend: $("#legend"), toolbar: $("#draw"), types: $("#type"), indicators: $("#indicators") }, { box: $("#compare"), load: getHistory, search: findSymbols });
const alerts = makeAlerts((symbol) => void stock.select(symbol));
const panels = makePanels($("#strip"), $("#panel"), [
  alerts.panel,
  basesPanel,
  industryPanel(open),
  checklist,
  numbersPanel,
  ownersPanel,
  technicalPanel(() => rankings.ratings, getIndex),
  newsPanel((symbol, days) => chart.setNews(symbol, days)),
  notesPanel(player.stop),
  marketPanel({ prices: getHistory, market: () => api<Market>("market"), open }),
]);
const table = makeTable($<HTMLTableElement>("#tablewrap table"), (symbol) => void stock.select(symbol));
const rows = makeRowLoader(table.update);
const stock = new StockView({
  chart,
  panels,
  timeframe: makeTimeframes(() => void stock.redraw()),
  chosen(symbol) {
    table.select(symbol);
    lists.showKeep();
    live.refresh();
  },
  priced({ symbol, bars, fetchedAt }) {
    alerts.observe(symbol, bars, fetchedAt);
    const last = bars.at(-1), previous = bars.at(-2);
    if (last) table.chartPrice(symbol, last.time, fetchedAt, { price: last.close, change: previous ? percentChange(last.close, previous.close) : null });
  },
});
const lists = makeLists({
  symbol: () => stock.symbol,
  opened(symbols) {
    // Adding to a list from a report leaves the report in the table.
    if (reports.showing()) return;
    table.setSymbols(symbols);
    table.select(stock.symbol);
    void rows.load(symbols);
  },
  chosen: () => reports.close(),
});
const reports = makeReports($<HTMLSelectElement>("#reports"), $("#report-title"), (found) => {
  player.stop();
  rows.cancel();
  table.setRows(found);
  table.select(stock.symbol);
}, lists.open);

function setRankings(next: Rankings, progress: string) {
  rankings = next;
  const { ratings, grades } = next;
  $("#download").textContent = progress;
  panels.refresh("technical");
  stock.setRankings(next);
  table.setScores((symbol) => ({
    combined: grades?.strength?.combined[symbol] ?? null,
    strength: ratings?.ratings[symbol]?.months12 ?? null,
    earnings: grades?.ranks[symbol]?.earnings ?? null,
    industry: grades?.strength?.industry[symbol] ?? null,
  }));
}

function showLive(answer: LiveAnswer) {
  stock.update(answer);
  table.setLive(answer.quotes);
  const prices = pricesAsOf(answer);
  const day = rankings.ratings?.date;
  $("#asof").textContent = prices && `Prices ${prices}${day ? ` · ratings ${dayText(day)}` : ""}`;
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement;

const KEYS: Record<string, () => void> = {
  "/": () => $("#search input").focus(),
  ArrowDown: () => void step(1),
  ArrowUp: () => void step(-1),
};

function onKey(event: KeyboardEvent) {
  const act = KEYS[event.key];
  if (!act || document.querySelector("dialog[open]") || typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
  act();
  event.preventDefault();
}

function exportCsv() {
  const file = new Blob(["\uFEFF", table.csv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  el("a", "", { href: url, download: "stock-desk.csv" }).click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

const inAddress = () => decodeURIComponent(location.hash.slice(1)).toUpperCase();

// Choosing a stock writes the address too, so only one typed or followed there is new.
function onAddress() {
  const symbol = inAddress();
  if (!symbol || symbol === stock.symbol) return;
  // In capitals before it's chosen, or choosing it would add a second step to go Back through.
  history.replaceState(null, "", "#" + symbol);
  void stock.select(symbol);
}

const live = startLive({ open: () => stock.symbol, rows: table.visible, show: showLive });
makeTree($("#tree"), lists.picker, $<HTMLSelectElement>("#reports"));
makeSearchBox($<HTMLInputElement>("#search input"), $("#search ul"), open);
setupArrangement();
$("#export-csv").onclick = exportCsv;
document.addEventListener("keydown", onKey);
document.addEventListener("visible-rows-changed", live.refresh);
document.addEventListener("screens-changed", () => panels.refresh("checklist"));
window.addEventListener("hashchange", onAddress);
followRankings(setRankings);

const asked = inAddress();
if (asked) void stock.select(asked);
const watched = await lists.load();
if (!stock.symbol) void stock.select(watched[0] ?? "AAPL");
