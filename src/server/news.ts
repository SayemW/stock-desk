// Recent headlines about a stock, as links.
import { cached } from "./db.ts";
import { politeClient } from "./fetch.ts";
import { newsUrl, parseNews, type SearchAnswer } from "../shared/news.ts";
import type { Headline } from "../shared/types.ts";

const get = politeClient(500);

export const news = (symbol: string): Promise<Headline[]> =>
  cached(`news:${symbol}`, 15 * 60_000, async () => parseNews(symbol, (await (await get(newsUrl(symbol))).json()) as SearchAnswer));
