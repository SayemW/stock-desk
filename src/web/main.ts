import { backToPlace } from "./place.ts";
import { changeOf } from "../shared/series.ts";
// Puts the page together: each part is made here and told about the others.
import { newestAt, type LiveAnswer } from "../shared/live.ts";
import { isGroup } from "../shared/industry.ts";
import type { Market } from "../shared/types.ts";
import { startAccount } from "./account.ts";
import { areNear, fetchAhead } from "./files.ts";
import { likely, makeAhead, makePace, onRest } from "./ahead.ts";
import { makeAlerts } from "./alerts.ts";
import { api } from "./api.ts";
import type { Known } from "./arriving.ts";
import { loadAhead, loadLater, mayBeginAnew } from "./build.ts";
import { FRAMES, makeTimeframes } from "./arrangement.ts";
import { NAMES, type ChartType } from "./chart-type.ts";
import { makeChart } from "./chart.ts";
import { $ } from "./dom.ts";
import { makeFlags } from "./flags.ts";
import { setIcon } from "./icons.ts";
import { hearOtherTabs, own } from "./keep.ts";
import { expect, forget, getGroups, getHistory, getWhole } from "./kept.ts";
import { newestOf, startLive } from "./live.ts";
import type { Arrangement } from "./layouts.ts";
import { makeLists } from "./lists.ts";
import { makeMenu } from "./menu.ts";
import { later, makePanels } from "./panels.ts";
import { partsNow, setPart, setupParts } from "./parts.ts";
import { offerPatternReports, patternPanels } from "./patterns.ts";
import { makePastBar } from "./past-bar.ts";
import { addressOf, pastDay, readAddress } from "./past.ts";
import { makePlayer } from "./player.ts";
import { followRankings, NONE, type Rankings } from "./rankings.ts";
import { makeReports } from "./reports.ts";
import { makeRowActions } from "./row-actions.ts";
import { makeRowLoader } from "./row-loader.ts";
import { findSymbols, makeSearchBox } from "./search-box.ts";
import { StockView } from "./stock-view.ts";
import { makeTable } from "./table.ts";
import { first } from "./table-cells.ts";
import { makeTree } from "./tree.ts";

// Before the chart, which is drawn as big as its place is.
setupParts();
hearOtherTabs();
backToPlace();
void startAccount();

let rankings = NONE;

const ahead = makeAhead(fetchAhead), paceOf = makePace();
/** Which way someone went through the table last. */
let going = 1;
/** Fetches what is likely to be opened next. Online each stock counts for the person, so whole lists only at home. */
function lookAhead() {
  // Indexes and industry groups come from other files.
  const order = table.ordered.map((row) => row.symbol).filter((symbol) => !symbol.startsWith("^"));
  const { ahead: far, enough } = paceOf(stock.symbol);
  if (!pastDay()) ahead.want(likely(order, stock.symbol, going, { ahead: far, behind: 5, whole: areNear() ? 100 : 0 }), enough);
}

/** Chosen by hand, which stops the player. */
function open(symbol: string) {
  player.stop();
  void stock.select(symbol);
}

async function step(by: number) {
  going = by;
  const next = table.neighbour(by);
  if (!next) return;
  await stock.select(next);
  // Someone going through a list will want the one after, unless they've moved on already.
  const after = stock.symbol === next && table.neighbour(by);
  if (after) expect(after);
}

const player = makePlayer($("#play"), () => void step(1));
const alerts = makeAlerts((symbol) => void stock.select(symbol));
const chart = makeChart($("#chart"), { legend: $("#legend"), toolbar: $("#draw"), ruler: $("#ruler"), types: $("#type"), indicators: $("#indicators") },
  { box: $("#compare"), load: getWhole, search: findSymbols }, alerts.chart);
