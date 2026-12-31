import assert from "node:assert/strict";
import { beforeEach, test, type TestContext } from "node:test";

const CONTACT = "nobody@example.com";
process.env.SEC_CONTACT = CONTACT;
const { filingState } = await import("../src/server/sec.ts");
const { KNOWN_NUMBERS } = await import("../src/server/sec-numbers.ts");
const { db } = await import("../src/server/db.ts");

const [symbol, known] = [...KNOWN_NUMBERS][0]!;
const LISTED = known + 1;

beforeEach(() => void db.prepare("DELETE FROM cache").run());

/** SEC with a ticker list that answers `list`, and the ticker in the record of company `holder`. */
function sec(t: TestContext, list: () => Response, holder: number) {
  const agents: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: { headers: Record<string, string> }) => {
    agents.push(`${new URL(url).hostname} ${init.headers["user-agent"]}`);
    if (url.includes("company_tickers")) return list();
    // It reports: one that doesn't is looked for by its name as well.
    const recent = { form: ["10-K"], filingDate: ["2026-02-20"], reportDate: ["2025-12-31"], accessionNumber: ["1-26-1"], items: [""], primaryDocument: ["x.htm"], isInlineXBRL: [0] };
    const tickers = url.includes(String(holder).padStart(10, "0")) ? [symbol.replace(".", "-")] : [];
    return new Response(JSON.stringify({ tickers, sic: "", sicDescription: "", filings: { recent } }));
  });
  return agents;
}
const list = () => new Response(JSON.stringify({ 0: { cik_str: LISTED, ticker: symbol.replace(".", "-") } }));

test("the ticker list's number is taken when the company's record has the ticker", async (t) => {
  const agents = sec(t, list, LISTED);
  assert.equal((await filingState(symbol))?.cik, LISTED);
  assert.deepEqual(agents.filter((a) => !/^(www|data)\.sec\.gov /.test(a)), []);
});

test("a number whose record doesn't have the ticker isn't taken", async (t) => {
  sec(t, list, known);
  assert.equal((await filingState(symbol))?.cik, known);
});

test("the number is still found when the ticker list can't be had", async (t) => {
  for (const status of [403, 503]) {
    db.prepare("DELETE FROM cache").run();
    sec(t, () => new Response("", { status }), known);
    assert.equal((await filingState(symbol))?.cik, known);
    t.mock.restoreAll();
  }
});

test("the contact address isn't in what's stored", async (t) => {
  const agents = sec(t, list, LISTED);
  await filingState(symbol);
  assert.ok(agents.every((a) => a.endsWith(CONTACT)));
  const stored = db.prepare("SELECT key, value FROM cache").all().map((r) => `${r.key} ${r.value}`).join("\n");
  assert.ok(stored.includes(String(LISTED)) && !stored.includes(CONTACT));
});
