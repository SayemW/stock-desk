import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { allCompanies, companyStatus, downloadCompanies, quarterlyGrowth, storedCompany } = await import("../src/server/companies.ts");
const { download } = await import("../src/server/bulk.ts");
const { annualFigures, yearlyReturns } = await import("../src/server/financials.ts");
const { shareCounts } = await import("../src/server/facts.ts");

const none = { eps: null, sales: null };
const sharesOutstanding = (...args: Parameters<typeof shareCounts>) => shareCounts(...args).at(-1)?.shares ?? null;
const { db } = await import("../src/server/db.ts");

const annual = annualFigures({}, undefined);

test("figures are fetched again only after a new filing, and a failure keeps the old ones", async () => {
  let latest = "a";
  let records = 0;
  let broken = false;
  const source = {
    oldSplits: async () => [],
    state: async (symbol: string) => (symbol === "ETF" ? null : { cik: 1, sic: "3571", industry: "Computers", latest }),
    record: async () => {
      if (broken) throw new Error("offline");
      records++;
      return { quarters: [], years: [], annual, shares: records, trailing: none, trailing5: none, annuals: [], counts: [] };
    },
  };
  const run = async () => {
    db.prepare("UPDATE companies SET checked_at = 0").run();
    await downloadCompanies(["AAA", "ETF"], { source, each: 0 });
  };
  await run();
  await run();
  assert.equal(records, 1);
  assert.deepEqual(companyStatus(["AAA", "ETF"], false), { expected: 2, loaded: 1, noData: 1, failed: 0, running: false, complete: true });
  latest = "b";
  broken = true;
  await run();
  assert.equal(companyStatus(["AAA", "ETF"], false).complete, false);
  assert.equal([...allCompanies(["AAA"])][0]!.shares, 1);
  broken = false;
  await run();
  assert.equal([...allCompanies(["AAA"])][0]!.shares, 2);
  // A split that the price download learns of later.
  await download(["AAA"], async () => ({
    symbol: "AAA", bars: [], splits: [{ date: "2026-12-01", ratio: 4 }], firstTradeDate: null, fetchedAt: "",
  }));
  await run();
  assert.equal([...allCompanies(["AAA"])][0]!.shares, 3);
});

test("a year's totals and closing balances are read for that year only", () => {
  const data = { facts: {
    "us-gaap": {
      NetIncomeLoss: { units: { USD: [
        { start: "2025-01-01", end: "2025-12-31", val: 40, filed: "2026-02-01" },
        { start: "2025-10-01", end: "2025-12-31", val: 9, filed: "2026-02-01" },
        { start: "2025-01-01", end: "2025-12-31", val: 0.04, filed: "2026-04-01", form: "DEF 14A" },
      ] } },
      StockholdersEquity: { units: { USD: [{ end: "2025-12-31", val: 200, filed: "2026-02-01" }, { end: "2026-03-31", val: 210, filed: "2026-05-01" }] } },
    },
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-04-20", val: 7, filed: "2026-05-01" }] } } },
  } };
  const figures = annualFigures(data, "2025-12-31");
  assert.deepEqual([figures.netIncome, figures.equity, figures.grossProfit], [40, 200, null]);
  assert.equal(sharesOutstanding(data, [], Date.parse("2026-12-22")), 7);
  assert.equal(sharesOutstanding(data, [], Date.parse("2026-01-01")), null); // not yet counted then
});

test("a refusal is waited out, and a lasting one stops the pass", async () => {
  const { HttpError } = await import("../src/server/fetch.ts");
  let asked = 0;
  let refusals = 1;
  const source = {
    oldSplits: async () => [],
    state: async () => {
      asked++;
      if (refusals-- > 0) throw new HttpError(429, "slow down");
      return null;
    },
    record: async () => {
      throw new Error("not reached");
    },
  };
  await downloadCompanies(["W1"], { source, pause: 1, each: 0 });
  assert.deepEqual([asked, companyStatus(["W1"], false).noData], [2, 1]);
  asked = 0;
  refusals = 99;
  await downloadCompanies(["S1", "S2", "S3"], { source, workers: 1, pause: 1, each: 0 });
  assert.equal(asked, 3);
});