alerts.watch(() => chart.refreshAlerts());
const panels = makePanels($("#strip"), $("#panel"), [
  alerts.panel,
  ...patternPanels,
  later({ id: "industry", title: "Industry", symbolOnly: true }, (all) => all.industryPanel({ open, report: (name) => reports.open(name) })),
  later({ id: "checklist", title: "Checklist" }, (all) => all.checklist),
  later({ id: "numbers", title: "Numbers", symbolOnly: true }, (all) => all.numbersPanel),
  later({ id: "owners", title: "Owners", symbolOnly: true }, (all) => all.ownersPanel),
  later({ id: "technical", title: "Technical" }, (all) => all.technicalPanel()),
  later({ id: "news", title: "News", symbolOnly: true }, (all) => all.newsPanel((symbol, days) => chart.setNews(symbol, days))),
  later({ id: "notes", title: "Notes", symbolOnly: true }, (all) => all.notesPanel(player.stop)),
  later({ id: "market", title: "Market", general: true }, (all) => all.marketPanel({ prices: getHistory, market: () => api<Market>("market"), open, live: (also) => live.also(also) })),
]);
const flags = makeFlags();
const table = makeTable($<HTMLTableElement>("#tablewrap table"), (symbol) => void stock.select(symbol), flags);
const rows = makeRowLoader(table.update);
const frames = makeTimeframes(() => void stock.redraw());
const stock = new StockView({
  chart,
  panels,
  timeframe: frames.inUse,
  chosen(symbol) {
    table.select(symbol);
    lists.showKeep();
    live.opened();
    streamOther();
  },
  moved(history) {
    panels.moved(history);
    if (!pastDay()) alerts.moved(history.symbol, history.bars);
  },
  priced({ symbol, bars, fetchedAt }) {
    lookAhead();
    if (!pastDay()) alerts.observe(symbol, bars, fetchedAt);
    const last = bars.at(-1);
    if (last) table.chartPrice(symbol, last.time, fetchedAt, { price: last.close, change: changeOf(last, bars.at(-2)), whole: last.partial ? undefined : last });
  },
});
const lists = makeLists({
  symbol: () => stock.symbol,
  opened(symbols, same) {
    // Adding to a list from a report leaves the report in the table.
    if (reports.showing()) return;
    table.setSymbols(symbols, same);
    table.select(stock.symbol);
    void rows.load(symbols);
  },
  chosen: () => reports.close(),
});
offerPatternReports($<HTMLSelectElement>("#reports"));
const reports = makeReports($<HTMLSelectElement>("#reports"), $("#report-title"), (found, column, again) => {
  if (!again) player.stop();
  rows.cancel();
  table.setRows(found, column, again);
  if (!again) table.select(stock.symbol);
}, lists.open, {
  flagged(again) {
    // The same stocks, whose figures the table fetches anew by itself.
    if (again) return $("#report-title").textContent!;
    const symbols = flags.all();
    player.stop();
    rows.cancel();
    table.setSymbols(symbols);
    table.select(stock.symbol);
    // While the first download runs, most have no measures: those are asked for one by one, as in a list.
    void table.unmeasured().then((missing) => { if (reports.showing("flagged")) void rows.load(missing); });
    return symbols.length ? "All flagged stocks" : "No flags yet: keys 1 to 5 flag the open stock";
  },
  async "all-groups"(again) {
    if (!again) player.stop();
    rows.cancel();
    const { groups, complete } = await getGroups();
    if (!reports.showing("all-groups")) return "";
    table.setGroups(groups.map((group) => ({ symbol: group.symbol, name: group.name, values: { ...group, group: group.name } })), again);
    if (!again) table.select(stock.symbol);
    return complete ? "" : "Partial: the download isn't complete, so ranks may change";
  },
});

const rowActions = makeRowActions($("#tablewrap"), {
  flags, lists, alerts: alerts.store, picked: table.picks.now, clear: table.picks.clear,
  showing: () => (reports.showing("flagged") ? "flagged" : reports.showing() ? "other" : "list"),
  again: () => void reports.run(),
});
table.picks.changed = rowActions.show;

/** How the data stands, and when the newest price traded, for the top bar once what draws it is here. */
let known: Known | undefined, newest = 0, late: string | undefined, tellStatus = () => {};

function setRankings(next: Rankings, progress: string, now?: Known) {
  const newer = next.day !== null && next.day !== rankings.day;
  // Also the same day's once more, after closes were asked for again. Where files of a night are read, "new-night" says it.
  const isFollowed = now?.busy === false && (newer || known?.busy === true);
  rankings = next;
  first.on = /first|behind|days/.test(next.prices?.arriving?.what ?? "");
  $("#download").textContent = progress;
  known = now;
  tellStatus();
  panels.refresh("technical");
  // The groups are worked out along with the ratings: just after the start there are none yet.
  if (newer) panels.refresh("industry");
  if (isFollowed) reports.follow();
  stock.setRankings(next);
  table.setScores(next.scores);
}

