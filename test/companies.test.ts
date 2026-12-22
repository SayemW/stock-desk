import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "stock-desk-"));
const { allCompanies, companyStatus, downloadCompanies, quarterlyGrowth } = await import("../src/server/companies.ts");
const { download } = await import("../src/server/bulk.ts");
const { annualFigures, sharesOutstanding } = await import("../src/server/financials.ts");
const { db } = await import("../src/server/db.ts");

const annual = annualFigures({}, undefined);

test("figures are fetched again only after a new filing, and a failure keeps the old ones", async () => {
  let latest = "a";
  let records = 0;
  let broken = false;
  const source = {
    state: async (symbol: string) => (symbol === "ETF" ? null : { cik: 1, sic: "3571", industry: "Computers", latest }),
    record: async () => {
      if (broken) throw new Error("offline");
      records++;
      return { quarters: [], years: [], annual, shares: records, trailing: { eps: null, sales: null } };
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
  assert.equal(sharesOutstanding(data, Date.parse("2026-12-22")), 7);
  assert.equal(sharesOutstanding(data, Date.parse("2026-01-01")), null); // not yet counted then
});

test("a refusal is waited out, and a lasting one stops the pass", async () => {
  const { HttpError } = await import("../src/server/fetch.ts");
  let asked = 0;
  let refusals = 1;
  const source = {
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
  const save = db.prepare("INSERT INTO companies VALUES (?, ?, 'a', ?, 0)");
  for (const [symbol, days] of [["CURRENT", 200], ["OLD", 201], ["FAILED", 0], ["FUTURE", -1]] as const) {
    const quarters = [
      { end: date(250), epsChange: 90, salesChange: 50 },
      { end: date(days), epsChange: null, salesChange: 0 },
    ];
    save.run(symbol, symbol === "FAILED" ? "failed" : "ok", JSON.stringify({ quarters }));
  }
  assert.deepEqual([...quarterlyGrowth().keys()], ["CURRENT"]);
  assert.deepEqual(quarterlyGrowth("CURRENT").get("CURRENT"), { end: date(200), epsChange: null, salesChange: 0 });
  assert.equal(quarterlyGrowth("OLD").size, 0);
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
  assert.equal(sharesOutstanding(data, today), 876);
  assert.equal(sharesOutstanding({ facts: { dei: data.facts.dei } }, today), null);
});

test("figures read the old way are fetched again without waiting a day", async () => {
  const { db } = await import("../src/server/db.ts");
  let fetched = 0;
  const source = {
    state: async () => ({ cik: 1, sic: "1", industry: "", latest: "x" }),
    record: async () => (fetched++, { quarters: [], years: [], annual: {} as never, shares: 1, trailing: { eps: null, sales: null } }),
  };
  await downloadCompanies(["OLD"], { source, each: 0 });
  await downloadCompanies(["OLD"], { source, each: 0 });
  assert.equal(fetched, 1);
  db.prepare("UPDATE companies SET filed = 'x []' WHERE symbol = 'OLD'").run();
  await downloadCompanies(["OLD"], { source, each: 0 });
  assert.equal(fetched, 2);
});

test("companies that fail are paced like those that don't", async () => {
  const source = { state: async () => { throw new Error("down"); }, record: async () => { throw new Error("down"); } };
  const started = Date.now();
  await downloadCompanies(["F1", "F2", "F3"], { source, each: 40, workers: 1 });
  assert.ok(Date.now() - started >= 115);
});