test("both workers keep to a wait the other lengthens, and both stop when one is shut out", async () => {
  const { HttpError } = await import("../src/server/fetch.ts");
  const calls: [string, number][] = [];
  const start = Date.now();
  const source = {
    oldSplits: async () => [],
    state: async (symbol: string) => {
      calls.push([symbol, Date.now() - start]);
      if (symbol === "P2") await new Promise((r) => setTimeout(r, 40));
      throw new HttpError(429, "slow down");
    },
    record: async () => {
      throw new Error("not reached");
    },
  };
  await downloadCompanies(["P1", "P2", "P3"], { source, pause: 100, each: 0 });
  assert.ok(calls.filter(([s]) => s === "P1")[1]![1] >= 130, JSON.stringify(calls));
  assert.equal(calls.filter(([s]) => s === "P1").length, 3);
  assert.ok(!calls.some(([s]) => s === "P3"));
});

test("screen growth uses the newest quarter up to 200 days old and skips failed refreshes", () => {
  const date = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const save = db.prepare("INSERT INTO companies (symbol, outcome, filed, data, checked_at) VALUES (?, ?, 'a', ?, 0)");
  for (const [symbol, days] of [["CURRENT", 200], ["OLD", 201], ["FAILED", 0], ["FUTURE", -1]] as const) {
    const quarters = [
      { end: date(250), epsChange: 90, salesChange: 50 },
      { end: date(days), epsChange: null, salesChange: 0 },
    ];
    save.run(symbol, symbol === "FAILED" ? "failed" : "ok", JSON.stringify({ quarters }));
  }
  assert.deepEqual([...quarterlyGrowth().keys()], ["CURRENT"]);
  assert.deepEqual(quarterlyGrowth().get("CURRENT"), { end: date(200), epsChange: null, salesChange: 0 });
});

test("a share count from years ago gives way to the one in the latest earnings per share", () => {
  const today = Date.parse("2026-12-22");
  const data = { facts: {
    dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2010-10-27", val: 122, filed: "2010-11-02" }] } } },
    "us-gaap": { WeightedAverageNumberOfDilutedSharesOutstanding: { units: { shares: [
      { start: "2026-01-01", end: "2026-09-30", val: 884, filed: "2026-10-29" },
      { start: "2026-07-01", end: "2026-09-30", val: 876, filed: "2026-10-29" },
    ] } } },
  } };
  assert.equal(sharesOutstanding(data, [], today), 876);
  assert.equal(sharesOutstanding({ facts: { dei: data.facts.dei } }, [], today), null);
});

test("a share count filed before a split is put on today's shares, and a later one left as it is", () => {
  const today = Date.parse("2026-12-22");
  const counted = (filed: string) => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-11-02", val: 14_191_136, filed }] } } } } });
  const splits = [{ date: "2024-05-01", ratio: 3 }, { date: "2026-12-08", ratio: 0.125 }];
  assert.equal(sharesOutstanding(counted("2026-11-04"), splits, today), 1_773_892);
  assert.equal(sharesOutstanding(counted("2026-12-09"), splits, today), 14_191_136);
});

test("share counts are kept for each report, newest last", () => {
  const count = (end: string, filed: string, val: number) => ({ end, filed, val });
  const data = { facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [
    count("2024-01-31", "2024-02-02", 5), count("2026-04-28", "2026-05-01", 100), count("2026-07-29", "2026-08-01", 300), count("2026-10-28", "2026-11-01", 90),
    count("2026-04-28", "2026-08-20", 101), count("2026-01-30", "2026-08-25", 80),
  ] } } } } };
  assert.deepEqual(shareCounts(data, [{ date: "2026-09-01", ratio: 0.1 }], Date.parse("2026-12-22")),
    [{ from: "2026-05-01", shares: 10 }, { from: "2026-08-01", shares: 30 }, { from: "2026-11-01", shares: 90 }]);
});

test("the count is the one that tells of the latest day, on the cover or in the earnings per share, and none is ever 0", () => {
  const today = Date.parse("2026-12-22");
  type Fact = { start?: string; end: string; filed: string; val: number };
  const facts = (tag: string, list: Fact[]) => ({ [tag]: { units: { shares: list } } });
  const cover = (end: string, filed: string, val: number) => ({ end, filed, val });
  const quarter = { start: "2026-07-01", end: "2026-09-30", filed: "2026-11-05", val: 700 };
  const read = (covers: Fact[], averages: Fact[]) => shareCounts({ facts: {
    dei: facts("EntityCommonStockSharesOutstanding", covers),
    "us-gaap": facts("WeightedAverageNumberOfDilutedSharesOutstanding", averages),
  } }, [], today).at(-1);
  assert.deepEqual(read([cover("2026-10-30", "2026-11-05", 710)], [quarter]), { from: "2026-11-05", shares: 710 }, "the cover's day is later");
  assert.deepEqual(read([cover("2026-04-30", "2026-05-05", 11)], [quarter]), { from: "2026-11-05", shares: 700 }, "the cover is half a year old");
  assert.deepEqual(read([cover("2026-10-30", "2026-11-05", 0)], [quarter]), { from: "2026-11-05", shares: 700 }, "a cover with 0");
});

