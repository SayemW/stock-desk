// Recent headlines about a stock, as links.
import { cached } from "./db.ts";
import { politeClient } from "./fetch.ts";
import type { Headline } from "../shared/types.ts";

const get = politeClient(500);

interface SearchAnswer {
  news?: { title?: string; publisher?: string; link?: string; providerPublishTime?: number; relatedTickers?: string[] }[];
}

/** Newest first; only those the source itself ties to the stock, with a web link. */
export function parseNews(symbol: string, answer: SearchAnswer): Headline[] {
  const ticker = symbol.replace(".", "-");
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
  return (answer.news ?? [])
    .flatMap((n) =>
      n.title && n.providerPublishTime && n.link?.startsWith("https://") && n.relatedTickers?.includes(ticker)
        ? [{ title: n.title, publisher: n.publisher ?? "", link: n.link, time: n.providerPublishTime, day: day.format(n.providerPublishTime * 1000) }]
        : [],
    )
    .sort((a, b) => b.time - a.time);
}

export function news(symbol: string): Promise<Headline[]> {
  return cached(`news:${symbol}`, 15 * 60_000, async () => {
    const q = encodeURIComponent(symbol.replace(".", "-"));
    const url = `https://query1.finance.yahoo.com/v1/finance/search?q=${q}&quotesCount=0&newsCount=40`;
    return parseNews(symbol, (await (await get(url)).json()) as SearchAnswer);
  });
}
