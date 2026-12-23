import assert from "node:assert/strict";
import { test } from "node:test";
import { parseNews } from "../src/shared/news.ts";

test("headlines tied to the stock, with a web link, newest first", () => {
  const n = (title: string, providerPublishTime: number, tickers: string[], link = "https://example.com/a") => ({
    title, providerPublishTime, relatedTickers: tickers, link, publisher: "P",
  });
  const list = parseNews("BRK.B", { news: [
    n("older", 1_700_000_000, ["BRK-B"]),
    n("newer", 1_800_000_000, ["X", "BRK-B"]),
    n("about another", 1_900_000_000, ["X"]),
    n("odd link", 1_900_000_000, ["BRK-B"], "javascript:alert(1)"),
  ] });
  assert.deepEqual(list.map((h) => h.title), ["newer", "older"]);
  assert.equal(list[1]!.day, "2023-11-14");
});
