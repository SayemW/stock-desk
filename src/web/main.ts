import { makeTree } from "./tree.ts";
import type { Grades } from "../shared/combined.ts";
import { checklist } from "./checklist.ts";
import { ratingsMessage, showRatings, showYears } from "./ratings.ts";
import { numbersPanel } from "./numbers.ts";
import type { StockValues } from "../shared/measure-types.ts";
import type { RatingReport } from "../shared/ratings.ts";
import type { BulkStatus } from "../server/bulk.ts";
import type { CompanyStatus } from "../server/companies.ts";
import type { Timeframe } from "../shared/series.ts";
import type { Financials, History, Market, Row, Watchlist, SymbolInfo } from "../shared/types.ts";
import { api } from "./api.ts";
import { makeAlerts } from "./alerts.ts";
import { technicalPanel } from "./technical.ts";
import { ownersPanel } from "./owners.ts";
import { notesPanel } from "./notes-panel.ts";
import { basesPanel } from "./bases-panel.ts";
import { industryPanel } from "./industry-panel.ts";
import { newsPanel } from "./news-panel.ts";
import { makeChart } from "./chart.ts";
import { marketPanel } from "./market-panel.ts";
import { INDEXES } from "../shared/market.ts";
import { makePanels } from "./panels.ts";
import { makeReports } from "./reports.ts";
import { makeHeader } from "./header.ts";
import { el } from "./format.ts";
import { makeTable } from "./table.ts";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const chart = makeChart($("#chart"), $("#legend"), $("#draw"), {
  box: $("#compare"),
  load: (s) => get<History>(`history/${encodeURIComponent(s)}`),
  search: (text) => api<SymbolInfo[]>(`search?q=${encodeURIComponent(text)}`),
});
const alerts = makeAlerts(select);
const panels = makePanels($("#strip"), $("#panel"), [
  alerts.panel,
  basesPanel,
  industryPanel((s) => {
    play(false);
    void select(s);
  }),
  checklist,
  numbersPanel,
  ownersPanel,
  technicalPanel(() => ratings, () => index()),
  newsPanel((s, days) => chart.setNews(s, days)),
  notesPanel(() => play(false)),
  marketPanel({
    prices: (s) => get<History>(`history/${enc(s)}`),
    market: () => api<Market>("market"),
    open: (s) => {
      play(false);
      void select(s);
    },
  }),
]);
const table = makeTable($<HTMLTableElement>("#tablewrap table"), select);
const status = $("#status");
const header = makeHeader($("#company"));
const enc = encodeURIComponent;

let priceStatus: BulkStatus | null = null;
let ratings: RatingReport = null;
let grades: Grades | null = null;
let symbol = "";
let timeframe = (["D", "W", "M"] as const).find((t) => t === localStorage.getItem("timeframe")) ?? "D" as Timeframe;
let watched: string[] = [];
let current: { history: History; figures: Financials | null } | null = null;

// Recent answers are kept so that going back and forth is immediate.
const kept = new Map<string, { at: number; answer: Promise<unknown> }>();
function get<T>(path: string): Promise<T> {
  const hit = kept.get(path);
  if (hit && Date.now() - hit.at < 5 * 60_000) return hit.answer as Promise<T>;
  const answer = api<T>(path);
  kept.set(path, { at: Date.now(), answer });
  answer.catch(() => kept.delete(path));
  return answer;
}
const index = () => get<History>(`history/${enc("^GSPC")}`).catch(() => null);

async function draw() {
  if (!current) return;
  chart.show(current.history, await index(), current.figures, timeframe);
}

function showKeep() {
  $("#keep").textContent = watched.includes(symbol) ? "Remove from list" : "Add to list";
}

// The ratings are ranked on the server; this asks for them again as the rankings fill in.
let values: StockValues | string | null = null;

function showRanks() {
  chart.setStrength(symbol, ratings?.ratings[symbol]?.months12 ?? null);
  const note = priceStatus && typeof values !== "string" && values?.values.strength12 == null && !priceStatus.complete
    ? ratingsMessage(priceStatus) : "";
  showRatings($("#ratings"), values, note, grades?.unrated?.[symbol]);
  header.measured(typeof values === "object" && values?.symbol === symbol ? values.values : {});
}

async function loadRanks() {
  const asked = symbol;
  // An index isn't ranked among stocks.
  if (INDEXES.some((i) => i.symbol === asked)) values = "An index has no ratings.";
  else {
    const found = await api<StockValues>(`values/${enc(asked)}`).catch((error: Error) => error.message);
    if (symbol !== asked) return;
    values = found;
  }
  showRanks();
}

