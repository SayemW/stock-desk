// A blank check that has merged with a company: its own numbers of shares end with SEC's notice of that.
import assert from "node:assert/strict";
import { test } from "node:test";

process.env.SEC_CONTACT = "nobody@example.com";
const { downloadCompanies, storedCompany } = await import("../src/server/companies.ts");
const { db } = await import("../src/server/db.ts");
const { ceasedShell, sinceShell } = await import("../src/server/former-shell.ts");

const CIK = 77, ago = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

test("a company says by item 5.06 of its newest such notice that it's no longer a shell", () => {
  const list = { form: ["8-K/A", "8-K", "8-K12B", "10-Q", "8-K"], items: ["5.06,9.01", "2.02,9.01", "2.01,5.06,9.01", "", "5.06"], filingDate: ["2026-12-20", "2026-12-11", "2026-12-09", "2026-11-16", "2019-03-01"] };
  assert.equal(ceasedShell(list), "2026-12-09");
  assert.equal(ceasedShell({ form: ["8-K"], items: ["5.02,5.07"], filingDate: ["2026-12-20"] }), null);
});

test("only the numbers of shares from before the notice go", () => {
  const counts = ["2026-08-14", "2026-11-16", "2026-12-09"].map((from, i) => ({ from, shares: i + 1 }));
  assert.deepEqual([null, "2019-03-01", "2026-12-09", "2026-12-23"].map((day) => sinceShell(counts, day).length), [3, 3, 1, 0]);
});

test("a merged blank check has no number of shares from the night of its notice until its own report", async (t) => {
  db.prepare("INSERT OR REPLACE INTO cache VALUES ('symbols:3', ?, ?)").run(JSON.stringify([{ symbol: "OAK", name: "Oak Corp", exchange: "Nasdaq" }]), Date.now());
  const cover = (accn: string, filed: string, val: number) => ({ end: filed, val, accn, filed, form: "10-Q" });
  const shell = { form: "10-Q", day: ago(40), end: ago(90), accn: "0-1", items: "" }, notice = { form: "8-K", day: ago(20), end: "", accn: "0-2", items: "2.01,5.06,9.01" }, own = { form: "10-Q", day: ago(9), end: ago(15), accn: "0-3", items: "" };
  const nights: [typeof shell[], object[], number | null][] = [[[shell], [cover("0-1", shell.day, 9e6)], 9e6], [[notice, shell], [cover("0-1", shell.day, 9e6)], null], [[own, notice, shell], [cover("0-1", shell.day, 9e6), cover("0-3", own.day, 33e6)], 33e6]];
  for (const [filings, covers, shares] of nights) {
    db.exec("DELETE FROM cache WHERE key NOT LIKE 'symbols:%'; UPDATE companies SET checked_at = 0");
    t.mock.method(globalThis, "fetch", async (url: string) => {
      const json = (data: unknown) => new Response(JSON.stringify(data));
      if (url.includes("company_tickers")) return json({ 0: { cik_str: CIK, ticker: "OAK" } });
      if (url.includes("/submissions/")) return json({ name: "OAK CORP", tickers: ["OAK"], sic: "6770", sicDescription: "Blank checks", filings: { recent: {
        form: filings.map((f) => f.form), filingDate: filings.map((f) => f.day), reportDate: filings.map((f) => f.end), items: filings.map((f) => f.items), accessionNumber: filings.map((f) => f.accn),
        primaryDocument: filings.map(() => "x.htm"), isInlineXBRL: filings.map(() => 0) } } });
      if (url.includes("/companyfacts/")) return json({ facts: { dei: { EntityCommonStockSharesOutstanding: { units: { shares: covers } } } } });
      return new Response("", { status: 404 });
    });
    await downloadCompanies(["OAK"], { each: 0, pause: 0 });
    const { shares: shown, ceasedShell: ceased } = storedCompany("OAK")!;
    assert.deepEqual([shown, ceased], [shares, shares ? undefined : notice.day], filings.map((f) => f.form).join());
    t.mock.restoreAll();
  }
});
