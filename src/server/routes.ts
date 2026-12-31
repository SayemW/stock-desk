// What answers each /api address. A new one is a line in one of the two lists.
import type { IncomingMessage } from "node:http";
import { INDEXES } from "../shared/market.ts";
import { isGroup } from "../shared/industry.ts";
import { MEASURES } from "../shared/measures.ts";
import { infoOf, searchAll } from "../shared/funds.ts";
import { checkSent } from "./alert-check.ts";
import { alertQuotes } from "./alerts.ts";
import { HttpError } from "./fetch.ts";
import { groupHistory, inGroup, stocksReport } from "./group-routes.ts";
import { groupRows, groupsDay } from "./groups.ts";
import { intraday, readEvery } from "./intraday.ts";
import { lists } from "./list-routes.ts";
import { live, readRequest } from "./live.ts";
import { missing, screenStocks, values } from "./measures.ts";
import { news } from "./news.ts";
import { own, ownItem } from "./own-routes.ts";
import { owners } from "./owners.ts";
import { onPastDay } from "./past-routes.ts";
import { homeTimes } from "./ready-times.ts";
import { figureStatus, priceStatus, ranks, status, storedDays, storedIndex } from "./refresh.ts";
import { market, report } from "./reports.ts";
import type { Person } from "./sessions.ts";
import { figures, funds, known, measured, numbers, ratedOf, row, traded } from "./stock.ts";
import { allSymbols } from "./symbols.ts";
import { history } from "./yahoo.ts";

const MAX_BODY = 200_000;

export async function body(req: IncomingMessage): Promise<unknown> {
  // Only the app's own page sends JSON without the browser asking first.
  if ((req.method !== "POST" && req.method !== "PUT") || !req.headers["content-type"]?.startsWith("application/json")) throw new HttpError(405, "Send JSON");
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

async function find(text: string) {
  const indexes = INDEXES.map(({ symbol, name }) => ({ symbol, name, exchange: "index" }));
  return searchAll([...indexes, ...(await allSymbols())], (await funds()).map(infoOf), text);
}

/** Until every stock is there, the groups may still change. */
const complete = async () => (await priceStatus()).complete && (await figureStatus()).complete;

/** `person` is null for a visitor who hasn't signed in. */
interface Request { req: IncomingMessage; query: URLSearchParams; person: Person | null }

/** Addresses by themselves: /api/NAME. */
const GENERAL: Record<string, (request: Request) => unknown> = {
  search: ({ query }) => find(query.get("q") ?? ""),
  ratings: () => ranks().prices,
  "alert-quotes": ({ query }) => alertQuotes(query.getAll("symbol")),
  "alert-check": async ({ req }) => checkSent(await body(req)),
  "company-ratings": () => ranks().grades,
  status,
  measures: () => MEASURES,
  screen: async ({ req }) => ({ ...screenStocks(await body(req), ranks()), ...missing(await priceStatus()) }),
  values: async ({ req }) => values(await body(req), ranks()),
  live: async ({ req }) => live(readRequest(await body(req))),
  market: async () => ({ ...market(await priceStatus()), times: homeTimes() }),
  groups: async () => ({ groups: groupRows(), asOf: groupsDay(), complete: await complete() }),
  watch: ({ req, query, person }) => lists(req, person, undefined, query),
  own: ({ req, query, person }) => own(req, person, query, () => body(req)),
};

/** Addresses about something: /api/NAME/ARG. */
const ABOUT: Record<string, (arg: string, request: Request) => unknown> = {
  reports: async (name) => stocksReport(name, await complete(), ranks()) ?? report(name, await priceStatus(), (await figureStatus()).complete, ranks()),
  watch: (id, { req, query, person }) => lists(req, person, id, query),
  owners,
  /** `since`, in seconds, leaves out the bars before it, for the page's once-a-minute look. */
  intraday: async (symbol, { query }) => {
    const answer = await intraday(await traded(symbol), readEvery(query.get("every")));
    const since = Number(query.get("since"));
    return { ...answer, bars: answer.bars.filter((b) => b.at >= since) };
  },
};

/** The same, for whatever has prices. */
const OF_TRADED: Record<string, (symbol: string) => unknown> = { news, history, row };
/** The same, for a stock or an index that has to exist. */
const OF_SYMBOL: Record<string, (symbol: string) => unknown> = { industry: (symbol) => inGroup(symbol, ranks()) };
/** The same, for a stock only. */
const OF_STOCK: Record<string, (symbol: string) => unknown> = {
  company: numbers,
  values: measured,
  rated: (symbol) => ratedOf(symbol, ranks()),
  financials: async (symbol) => figures(symbol, await history(symbol)),
};

const from = <T>(routes: Record<string, T>, name: string) => (Object.hasOwn(routes, name) ? routes[name] : undefined);

/** Every first part of an address under /api. */
export const NAMES = [GENERAL, ABOUT, OF_TRADED, OF_SYMBOL, OF_STOCK].flatMap(Object.keys);

/** `person` is null for a visitor who hasn't signed in, never for the app on one's own computer. */
export async function api(req: IncomingMessage, url: URL, person: Person | null): Promise<unknown> {
  const [, , name = "", arg, item] = url.pathname.split("/").map(decodeURIComponent);
  const request = { req, query: url.searchParams, person };
  const day = url.searchParams.get("day");
  // Never today's answer instead: a past day's page must not mix the two.
  if (day !== null) return onPastDay({ name, arg, day, body: () => body(req) });
  if (!arg) {
    const route = from(GENERAL, name);
    if (route) return route(request);
    throw new HttpError(404, "Not found");
  }
  if (name === "own") return ownItem(req, person, { kind: arg, item: item ?? "" }, () => body(req));
  const route = from(ABOUT, name);
  if (route) return route(arg, request);
  if (isGroup(arg) && name === "history") return groupHistory(arg, await storedDays(await storedIndex(false)));
  const ofTraded = from(OF_TRADED, name);
  if (ofTraded) return ofTraded(await traded(arg));
  const symbol = await known(arg);
  const ask = from(OF_SYMBOL, name) ?? (symbol.startsWith("^") ? undefined : from(OF_STOCK, name));
  if (!ask) throw new HttpError(404, "Not found");
  return ask(symbol);
}
