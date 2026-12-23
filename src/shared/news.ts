// Headlines about a stock from Yahoo's search.
import { yahooName } from "./spark.ts";
import type { Headline } from "./types.ts";

export const newsUrl = (symbol: string) => `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(yahooName(symbol))}&quotesCount=0&newsCount=40`;

export interface SearchAnswer {
  news?: { title?: string; publisher?: string; link?: string; providerPublishTime?: number; relatedTickers?: string[] }[];
}

/** Newest first; only those the source itself ties to the stock, with a web link. */
export function parseNews(symbol: string, answer: SearchAnswer): Headline[] {
  const ticker = yahooName(symbol);
  const day = new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" });
  return (answer.news ?? [])
    .flatMap((n) =>
      n.title && n.providerPublishTime && n.link?.startsWith("https://") && n.relatedTickers?.includes(ticker)
        ? [{ title: n.title, publisher: n.publisher ?? "", link: n.link, time: n.providerPublishTime, day: day.format(n.providerPublishTime * 1000) }]
        : [],
    )
    .sort((a, b) => b.time - a.time);
}
