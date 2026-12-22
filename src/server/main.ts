import { combine, type Grades } from "../shared/combined.ts";
import { alertQuotes } from "./alerts.ts";
import { companyRatings } from "../shared/company-ratings.ts";
import { companyNumbers } from "../shared/company-numbers.ts";
import { ratingReport, type RatingReport } from "../shared/ratings.ts";
import { createReadStream, existsSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { extname, resolve } from "node:path";
import { allBars, bulkStatus, download, storedDay } from "./bulk.ts";
import { allCompanies, companyStatus, downloadCompanies, quarterlyGrowth } from "./companies.ts";
import { HOST, PORT, SEC_CONTACT, BULK } from "./config.ts";
import { createList, deleteList, readLists, renameList, setMember } from "./watchlists.ts";
import { cached, db } from "./db.ts";
import { HttpError } from "./fetch.ts";
import { buildGroups, currentGroups, groupTable, industryOf } from "./groups.ts";
import { live, readRequest } from "./live.ts";
import { owners } from "./owners.ts";
import { buildMeasures, screenStocks, stockValues, values } from "./measures.ts";
import { news } from "./news.ts";
import { covered, lateSince, updatePublished } from "./published.ts";
import { buildReports, market, report } from "./reports.ts";
import { companyFinancials, companyRecord, filingState } from "./sec.ts";
import { allSymbols, search } from "./symbols.ts";
import { history, recentHistory } from "./yahoo.ts";
import { INDEXES } from "../shared/market.ts";
import { MEASURES } from "../shared/measures.ts";
import { priceFigures } from "../shared/series.ts";
import type { Company, History, Row } from "../shared/types.ts";

const INDEX = "^GSPC";
const DIST = resolve(import.meta.dirname, "../../dist");
const TYPES: Record<string, string> = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".map": "application/json" };

let ratings: RatingReport = null;
let downloading = false;
const stockSymbols = async () => (await allSymbols()).map((s) => s.symbol);

/** The day the stored prices reached when they were last compared; undefined before that. */
let indexDay: string | null | undefined;

/**
 * The S&P 500 up to the day the stored prices reach: later days would leave every stock without one.
 * Finding that day reads every stock's prices, so one stock's page uses the day found for the rankings.
 */
async function storedIndex(look = true) {
  const { bars } = await history(INDEX);
  if (look || indexDay === undefined) indexDay = storedDay(await stockSymbols());
  const day = indexDay;
  return day ? bars.filter((b) => b.time <= day) : bars;
}