/** For when another stock is open. */
let streamOther = () => {};

function showLive(answer: LiveAnswer, asked: string | null) {
  stock.update(answer, asked);
  if (asked) late = answer.late;
  // The open stock may have traded since.
  showQuotes({ ...answer, quotes: { ...answer.quotes, ...stock.quote() } });
}
function showQuotes(answer: Pick<LiveAnswer, "phase" | "quotes">) {
  table.setLive(newestOf(answer.quotes));
  newest = newestAt(answer, newest);
  tellStatus();
}

const typing = (target: EventTarget | null) =>
  target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type !== "checkbox");

/** Opens the search, where the next letter takes the place of what was left there. */
function openSearch() {
  const input = $<HTMLInputElement>("#search input");
  input.focus();
  input.select();
}

const KEYS: Record<string, () => void> = {
  "/": openSearch,
  ArrowDown: () => void step(1),
  ArrowUp: () => void step(-1),
  Escape: () => {
    if (table.picks.size) table.picks.clear();
    else if (pastDay()) void past.go(null);
  },
  ...Object.fromEntries([0, 1, 2, 3, 4, 5].map((flag) => [String(flag), () => { if (!rowActions.flagPicked(flag) && !isGroup(stock.symbol)) flags.put(stock.symbol, flag); }])),
};