async function select(next: string) {
  symbol = next;
  values = null;
  showRanks();
  location.hash = next;
  table.select(next);
  showKeep();
  header.show(next, null);
  status.textContent = "";
  $("#title").textContent = `${next} …`;
  showYears($("#years"), "Getting the company's figures…");
  panels.show({ symbol, history: null });
  try {
    const history = await get<History>(`history/${enc(next)}`);
    if (symbol !== next) return;
    current = { history, figures: null };
    const latest = history.bars.at(-1)?.time;
    $("#today").textContent = latest ? new Date(`${latest}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }) : "";
    header.show(next, history);
    // After the prices, which the server measures from where it hasn't yet.
    void loadRanks();
    panels.show({ symbol, history });
    alerts.observe(symbol, history.bars, history.fetchedAt);
    const market = INDEXES.find((i) => i.symbol === next);
    const found = market ? [] : await get<SymbolInfo[]>(`search?q=${enc(next)}`);
    if (symbol !== next) return;
    const info = market ? { name: market.name, exchange: "index" } : found.find((s) => s.symbol === next);
    $("#title").replaceChildren(el("b", next), ` ${[info?.name, info?.exchange, `first traded ${history.firstTradeDate ?? "?"}`].filter(Boolean).join(" · ")}`);
    await draw();
    if (market) return showYears($("#years"), "An index has no company figures.");
    // Prices show at once; the figures follow.
    try {
      const figures = await get<Financials>(`financials/${enc(next)}`);
      if (symbol !== next) return;
      current = { history, figures };
      showYears($("#years"), figures);
      await draw();
    } catch (error) {
      if (symbol === next) showYears($("#years"), (error as Error).message);
    }
  } catch (error) {
    if (symbol !== next) return;
    status.textContent = (error as Error).message;
    // Prices that did arrive stay in the panel.
    if (current?.history.symbol !== next) panels.show({ symbol, history: null, error: (error as Error).message });
    showYears($("#years"), "");
  }
}

// A late watchlist response must never replace a report row for the same symbol.
let rowGeneration = 0;
async function loadRows(symbols: string[]) {
  const generation = ++rowGeneration;
  const queue = [...symbols];
  await Promise.all(
    [1, 2, 3].map(async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        const row = await get<Row>(`row/${enc(s)}`).catch(() => ({ symbol: s, loadFailed: true }));
        if (generation !== rowGeneration) return;
        table.update(row);
      }
    }),
  );
}

const picker = $<HTMLSelectElement>("#lists");
let lists: Watchlist[] = [];

function openList(id: number) {
  const list = lists.find(l => l.id === id) ?? lists[0];
  picker.replaceChildren(...lists.map(l => new Option(l.name, String(l.id))));
  picker.value = String(list.id);
  localStorage.setItem("watchlist", picker.value);
  watched = list.symbols;
  showKeep();
  // Adding to a list from a report leaves the report in the table.
  if (!reports.showing()) {
    table.setSymbols(watched);
    table.select(symbol);
    void loadRows(watched);
  }
  $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
}

async function changeList(path: string, method: string, creating = false) {
  const controls = document.querySelectorAll<HTMLButtonElement | HTMLSelectElement>("#lists, [data-list], #keep");
  controls.forEach(c => c.disabled = true);
  try {
    lists = await api<Watchlist[]>(path, method);
    if (creating) reports.close();
    openList(creating ? lists.at(-1)!.id : Number(picker.value));
  } catch (error) {
    alert((error as Error).message);
  } finally {
    controls.forEach(c => c.disabled = false);
    $<HTMLButtonElement>("#delete-list").disabled = lists.length === 1;
  }
}

document.addEventListener("screens-changed", () => panels.refresh("checklist"));
const reports = makeReports(
  $<HTMLSelectElement>("#reports"),
  $("#report-title"),
  (rows) => {
    play(false);
    rowGeneration++;
    table.setRows(rows);
    table.select(symbol);
  },
  () => openList(Number(picker.value)),
);
makeTree($("#tree"), picker, $<HTMLSelectElement>("#reports"));
picker.onchange = () => {
  reports.close();
  openList(Number(picker.value));
};
$("#keep").onclick = () => changeList(`watch/${picker.value}?symbol=${enc(symbol)}`, watched.includes(symbol) ? "DELETE" : "PUT");
$("#new-list").onclick = () => {
  const name = prompt("New watchlist name");
  if (name !== null) void changeList(`watch?name=${enc(name)}`, "PUT", true);
};
$("#rename-list").onclick = () => {
  const name = prompt("Rename watchlist", picker.selectedOptions[0].text);
  if (name !== null) void changeList(`watch/${picker.value}?name=${enc(name)}`, "PUT");
};
$("#delete-list").onclick = () => {
  if (confirm(`Delete “${picker.selectedOptions[0].text}” and its ${watched.length} entries?`)) {
    void changeList(`watch/${picker.value}`, "DELETE");
  }
};

// The block beside the chart folds away, and stays as it was left.
function fold(folded: boolean) {
  document.body.classList.toggle("folded", folded);
  localStorage.setItem("folded", folded ? "1" : "");
  const button = $("#fold");
  button.textContent = folded ? "›" : "‹";
  button.title = folded ? "Show ratings and fiscal years" : "Fold ratings and fiscal years away";
  button.setAttribute("aria-label", button.title);
  button.setAttribute("aria-expanded", String(!folded));
}
$("#fold").onclick = () => fold(!document.body.classList.contains("folded"));

function press(group: string, attribute: string, value: string) {
  for (const b of document.querySelectorAll<HTMLButtonElement>(`${group} button`)) {
    b.setAttribute("aria-pressed", String(b.dataset[attribute] === value));
  }
}
$("#timeframes").onclick = (e) => {
  const t = (e.target as HTMLElement).dataset.t as Timeframe | undefined;
  if (!t) return;
  timeframe = t;
  localStorage.setItem("timeframe", t);
  press("#timeframes", "t", t);
  void draw();
};
function setSize(size: string) {
  document.body.dataset.size = size;
  localStorage.setItem("size", size);
  press("#sizes", "s", size);
}
$("#sizes").onclick = (e) => {
  const size = (e.target as HTMLElement).dataset.s;
  if (size) setSize(size);
};

let timer: number | undefined;
function play(on: boolean) {
  clearInterval(timer);
  timer = on ? window.setInterval(() => step(1), 3000) : undefined;
  $("#play").textContent = on ? "❚❚ Stop" : "▶ Play";
}
$("#play").onclick = () => play(timer === undefined);
function step(by: number) {
  const next = table.neighbour(by);
  if (next) void select(next);
}

const input = $<HTMLInputElement>("#search input");
const results = $("#search ul");
let matches: SymbolInfo[] = [];
let marked = 0;
function showMatches() {
  results.hidden = matches.length === 0;
  results.replaceChildren(
    ...matches.map((m, i) => {
      const li = el("li", "", { "aria-selected": String(i === marked) });
      li.append(el("b", m.symbol), m.name);
      li.onmousedown = () => choose(m);
      return li;
    }),
  );
}
function choose(match: SymbolInfo | undefined) {
  if (!match) return;
  input.value = "";
  input.blur();
  matches = [];
  showMatches();
  play(false);
  void select(match.symbol);
}
input.oninput = async () => {
  const text = input.value;
  const found = text.trim() ? await api<SymbolInfo[]>(`search?q=${enc(text)}`) : [];
  if (input.value !== text) return;
  matches = found;
  marked = 0;
  showMatches();
};
input.onblur = () => (results.hidden = true);
input.onkeydown = (e) => {
  if (e.key === "Enter") choose(matches[marked]);
  else if (e.key === "Escape") input.blur();
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
    marked = Math.max(0, Math.min(matches.length - 1, marked + (e.key === "ArrowDown" ? 1 : -1)));
    showMatches();
    e.preventDefault();
  }
};

document.addEventListener("keydown", (e) => {
  if (document.querySelector("dialog[open]")) return;
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") input.focus();
  else if (e.key === "ArrowDown") step(1);
  else if (e.key === "ArrowUp") step(-1);
  else return;
  e.preventDefault();
});

async function showDownload() {
  const s = await api<BulkStatus & { companies: CompanyStatus; ranking: boolean }>("status").catch(() => null);
  if (s) {
    ratings = s.complete ? await api<RatingReport>("ratings").catch(() => null) : null;
    priceStatus = s;
    panels.refresh("technical");
    if (current?.history.symbol === symbol) void loadRanks();
    const done = s.loaded + s.noData;
    const c = s.companies;
    grades = c.complete ? await api<Grades>("company-ratings").catch(() => null) : null;
    if (grades && (!ratings || ratings.date !== grades.strength?.date)) delete grades.strength;
    showRanks();
    table.setScores((of) => ({
      combined: grades?.strength?.combined[of] ?? null,
      strength: ratings?.ratings[of]?.months12 ?? null,
      earnings: grades?.ranks[of]?.earnings ?? null,
      industry: grades?.strength?.industry[of] ?? null,
    }));
    $("#download").textContent = s.running
      ? `Downloading all stocks: ${done} of ${s.expected}`
      : c.running ? `Company figures: ${c.loaded + c.noData} of ${c.expected}` : "";
  }
  setTimeout(showDownload, s?.running === false && !s.companies.running && !s.ranking ? 300_000 : 5000);
}

void showDownload();
press("#timeframes", "t", timeframe);
setSize(localStorage.getItem("size") ?? "small");
fold(localStorage.getItem("folded") === "1");
lists = await api<Watchlist[]>("watch");
openList(Number(localStorage.getItem("watchlist")));
const inAddress = () => decodeURIComponent(location.hash.slice(1)).toUpperCase();
// Choosing a stock writes the address too, so only one typed or followed there is new.
window.addEventListener("hashchange", () => {
  if (!inAddress() || inAddress() === symbol) return;
  // In capitals before it's chosen, or choosing it would add a second step to go Back through.
  history.replaceState(null, "", "#" + inAddress());
  void select(inAddress());
});
void select(inAddress() || watched[0] || "AAPL");

$("#export-csv").onclick = () => {
  const file = new Blob(["\uFEFF", table.csv()], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const link = el("a", "", { href: url, download: "stock-desk.csv" });
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
};