test("a foreign company's yearly count isn't used: the listing may be a receipt for several shares", () => {
  const counted = (form: string) => ({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: [{ end: "2026-03-31", val: 13e9, filed: "2026-06-20", form }] } } } } });
  const today = Date.parse("2026-12-22");
  assert.equal(sharesOutstanding(counted("20-F"), [], today), null);
  assert.equal(sharesOutstanding(counted("40-F/A"), [], today), null);
  assert.equal(sharesOutstanding(counted("S-1/A"), [], today), null, "a prospectus is of before the sale");
  for (const form of ["10-K", "10-Q/A", "10-KT"]) assert.equal(sharesOutstanding(counted(form), [], today), 13e9);
});

test("return on equity's figures are given for each year, null where not filed", () => {
  const year = (y: number, val: number) => ({ start: `${y}-01-01`, end: `${y}-12-31`, val, filed: `${y + 1}-02-01` });
  const data = { facts: { "us-gaap": {
    NetIncomeLoss: { units: { USD: [year(2024, 30), year(2025, 40)] } },
    StockholdersEquity: { units: { USD: [{ end: "2025-12-31", val: 200, filed: "2026-02-01" }] } },
  } } };
  assert.deepEqual(yearlyReturns(data, ["2024-12-31", "2025-12-31"]), [
    { end: "2024-12-31", netIncome: 30, equity: null }, { end: "2025-12-31", netIncome: 40, equity: 200 },
  ]);
});

test("an amended report's thousands tagged as dollars don't replace the figure, and a real correction does", () => {
  const year = (val: number, filed: string, form: string) => ({ start: "2024-01-01", end: "2024-12-31", val, filed, form });
  const profit = (...list: ReturnType<typeof year>[]) =>
    annualFigures({ facts: { "us-gaap": { NetIncomeLoss: { units: { USD: list } } } } }, "2024-12-31").netIncome;
  const first = year(-38_492_000, "2025-03-31", "10-K");
  assert.equal(profit(first, year(-39_250, "2025-04-15", "10-K/A")), -38_492_000);
  assert.equal(profit(first, year(-41_000_000, "2025-04-15", "10-K/A")), -41_000_000);
});

test("figures read the old way are fetched again without waiting a day", async () => {
  const { db } = await import("../src/server/db.ts");
  let fetched = 0;
  const source = {
    oldSplits: async () => [],
    state: async () => ({ cik: 1, sic: "1", industry: "", latest: "x" }),
    record: async () => (fetched++, { quarters: [], years: [], annual: {} as never, shares: 1, trailing: none, trailing5: none, annuals: [], counts: [] }),
  };
  await downloadCompanies(["OLD"], { source, each: 0 });
  await downloadCompanies(["OLD"], { source, each: 0 });
  assert.equal(fetched, 1);
  db.prepare("UPDATE companies SET filed = 'x []' WHERE symbol = 'OLD'").run();
  await downloadCompanies(["OLD"], { source, each: 0 });
  assert.equal(fetched, 2);
});

test("a company with covers left to read is read again the next day, not twice in a night", async () => {
  let fetched = 0;
  const source = {
    oldSplits: async () => [],
    state: async () => ({ cik: 1, sic: "1", industry: "", latest: "x y" }),
    record: async () => ({ quarters: [], years: [], annual: {} as never, shares: 1, trailing: none, trailing5: none, annuals: [], counts: [], unread: ++fetched === 1 }),
  };
  const night = (since: number) => downloadCompanies(["LEFT"], { source, each: 0, since });
  await night(Date.now() - 1000);
  await night(Date.now() - 1000);
  assert.equal(fetched, 1);
  assert.ok(!("unread" in storedCompany("LEFT")!));
  await night(Date.now() + 1000);
  await night(Date.now() + 1000);
  assert.equal(fetched, 2);
});

test("companies that fail are paced like those that don't", async () => {
  const source = { oldSplits: async () => [], state: async () => { throw new Error("down"); }, record: async () => { throw new Error("down"); } };
  const started = Date.now();
  await downloadCompanies(["F1", "F2", "F3"], { source, each: 40, workers: 1 });
  assert.ok(Date.now() - started >= 115);
});
