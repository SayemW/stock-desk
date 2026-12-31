import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, test } from "node:test";
import { bulkStatus, download } from "../src/server/bulk.ts";
import { db } from "../src/server/db.ts";
import { buildGroups } from "../src/server/groups.ts";
import { buildMeasures } from "../src/server/measures.ts";
import { reaches } from "../src/server/ready-home.ts";
import { makeServer } from "../src/server/server.ts";
import { lastClosedSession } from "../src/shared/calendar.ts";
import { INDEXES } from "../src/shared/market.ts";
import type { PastFile } from "../src/shared/ready-past.ts";
import { historyOf, type EtfsFile, type MarketFile, type StockFile } from "../src/shared/ready.ts";
import { readFiles } from "../src/shared/several.ts";
import type { Bar, History } from "../src/shared/types.ts";

const LAST = lastClosedSession(Date.now(), 0);
/** 450 weekdays up to the latest session. */
const DAYS = Array.from({ length: 640 }, (_, i) => new Date(Date.parse(LAST) - (639 - i) * 86_400_000)).filter((d) => d.getUTCDay() % 6).map((d) => d.toISOString().slice(0, 10)).slice(-450);
const history = (symbol: string): History => ({ symbol, splits: [], dividends: [], firstTradeDate: DAYS[0]!, fetchedAt: "",
  bars: DAYS.map((time, i): Bar => ({ time, open: 50 + i, high: 52 + i, low: 49 + i, close: 51 + i, volume: 1e6 + i })) });
const symbols = ["AAA", "BRK.B"].map((symbol) => ({ symbol, name: symbol, exchange: "NYSE" }));

const keep = db.prepare("INSERT INTO cache (key, value, fetched_at) VALUES (?, ?, ?)");
keep.run("symbols:3", JSON.stringify(symbols), Date.now());
keep.run("etfs:1", JSON.stringify([{ symbol: "SPY", name: "SPDR S&P 500", exchange: "NYSE Arca" }]), Date.now());
for (const symbol of [...INDEXES.map((i) => i.symbol), "AAA", "BRK.B"]) keep.run(`history:2:${symbol}`, JSON.stringify(history(symbol)), Date.now());

const server = makeServer(null, "127.0.0.1");
await new Promise<void>((resolve) => { server.listen(0, "127.0.0.1", resolve); });
after(() => server.close());
const get = (path: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/n/${path}`);
const read = async <T>(path: string) => await (await get(path)).json() as T;
const nameNow = async () => (await get("current")).text();

test("there is no set before there are prices, and then one whose files are made when asked for", async () => {
  assert.equal((await get("current")).status, 404);
  await download(["AAA", "BRK.B"], async (symbol) => history(symbol));
  assert.equal(bulkStatus(["AAA", "BRK.B"], false).complete, true);
  await buildGroups([], history("^GSPC").bars);
  await buildMeasures(symbols, history("^GSPC").bars);
  const night = await nameNow();
  assert.match(night, new RegExp(`^home-${LAST}-`));
  assert.equal(await nameNow(), night);
  assert.deepEqual((await read<{ symbols: string[] }>(`${night}/first`)).symbols, ["AAA", "BRK.B"]);
  assert.equal((await read<MarketFile>(`${night}/market`)).day, LAST);
  const { measured } = await read<StockFile>(`${night}/stock/AAA`);
  assert.deepEqual([measured.values.price, measured.priceDay], [history("").bars.at(-1)!.close, LAST]);
  assert.match((await get(`${night}/stock/AAA`)).headers.get("cache-control")!, /immutable/);
  assert.equal((await get("current")).headers.get("cache-control"), "no-store");
  assert.deepEqual(historyOf(await read<StockFile>(`${night}/stock/BRK.B`), "").bars, history("BRK.B").bars);
  assert.deepEqual((await read<EtfsFile>(`${night}/etfs`)).symbols, ["SPY"]);
  for (const path of ["table", "groups", "reports", "splits", "period/changeOver-3m", "weeks/%5EGSPC", "index/%5EIXIC"]) assert.equal((await get(`${night}/${path}`)).status, 200, path);
  for (const path of ["stock/NOPE", "period/changeOver-37d", "toString", "stock/", "stock/SPY", "known"]) assert.equal((await get(`${night}/${path}`)).status, 404, path);
});

test("several stocks come in one answer, each as it is by itself", async () => {
  const night = await nameNow(), answer = await get(`${night}/stocks/AAA,NOPE,BRK.B`);
  assert.deepEqual([answer.status, answer.headers.get("content-encoding"), answer.headers.get("cache-control")], [200, null, "no-store"]);
  const files = await readFiles(new Uint8Array(await answer.arrayBuffer()));
  assert.deepEqual([...files.keys()], ["AAA", "NOPE", "BRK.B"]);
  assert.equal(files.get("NOPE"), null);
  for (const symbol of ["AAA", "BRK.B"]) assert.deepEqual(JSON.parse(files.get(symbol)!), await read(`${night}/stock/${symbol}`));
  assert.deepEqual([(await get(`${night}/stocks/first`)).status, (await get("home-gone/stocks/AAA")).status], [400, 404]);
});

test("another pass over the stocks makes another set, and the one before it is gone", async () => {
  const before = await nameNow();
  await new Promise((resolve) => { setTimeout(resolve, 5); });
  await buildMeasures(symbols, history("^GSPC").bars);
  const now = await nameNow();
  assert.notEqual(now, before);
  assert.deepEqual([(await get(`${before}/first`)).status, (await get(`${now}/first`)).status], [404, 200]);
});

test("a past day has a file of its own, and a day without trading has none", async () => {
  const day = DAYS[300]!, file = await read<PastFile>(`past/${day}`);
  assert.deepEqual([file.table.asOf, file.table.symbols], [day, ["AAA", "BRK.B"]]);
  const weekend = Array.from({ length: 7 }, (_, i) => new Date(Date.parse(day) + i * 86_400_000).toISOString().slice(0, 10)).find((d) => !DAYS.includes(d))!;
  assert.equal((await get(`past/${weekend}`)).status, 404);
});

test("a set is given out as long as no day is missing after it but the one that the live price brings", () => {
  // 18 December 2026 is a Friday.
  const at = { sunday: "2026-12-20T15:00Z", "before the open": "2026-12-21T13:00Z", open: "2026-12-21T15:00Z", evening: "2026-12-21T23:00Z", night: "2026-12-22T06:00Z", "next day": "2026-12-22T15:00Z" };
  assert.deepEqual(Object.entries(at).filter(([, now]) => reaches("2026-12-18", Date.parse(now))).map(([when]) => when), ["sunday", "before the open", "open", "evening"]);
});
