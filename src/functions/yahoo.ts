// What the night's files don't have, asked of Yahoo when somebody looks: the whole history, prices
// within the day and headlines. Its long answers are handed on unread, as reading them takes longer
// than a function may; the page knows them by `x-form: yahoo` and reads them itself.
import { Hono, type Context } from "hono";
import { AS_IT_IS } from "./files.ts";
import type { Limits } from "./limits.ts";
import type { Asking, whoAsks } from "./who.ts";
import { EVERY, RANGES } from "../shared/intraday.ts";
import { newsUrl, parseNews, type SearchAnswer } from "../shared/news.ts";
import { yahooName } from "../shared/spark.ts";

/** `unread`: zipped as it comes, for handing on. */
export type Ask = (url: string, seconds: number, unread?: boolean) => Promise<Response>;

/** The host's word for keeping an answer for everybody near the same place. Node's `fetch` passes over it. */
const keptFor = (seconds: number) => ({ cf: { cacheEverything: true, cacheTtlByStatus: { "200-299": seconds, "300-599": 0 } } });
const HEADERS = { "user-agent": "stock-desk/0.1", "accept-encoding": "gzip" };
export const askYahoo: Ask = (url, seconds, unread = false) =>
  fetch(url, { ...keptFor(seconds), ...(unread && { encodeResponseBody: "manual" }), headers: HEADERS, redirect: "manual", signal: AbortSignal.timeout(10_000) });

const CHART = "https://query1.finance.yahoo.com/v8/finance/chart";
/** Seconds that an answer stays good, for everybody and in the browser. */
const FRESH = { history: 900, minutes: 50, news: 900 };

const refused = (c: Context, status: 400 | 404 | 502, error: string) => c.json({ error }, status, { "cache-control": "no-store" });

/** Null where there was no answer. A refusal goes to the log without the stock or who asked. */
async function asked(ask: Ask, url: string, seconds: number, unread = false): Promise<Response | null> {
  const answer = await ask(url, seconds, unread).catch((err: unknown) => void console.warn("Yahoo gave no answer:", err instanceof Error ? err.name : "unknown")) ?? null;
  if (answer && !answer.ok && answer.status !== 404) console.warn("Yahoo refused:", answer.status);
  return answer;
}

/** The first of these addresses that Yahoo answers; the last refusal, or null for none, where it answers none. */
async function firstOf(ask: Ask, urls: readonly string[], seconds: number): Promise<Response | null> {
  let last: Response | null = null;
  for (const url of urls) {
    last = await asked(ask, url, seconds, true);
    // Another range helps only where Yahoo didn't like this one.
    if (last?.status !== 400 && last?.status !== 422) return last;
    await last.body?.cancel();
  }
  return last;
}

/** Nothing of Yahoo's but the body and how it's packed: no cookies, and not its own word on keeping. */
function handedOn(answer: Response, seconds: number): Response {
  const headers = new Headers({ "content-type": "application/json", "cache-control": `private, max-age=${seconds}`, "x-form": "yahoo" });
  const packed = answer.headers.get("content-encoding");
  if (packed) headers.set("content-encoding", packed);
  return new Response(answer.body, { ...AS_IT_IS, headers });
}

export function yahooRoutes({ byTicket }: ReturnType<typeof whoAsks>, limits: Limits, ask: Ask = askYahoo) {
  const routes = new Hono<Asking>();
  /** Counted like the stock's file, and refused there if it isn't a symbol. */
  async function counted(c: Context<Asking>): Promise<string> {
    const symbol = c.req.param("symbol") ?? "";
    await limits.stocks(c.get("person"), [symbol]);
    return symbol;
  }
  const chart = async (c: Context, symbol: string, queries: readonly string[], seconds: number) => {
    const answer = await firstOf(ask, queries.map((q) => `${CHART}/${encodeURIComponent(yahooName(symbol))}?${q}`), seconds);
    if (answer?.ok) return handedOn(answer, seconds);
    await answer?.body?.cancel();
    return answer?.status === 404 ? refused(c, 404, `Yahoo has no prices for ${symbol}`) : refused(c, 502, `No prices for ${symbol} right now`);
  };

  routes.get("/history/:symbol", byTicket, async (c) =>
    // From before 1970, so that old stocks begin at their first day; `recent` are two years, for a fund that no night has.
    chart(c, await counted(c), [`${c.req.query("recent") ? "range=2y" : "period1=-2208988800&period2=9999999999"}&interval=1d&events=div%7Csplit`], FRESH.history));

  routes.get("/intraday/:symbol", byTicket, async (c) => {
    const every = EVERY.find((n) => String(n) === (c.req.query("every") ?? "5"));
    if (!every) return refused(c, 400, `Choose ${EVERY.join(", ")} minutes`);
    // Once a minute the page asks for what is new: the latest day has it, and is a fraction of the whole. If that
    // is another day than the page's last one, it asks for all of them again by itself.
    const ranges = c.req.query("since") ? ["1d"] : RANGES[every];
    return chart(c, await counted(c), ranges.map((range) => `range=${range}&interval=${every}m&includePrePost=false`), FRESH.minutes);
  });

  // Short enough to be read here, so the page gets what it gets at home.
  routes.get("/news/:symbol", byTicket, async (c) => {
    const symbol = await counted(c), answer = await asked(ask, newsUrl(symbol), FRESH.news);
    const found = answer?.ok ? (await answer.json().catch(() => null)) as SearchAnswer | null : null;
    return found ? c.json(parseNews(symbol, found), 200, { "cache-control": `private, max-age=${FRESH.news}` }) : refused(c, 502, "No news right now");
  });
  return routes;
}
