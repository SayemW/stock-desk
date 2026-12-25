// Funds at one's own computer, where the server answers: what has prices is there, and what is of companies isn't.
import assert from "node:assert/strict";
import type { IncomingMessage } from "node:http";
import { test } from "node:test";
import type { History, Row, SymbolInfo, Watchlist } from "../src/shared/types.ts";

globalThis.fetch = async (input) => { throw new Error(`Nothing outside is to be asked: ${new URL(String(input)).hostname}`); };
const { db } = await import("../src/server/db.ts");
const { api } = await import("../src/server/routes.ts");
const { allSymbols } = await import("../src/server/symbols.ts");

const keep = (key: string, value: unknown) => db.prepare("INSERT OR REPLACE INTO cache VALUES (?, ?, ?)").run(key, JSON.stringify(value), Date.now() + 3_600_000);
const bars = Array.from({ length: 60 }, (_, i) => ({ time: new Date(Date.UTC(2026, 9, 1 + i)).toISOString().slice(0, 10), open: 10, high: 11, low: 9, close: 10 + i / 10, volume: 1000 }));
keep("symbols:3", [{ symbol: "AAPL", name: "Apple Inc.", exchange: "Nasdaq" }]);
keep("etfs:1", [{ symbol: "SPY", name: "State Street SPDR S&P 500 ETF Trust", exchange: "NYSE Arca" }]);
for (const symbol of ["SPY", "^GSPC"]) keep(`history:2:${symbol}`, { symbol, bars, splits: [], firstTradeDate: "1993-01-29", fetchedAt: "" });

const person = { id: 0, name: "" } as Parameters<typeof api>[2];
const ask = <T>(path: string, method = "GET") => api({ method, headers: {} } as IncomingMessage, new URL(`http://desk.example/api/${path}`), person) as Promise<T>;

test("a fund is found, opened and put on a list like a stock", async () => {
  assert.deepEqual((await ask<SymbolInfo[]>("search?q=spy")).map((s) => [s.symbol, s.fund]), [["SPY", "ETF"]]);
  assert.equal((await ask<History>("history/SPY?recent=1")).bars.length, 60);
  const row = await ask<Row>("row/SPY");
  assert.deepEqual([row.name, row.price, row.epsChange, row.marketValue], ["State Street SPDR S&P 500 ETF Trust", 15.9, null, undefined]);
  const [list] = await ask<Watchlist[]>("watch");
  assert.ok((await ask<Watchlist[]>(`watch/${list!.id}?symbol=SPY`, "PUT"))[0]!.symbols.includes("SPY"));
});

test("it has nothing of a company, and counts among no stocks", async () => {
  for (const name of ["values", "financials", "company", "rated", "industry"]) await assert.rejects(ask(`${name}/SPY`), /No US stock/, name);
  assert.deepEqual((await allSymbols()).map((s) => s.symbol), ["AAPL"]);
  await assert.rejects(ask("history/NOPE"), /No US stock/);
});
