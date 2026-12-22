import type { Timeframe } from "../shared/series.ts";
import type { Financials, History, Row, SymbolInfo } from "../shared/types.ts";
import { api } from "./api.ts";
import { makeChart } from "./chart.ts";
import { showFigures } from "./figures.ts";
import { el } from "./format.ts";
import { makeTable } from "./table.ts";

const $ = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector)!;
const chart = makeChart($("#chart"), $("#legend"));
const table = makeTable($<HTMLTableElement>("#tablewrap table"), select);
const status = $("#status");
const enc = encodeURIComponent;

let symbol = "";
let timeframe: Timeframe = "D";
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
  $("#keep").textContent = watched.includes(symbol) ? "Remove from my list" : "Add to my list";
}

async function select(next: string) {
  symbol = next;
  location.hash = next;
  table.select(next);
  showKeep();
  status.textContent = "";
  $("#title").textContent = `${next} …`;
  showFigures($("#figures"), "Getting the company's figures…");
  try {
    const history = await get<History>(`history/${enc(next)}`);
    if (symbol !== next) return;
    current = { history, figures: null };
    const found = await get<SymbolInfo[]>(`search?q=${enc(next)}`);
    if (symbol !== next) return;
    const info = found.find((s) => s.symbol === next);
    $("#title").replaceChildren(el("b", next), ` ${[info?.name, info?.exchange, `first traded ${history.firstTradeDate ?? "?"}`].filter(Boolean).join(" · ")}`);
    await draw();
    // Prices show at once; the figures follow.
    try {
      const figures = await get<Financials>(`financials/${enc(next)}`);
      if (symbol !== next) return;
      current = { history, figures };
      showFigures($("#figures"), figures);
      await draw();
    } catch (error) {
      if (symbol === next) showFigures($("#figures"), (error as Error).message);
    }
  } catch (error) {
    if (symbol !== next) return;
    status.textContent = (error as Error).message;
    showFigures($("#figures"), "");
  }
}

async function loadRows(symbols: string[]) {
  const queue = [...symbols];
  await Promise.all(
    [1, 2, 3].map(async () => {
      for (let s = queue.shift(); s; s = queue.shift()) {
        try {
          table.update(await get<Row>(`row/${enc(s)}`));
        } catch {
          table.update({ symbol: s, name: "Couldn't be loaded" });
        }
      }
    }),
  );
}

async function setWatched(method: string, target: string) {
  watched = await api<string[]>(`watch/${enc(target)}`, method);
  table.setSymbols(watched);
  table.select(symbol);
  showKeep();
  if (method === "PUT") await loadRows([target]);
}

$("#keep").onclick = () => setWatched(watched.includes(symbol) ? "DELETE" : "PUT", symbol);

function press(group: string, attribute: string, value: string) {
  for (const b of document.querySelectorAll<HTMLButtonElement>(`${group} button`)) {
    b.setAttribute("aria-pressed", String(b.dataset[attribute] === value));
  }
}
$("#timeframes").onclick = (e) => {
  const t = (e.target as HTMLElement).dataset.t as Timeframe | undefined;
  if (!t) return;
  timeframe = t;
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
  if (e.target === input || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "/") input.focus();
  else if (e.key === "ArrowDown") step(1);
  else if (e.key === "ArrowUp") step(-1);
  else return;
  e.preventDefault();
});

press("#timeframes", "t", timeframe);
setSize(localStorage.getItem("size") ?? "small");
watched = await api<string[]>("watch");
table.setSymbols(watched);
void select(decodeURIComponent(location.hash.slice(1)) || watched[0] || "AAPL");
void loadRows(watched);