function onKey(event: KeyboardEvent) {
  if (event.defaultPrevented || document.querySelector("dialog[open], :popover-open") || typing(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
  // Not held back: the browser types the letter where the cursor now is.
  if (/^\p{L}$/u.test(event.key)) return openSearch();
  const act = KEYS[event.key];
  if (!act) return;
  act();
  event.preventDefault();
}

const lookUpRankings = followRankings(setRankings);

document.addEventListener("new-night", () => {
  void mayBeginAnew();
  // A past day stays as it is.
  if (pastDay()) return;
  forget();
  ahead.forget();
  lookUpRankings(true);
  void table.refresh();
  reports.follow();
  // The live price goes on top of the new prices.
  void stock.renew().then(live.opened).then(live.refresh);
  panels.refresh(panels.opened());
});

/** The page now shows another day, so all that depends on it is asked for again. */
function onAnotherDay(stepped: boolean) {
  frames.show();
  player.stop();
  forget();
  rows.cancel();
  table.clear();
  newest = 0;
  // Going from day to day is one step for the browser's Back button.
  const written = readAddress(location.hash).day === pastDay();
  if (stock.symbol && !written) history[stepped && pastDay() ? "replaceState" : "pushState"](null, "", "#" + addressOf(stock.symbol));
  lookUpRankings();
  if (stock.symbol) void stock.again();
  // While the page showed a past day nothing could be asked. The open stock is, as it's opened anew.
  if (!pastDay()) live.refresh();
  panels.redraw();
  if (reports.showing()) void reports.run();
  else lists.open();
}

const arrangement = (): Arrangement => ({
  parts: partsNow(), panel: panels.opened(), timeframe: frames.chosen(),
  type: chart.choices.type.now(), indicators: chart.choices.indicators.now(), columns: table.view,
});

/** Only what differs, so that no request or drawing is done twice. */
function arrange({ parts, panel, timeframe, type, indicators, columns }: Arrangement) {
  const now = arrangement(), { choices } = chart;
  for (const [name, part] of Object.entries(parts)) if (JSON.stringify(part) !== JSON.stringify(now.parts[name])) setPart(name, part);
  panels.choose(panel);
  if (type !== now.type) choices.type.choose(type as ChartType);
  if (JSON.stringify(indicators) !== JSON.stringify(now.indicators)) choices.indicators.choose(indicators);
  if (timeframe !== now.timeframe) frames.choose(timeframe);
  if (JSON.stringify(columns) === JSON.stringify(now.columns)) return;
  own.setItem("stock-columns", JSON.stringify(columns));
  table.configure(columns);
}

// Choosing a stock writes the address too, so only one typed or followed there is new.
async function onAddress() {
  const { symbol, day } = readAddress(location.hash);
  if (!symbol) return;
  if (day !== pastDay()) await past.go(day);
  // In capitals and with the day really shown before it's chosen, or choosing it would add a second step to go Back through.
  history.replaceState(null, "", "#" + addressOf(symbol));
  if (symbol !== stock.symbol) void stock.select(symbol);
}

const live = startLive({ open: () => (isGroup(stock.symbol) ? "" : stock.symbol), rows: (more) => table.visible(more * going).filter((symbol) => !isGroup(symbol)), show: showLive });
makeTree({
  root: $("#tree"), name: $("#table-name"), lists: lists.picker, reports: $<HTMLSelectElement>("#reports"),
  actions: lists, summary: $<HTMLButtonElement>("#rule-summary"),
});
makeSearchBox($<HTMLInputElement>("#search input"), $("#search ul"), open, (symbols) => { if (!pastDay()) ahead.now(symbols); });
let lastError: unknown;
window.addEventListener("error", event => { lastError = event.error; });
window.addEventListener("unhandledrejection", event => { lastError = event.reason; });
$("#bug").onclick = $("#report-bug").onclick = () => {
  void loadLater().then(({ reportBug }) => reportBug({
    symbol: isGroup(stock.symbol) ? "" : stock.symbol, frame: frames.inUse(), day: pastDay() ?? rankings.day,
    online: own.person !== null, error: lastError,
  })).catch(() => alert("Could not open the bug report. Please try again."));
};
makeMenu("#more-button", "#more");
makeMenu("#table-button", "#table-menu");
$("#export-csv").onclick = () => void loadLater().then(({ saveCsv }) => saveCsv(table.rows(), table.fields, pastDay()), () => alert("The server didn't answer. Please try again."));
setIcon($("#print-chart"), "print", "Print the chart as it stands, with its header, on one page");
document.addEventListener("keydown", onKey);
document.addEventListener("visible-rows-changed", live.scrolled);
document.addEventListener("visible-rows-changed", lookAhead);
onRest($("#tablewrap"), (on) => on.closest("tr")?.dataset.symbol, (symbol) => { if (!pastDay() && !symbol.startsWith("^")) ahead.now([symbol]); });
onRest($("#tree"), (on) => on.closest<HTMLElement>("[data-opens]")?.dataset.opens, (opens) => {
  const list = lists.all().find(({ id }) => opens === `lists ${id}`);
  if (list && !pastDay()) ahead.now(list.symbols);
});
document.addEventListener("screens-changed", () => panels.refresh("checklist"));
const asked = readAddress(location.hash);
// Before anything is asked for: a page opened on a past day never shows today's in between.
const past = makePastBar($("#past"), $("#today"), onAnotherDay);
if (asked.day) await past.go(asked.day);
// Going to a past day has asked for its own.
if (!pastDay()) lookUpRankings();
window.addEventListener("hashchange", () => void onAddress());
if (asked.symbol) void stock.select(asked.symbol);
// First, so that the list leaves the table to it.
reports.reopen();
const watched = await lists.load();
if (!stock.symbol) void stock.select(watched[0] ?? "AAPL");
loadAhead(({ makeLayouts, makeLegendRoom, makeStatus, setupPrinting, showAppUpdate, startTrades }) => {
  document.addEventListener("arrangement-changed", makeLayouts($("#table-menu"), {
    known: {
      panel: ["", ...panels.ids], timeframe: FRAMES.map(String), type: NAMES,
    },
    now: arrangement, arrange,
  }));
  makeLegendRoom();
  void chart.complete();
  showAppUpdate();
  const say = makeStatus($("#late"));
  (tellStatus = () => say(known, newest, isGroup(stock.symbol) ? "" : late))();
  setupPrinting({ table: () => table.whole(), chart: (by) => chart.picture(by), hold: chart.hold });
  streamOther = startTrades({
    open: () => (pastDay() || isGroup(stock.symbol) || stock.symbol.startsWith("^") ? "" : stock.symbol),
    rows: table.visible, live, stock, outside: stock.outside, show: (quotes) => showQuotes({ phase: "open", quotes }),
  });
});