/** Brings every stock's recent prices up to date, saying how far it is. */
async function refreshAll() {
  if (downloading) return;
  downloading = true;
  ratings = null;
  try {
    const stocks = await allSymbols();
    const symbols = stocks.map((s) => s.symbol);
    await download(symbols, recentHistory, {
      progress: (done, total) => {
        if (done % 500 === 0 || done === total) console.log(`Prices: ${done} of ${total} stocks.`);
        // A first download is long: let the reports fill as it goes.
        if (done % 500 === 0 && done < total) void buildReports(stocks);
      },
    });
    const { loaded, noData, failed, complete } = bulkStatus(symbols, false);
    // Before the ratings: those ask for the S&P 500, and a failure there must not cost the reports.
    await buildReports(stocks);
    const index = await storedIndex();
    ratings = complete ? ratingReport(allBars(symbols), index) : null;
    await buildMeasures(stocks, index);
    console.log(`Prices for ${loaded} stocks; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download prices:", (error as Error).message);
  } finally {
    downloading = false;
  }
}

let grades: Grades | null = null;
let fetchingCompanies = false;

/** Set while rankings are being worked out, so that the screen keeps asking for them. */
let ranking = false;

/** Works out every ranking from what's stored: company ratings, relative strength, industry groups. */
async function rank() {
  ranking = true;
  try {
    const stocks = await allSymbols();
    const symbols = stocks.map((s) => s.symbol);
    // The company ratings need no prices, so a missing S&P 500 mustn't cost them.
    const next: Grades | null = companyStatus(symbols, false).complete ? companyRatings(allCompanies(symbols)) : null;
    grades = next;
    const index = await storedIndex();
    const prices = bulkStatus(symbols, false).complete ? ratingReport(allBars(symbols), index) : null;
    ratings = prices;
    await buildGroups(symbols, index);
    if (next && prices && prices.date === index.at(-1)?.time) next.strength = combine(currentGroups(), prices, next);
    await buildMeasures(stocks, index);
  } finally {
    ranking = false;
  }
}

/** Then every company's figures; only new filings are fetched after the first time. */
async function refreshCompanies() {
  if (fetchingCompanies) return;
  fetchingCompanies = true;
  grades = null;
  try {
    const symbols = await stockSymbols();
    await downloadCompanies(symbols, {
      progress: (done, total) => {
        if (done % 500 === 0 || done === total) console.log(`Company figures: ${done} of ${total} stocks.`);
      },
    });
    const { loaded, noData, failed } = companyStatus(symbols, false);
    await rank();
    console.log(`Figures for ${loaded} companies; none for ${noData}; ${failed} failed.`);
  } catch (error) {
    console.error("Couldn't download company figures:", (error as Error).message);
  } finally {
    fetchingCompanies = false;
  }
}

let refreshing = false;

/** Brings all data up to date. Our own downloads are only for what the published data lacks, or has too old. */
async function refresh() {
  if (refreshing) return;
  refreshing = true;
  try {
    const changed = await updatePublished();
    const ownPrices = !covered("prices");
    // Prices first: their splits are needed for the earnings.
    if (ownPrices) await refreshAll();
    else if (changed) await buildReports(await allSymbols());
    if (!covered("companies")) await refreshCompanies();
    else if (changed || ownPrices) await rank();
  } catch (error) {
    console.error("Couldn't bring the data up to date:", (error as Error).message);
  } finally {
    refreshing = false;
  }
}

async function known(symbol: string): Promise<string> {
  if (INDEXES.some((i) => i.symbol === symbol) || (await allSymbols()).some((s) => s.symbol === symbol)) return symbol;
  throw new HttpError(404, `No US stock with the symbol ${symbol}`);
}

async function row(symbol: string): Promise<Row> {
  const prices = await history(symbol);
  const name = INDEXES.find((i) => i.symbol === symbol)?.name ?? (await allSymbols()).find((s) => s.symbol === symbol)?.name ?? symbol;
  // The price columns still show if SEC can't be reached.
  const figures = INDEXES.some((i) => i.symbol === symbol) ? null : await companyFinancials(symbol, prices.splits).catch(() => null);
  const last = figures?.quarters.at(-1);
  return { symbol, name, ...priceFigures(prices.bars), epsChange: last?.epsChange ?? null, salesChange: last?.salesChange ?? null };
}

/** The stored company, or its figures fetched now if the pass hasn't reached it. Null if SEC has none. */
async function companyOf(symbol: string, prices: History): Promise<Company | null> {
  const [stored] = allCompanies([symbol]);
  if (stored) return stored;
  const state = await filingState(symbol);
  if (!state) return null;
  const record = await cached(`record:3:${symbol}`, 24 * 3_600_000, () => companyRecord(symbol, state.cik, prices.splits));
  return { symbol, sic: state.sic, industry: state.industry, ...record };
}

async function numbers(symbol: string) {
  const prices = await history(symbol);
  const company = await companyOf(symbol, prices);
  if (!company) return null;
  const receipt = (await allSymbols()).find((s) => s.symbol === symbol)?.receipt ?? false;
  // Only beta needs the S&P 500.
  const index = await history(INDEX).then((h) => h.bars, () => []);
  return companyNumbers(company, prices, index, receipt);
}

const MAX_BODY = 200_000;

async function body(req: IncomingMessage): Promise<unknown> {
  // Only the app's own page sends JSON without the browser asking first.
  if (req.method !== "POST" || !req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(405, "Send JSON by POST");
  let text = "";
  for await (const chunk of req.setEncoding("utf8")) {
    text += chunk;
    if (text.length > MAX_BODY) throw new HttpError(413, "Too much at once");
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new HttpError(400, "Not JSON");
  }
}

async function measured(symbol: string) {
  return stockValues(symbol, { grades, prices: ratings }, async () => {
    const prices = await history(symbol);
    return {
      info: (await allSymbols()).find((s) => s.symbol === symbol) ?? { symbol, name: symbol, exchange: "" },
      history: prices,
      // The price measures still show if SEC can't be reached.
      company: await companyOf(symbol, prices).catch(() => null),
      index: await storedIndex(false).catch(() => []),
    };
  });
}

async function stockReport(name: string) {
  const symbols = await stockSymbols();
  return report(name, bulkStatus(symbols, downloading), companyStatus(symbols, fetchingCompanies).complete);
}

async function api(req: IncomingMessage, url: URL): Promise<unknown> {
  const [, , what, arg] = url.pathname.split("/").map(decodeURIComponent);
  if (what === "search") {
    const indexes = INDEXES.map(({ symbol, name }) => ({ symbol, name, exchange: "index" }));
    return search([...indexes, ...(await allSymbols())], url.searchParams.get("q") ?? "");
  }
  if (what === "ratings") return ratings && bulkStatus(await stockSymbols(), downloading).complete ? ratings : null;
  if (what === "alert-quotes") return alertQuotes(url.searchParams.getAll("symbol"));
  if (what === "company-ratings") return grades;
  if (what === "status") {
    const symbols = await stockSymbols();
    return { ...bulkStatus(symbols, downloading), companies: companyStatus(symbols, fetchingCompanies), ranking, lateSince: lateSince() };
  }
  if (what === "measures") return MEASURES;
  if (what === "screen") return screenStocks(await body(req), { grades, prices: ratings });
  if (what === "values" && !arg) return values(await body(req), { grades, prices: ratings });
  if (what === "live") return live(readRequest(await body(req)));
  if (what === "growth" && arg) return quarterlyGrowth(arg).get(arg) ?? null;
  if (what === "reports") return stockReport(arg ?? "");
  if (what === "market") return market(bulkStatus(await stockSymbols(), downloading));
  if (what === "watch") {
    if (req.method === "GET") return readLists(db);
    if (req.method !== "PUT" && req.method !== "DELETE") throw new HttpError(405, "Not allowed");
    const id = Number(arg);
    const target = url.searchParams.get("symbol");
    const adding = req.method === "PUT";
    if (target && adding) await known(target);
    const lists = readLists(db);
    if (arg && !lists.some(l => l.id === id)) throw new HttpError(404, "List no longer exists. Reload to refresh.");
    if (target !== null) {
      if (!arg || !target) throw new HttpError(400, "Choose a list and symbol");
      setMember(db, id, target, adding);
    } else if (adding) {
      const name = url.searchParams.get("name")?.trim();
      if (!name || name.length > 60) throw new HttpError(400, "Enter a name of 1–60 characters");
      if (lists.some(l => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) {
        throw new HttpError(409, "Name already in use");
      }
      if (arg) renameList(db, id, name);
      else createList(db, name);
    } else {
      if (!arg || lists.length <= 1) throw new HttpError(409, "Keep at least one list");
      deleteList(db, id);
    }
    return readLists(db);
  }
  if (what === "owners" && arg) return owners(arg);
  if (what === "groups") return groupTable();
  const symbol = await known(arg ?? "");
  if (what === "news") return news(symbol);
  if (what === "industry") {
    return { view: industryOf(symbol), complete: bulkStatus(await stockSymbols(), downloading).complete && companyStatus(await stockSymbols(), fetchingCompanies).complete };
  }
  if (what === "company" && !symbol.startsWith("^")) return numbers(symbol);
  if (what === "values" && !symbol.startsWith("^")) return measured(symbol);
  if (what === "history") return history(symbol);
  if (what === "row") return row(symbol);
  if (what === "financials" && !symbol.startsWith("^")) return companyFinancials(symbol, (await history(symbol)).splits);
  throw new HttpError(404, "Not found");
}

async function handle(req: IncomingMessage, res: ServerResponse) {
  // Joined rather than resolved, so that a path like "//" stays a path.
  const url = URL.parse(`http://localhost${req.url}`);
  if (!url) {
    res.writeHead(400).end("Bad request");
    return;
  }
  if (url.pathname.startsWith("/api/")) {
    try {
      const body = JSON.stringify(await api(req, url));
      res.writeHead(200, { "content-type": "application/json" }).end(body);
    } catch (error) {
      const status = error instanceof HttpError ? error.status : 502;
      if (status >= 500) console.error(url.pathname, error);
      res.writeHead(status, { "content-type": "application/json" }).end(JSON.stringify({ error: (error as Error).message }));
    }
    return;
  }
  const file = resolve(DIST, `.${url.pathname === "/" ? "/index.html" : url.pathname}`);
  const type = TYPES[extname(file)];
  if (!file.startsWith(`${DIST}/`) || !type || !existsSync(file)) {
    res.writeHead(404).end("Not found");
    return;
  }
  res.writeHead(200, { "content-type": `${type}; charset=utf-8` });
  createReadStream(file).pipe(res);
}

createServer(handle).listen(PORT, HOST, () => {
  console.log(`Stock desk is at http://localhost:${PORT}`);
  if (!SEC_CONTACT) console.log("Tip: set SEC_CONTACT to your email address if company figures are missing (see the README).");
  // From the prices kept from last time, so the reports don't wait for the download.
  void allSymbols().then(buildReports, () => {});
  // And the rankings, the same way.
  void rank().catch((error) => console.error("Couldn't work out the rankings:", error.message));
  if (BULK) {
    void refresh();
    setInterval(() => void refresh(), 3_600_000).unref();
  }
  allSymbols().then(
    (s) => console.log(`${s.length} US stocks to search.`),
    (e) => console.error("Couldn't get the symbol list:", e.message),
  );
});
